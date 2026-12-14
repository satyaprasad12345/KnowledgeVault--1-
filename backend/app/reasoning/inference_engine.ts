/**
 * Inference Engine & Document Ingestion Orchestrator.
 *
 * Orchestrates:
 * 1. Full document ingestion pipeline: parse -> segment -> extract entities &
 *    triples -> populate inverted keyword_index -> run forward chaining to fixpoint.
 * 2. Backward chaining invocation for Q&A and persisting step-by-step logs to
 *    `inference_log`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DocumentSummary,
  EnrichedFact,
  FileType,
  SuggestedQuestionRow,
  TriplePattern,
} from '../db/models.ts';
import { parseDocumentFile } from '../extraction/parsers.ts';
import { extractFromSegments } from '../extraction/fact_extractor.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';
import { InvertedIndex } from '../knowledge_base/inverted_index.ts';
import { ensureSeededRules } from './rules.ts';
import { runForwardChaining, type ForwardChainingResult } from './forward_chaining.ts';
import { runBackwardChaining, type BackwardChainingOutcome } from './backward_chaining.ts';
import { updateIngestionJob } from './ingestion_jobs.ts';

export class InferenceEngine {
  private db: DatabaseSync;
  public store: KnowledgeBaseStore;
  public index: InvertedIndex;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.store = new KnowledgeBaseStore(db);
    this.index = new InvertedIndex(db);
    ensureSeededRules(this.store);
  }

  /**
   * Ingest an uploaded or seeded document end-to-end.
   * On parse failure, marks the document `status = 'error'` with `error_reason`
   * rather than crashing the request (Section 14).
   */
  async ingestDocument(input: {
    filePath: string;
    originalFilename: string;
    fileType: FileType;
    jobId?: string;
  }): Promise<{
    document: DocumentSummary;
    forwardResult: ForwardChainingResult | null;
    suggestedQuestions: SuggestedQuestionRow[];
  }> {
    ensureSeededRules(this.store);
    updateIngestionJob(input.jobId, 'received', {
      message: `Received ${input.originalFilename}`,
    });

    const doc = this.store.createDocument({
      filename: input.originalFilename,
      file_type: input.fileType,
      page_count: 1,
      raw_text_path: input.filePath,
      status: 'processing',
    });

    try {
      updateIngestionJob(input.jobId, 'text_extraction', {
        documentId: doc.id,
        message: 'Parsing document pages and sentence segments',
      });
      const parsed = await parseDocumentFile(input.filePath, input.originalFilename);

      // Save extracted raw text alongside upload for inspection
      const rawTextOutPath = `${input.filePath}.raw.txt`;
      await fs.writeFile(rawTextOutPath, parsed.raw_text, 'utf-8');

      // Insert text_segments
      const segments = this.store.insertSegments(doc.id, parsed.segments);

      updateIngestionJob(input.jobId, 'fact_identification', {
        documentId: doc.id,
        message: `Scanning ${segments.length} sentence segments with symbolic templates`,
      });
      // Extract entities & triples from segments
      const extractions = extractFromSegments(segments);

      updateIngestionJob(input.jobId, 'entity_identification', {
        documentId: doc.id,
        message: 'Classifying extracted entities and assembling frames',
      });

      const createdFactsToIndex: {
        factId: number;
        subject: string;
        predicate: string;
        object: string;
      }[] = [];

      for (const segOut of extractions) {
        // Ensure entities exist in DB
        for (const ent of segOut.entities) {
          this.store.upsertEntity(doc.id, ent.name, ent.entity_type, segOut.segment_id);
        }

        // Insert extracted facts
        for (const triple of segOut.triples) {
          const subjEntity = this.store.upsertEntity(
            doc.id,
            triple.subject,
            triple.subject_type,
            segOut.segment_id,
          );

          let objEntityId: number | null = null;
          let objLiteral: string | null = null;

          if (triple.objectIsLiteral) {
            objLiteral = triple.object;
          } else {
            const objEntity = this.store.upsertEntity(
              doc.id,
              triple.object,
              triple.object_type || 'other',
              segOut.segment_id,
            );
            objEntityId = objEntity.id;
          }

          const { fact, created } = this.store.insertFact({
            document_id: doc.id,
            subject_entity_id: subjEntity.id,
            predicate: triple.predicate,
            object_entity_id: objEntityId,
            object_literal: objLiteral,
            source_segment_id: segOut.segment_id,
            origin: 'extracted',
            derived_by_rule_id: null,
            confidence: 1.0,
          });

          if (created) {
            createdFactsToIndex.push({
              factId: fact.id,
              subject: triple.subject,
              predicate: triple.predicate,
              object: triple.object,
            });
          }
        }
      }

      updateIngestionJob(input.jobId, 'kb_storage', {
        documentId: doc.id,
        message: `Indexing ${segments.length} segments and ${createdFactsToIndex.length} triples`,
      });
      for (const seg of segments) {
        this.index.indexSegment(doc.id, seg.id, seg.text);
      }
      for (const fi of createdFactsToIndex) {
        this.index.indexFact(doc.id, fi.factId, fi.subject, fi.predicate, fi.object);
      }

      // Run forward chaining to enrich KB with derived facts
      const settings = this.store.getSettings();
      let forwardResult: ForwardChainingResult | null = null;
      if (settings.auto_forward_chain) {
        updateIngestionJob(input.jobId, 'relationship_construction', {
          documentId: doc.id,
          message: 'Executing forward chaining rules to construct inferred relationships',
        });
        forwardResult = runForwardChaining(this.store, this.index, doc.id, {
          resetInferred: false,
        });
      }

      this.store.updateDocumentStatus(doc.id, 'ready', parsed.page_count, null);

      updateIngestionJob(input.jobId, 'question_suggestion_generation', {
        documentId: doc.id,
        message: 'Generating verified answerable questions from the Knowledge Base',
      });
      const { generateSuggestedQuestionsForDocument } = await import('../qa/question_suggester.ts');
      const suggestedQuestions = generateSuggestedQuestionsForDocument(this.db, doc.id);

      const summary = this.store.getDocumentSummaryById(doc.id)!;
      updateIngestionJob(input.jobId, 'ready', {
        documentId: doc.id,
        message: `Ready: ${summary.extracted_fact_count} extracted, ${summary.inferred_fact_count} inferred facts`,
      });

      return { document: summary, forwardResult, suggestedQuestions };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(`[KnowledgeVault] Ingestion failed for ${input.originalFilename}:`, err);
      this.store.updateDocumentStatus(doc.id, 'error', 0, reason);
      updateIngestionJob(input.jobId, 'error', {
        documentId: doc.id,
        errorReason: reason,
        message: reason,
      });
      const summary = this.store.getDocumentSummaryById(doc.id)!;
      return { document: summary, forwardResult: null, suggestedQuestions: [] };
    }
  }

  replayForwardChaining(documentId: number): ForwardChainingResult {
    const doc = this.store.getDocumentById(documentId);
    if (!doc) {
      throw new Error(`Document ${documentId} not found.`);
    }
    return runForwardChaining(this.store, this.index, documentId, {
      resetInferred: true,
    });
  }

  proveGoalsWithBackwardChaining(
    goals: TriplePattern[],
    documentId: number | null,
    maxDepth = 4,
  ): BackwardChainingOutcome {
    const allFacts = this.store.listEnrichedFacts({
      document_id: documentId ?? undefined,
    });
    const extractedFacts = allFacts.filter((f) => f.origin === 'extracted');
    const rules = this.store.listRules();

    for (const goal of goals) {
      const outcome = runBackwardChaining(goal, extractedFacts, allFacts, rules, maxDepth);
      if (outcome.proved) {
        return outcome;
      }
    }

    // Even if none proved, return the trace of the first goal attempt so UI can inspect failure
    if (goals.length > 0) {
      return runBackwardChaining(goals[0], extractedFacts, allFacts, rules, maxDepth);
    }

    return { proved: false, proofs: [], steps: [] };
  }

  persistBackwardTrace(questionId: number, outcome: BackwardChainingOutcome): void {
    for (const step of outcome.steps) {
      this.store.insertInferenceLog({
        question_id: questionId,
        rule_id: step.rule_id,
        facts_used: step.facts_used,
        fact_produced_id: step.fact_produced_id,
        chaining_type: 'backward',
        step_number: step.step_number,
        step_detail: {
          goal: step.goal,
          bindings: step.bindings,
          status: step.status,
          rule_name: step.rule_name,
          message: step.message,
          depth: step.depth,
        },
      });
    }
  }
}

export function detectFileType(filename: string): FileType | null {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx') return 'docx';
  if (ext === '.txt') return 'txt';
  return null;
}
