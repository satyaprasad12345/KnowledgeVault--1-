/**
 * Knowledge Base Repository (Triples, Entities, Frames, Rules, Logs).
 *
 * Classical-AI Technique: Hybrid Knowledge Representation combining:
 * 1. Triple Store / Directed Knowledge Graph (`facts` + `entities`)
 * 2. Entity Frames (`slot -> values` dict compiled from subject facts)
 * 3. Production Rules (`rules` table)
 * 4. Provenance & Inference Logs (`inference_log`, `questions_log`)
 */
import type { DatabaseSync } from 'node:sqlite';
import {
  canonicalizePredicate,
  foldEntityTitle,
  normalizeEntityMatchText,
  normalizeWhitespace,
} from '../extraction/patterns.ts';
import type {
  AnalyticsDataResponse,
  AnswerOrigin,
  AppSettings,
  ChainingType,
  DocumentRow,
  DocumentStatus,
  DocumentSummary,
  EnrichedFact,
  EntityRow,
  EntityType,
  EntityWithFrame,
  FactOrigin,
  FactRow,
  FileType,
  GraphEdgePayload,
  GraphNodePayload,
  InferenceLogRow,
  InferenceStepDetail,
  KnowledgeGraphResponse,
  QuestionLogRow,
  QuestionType,
  ResolutionStepLabel,
  RuleRow,
  SuggestedQuestionRow,
  TextSegmentRow,
  TriplePattern,
} from '../db/models.ts';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  max_backward_depth: 4,
  max_graph_nodes: 160,
  show_inferred_by_default: true,
  auto_forward_chain: true,
  default_graph_mode: '3d',
  suggestions_limit: 8,
};

export class KnowledgeBaseStore {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  // --- Documents ---

  createDocument(input: {
    filename: string;
    file_type: FileType;
    page_count: number;
    raw_text_path: string;
    status: DocumentStatus;
    error_reason?: string | null;
  }): DocumentRow {
    const uploadDate = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO documents (filename, file_type, upload_date, page_count, raw_text_path, status, error_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.filename,
        input.file_type,
        uploadDate,
        input.page_count,
        input.raw_text_path,
        input.status,
        input.error_reason ?? null,
      );
    return this.getDocumentById(Number(res.lastInsertRowid))!;
  }

  updateDocumentStatus(
    id: number,
    status: DocumentStatus,
    pageCount?: number,
    errorReason?: string | null,
  ): void {
    if (pageCount !== undefined) {
      this.db
        .prepare(
          `UPDATE documents SET status = ?, page_count = ?, error_reason = ? WHERE id = ?`,
        )
        .run(status, pageCount, errorReason ?? null, id);
    } else {
      this.db
        .prepare(`UPDATE documents SET status = ?, error_reason = ? WHERE id = ?`)
        .run(status, errorReason ?? null, id);
    }
  }

  getDocumentById(id: number): DocumentRow | null {
    const row = this.db
      .prepare(`SELECT * FROM documents WHERE id = ?`)
      .get(id) as DocumentRow | undefined;
    return row ?? null;
  }

  getDocumentSummaryById(id: number): DocumentSummary | null {
    const row = this.db
      .prepare(
        `SELECT d.*,
           (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id) as fact_count,
           (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id AND f.origin = 'extracted') as extracted_fact_count,
           (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id AND f.origin = 'inferred') as inferred_fact_count,
           (SELECT COUNT(*) FROM entities e WHERE e.document_id = d.id) as entity_count,
           (SELECT COUNT(*) FROM text_segments s WHERE s.document_id = d.id) as segment_count
         FROM documents d
         WHERE d.id = ?`,
      )
      .get(id) as DocumentSummary | undefined;
    return row ?? null;
  }

  listDocuments(): DocumentSummary[] {
    return this.db
      .prepare(
        `SELECT d.*,
           (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id) as fact_count,
           (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id AND f.origin = 'extracted') as extracted_fact_count,
           (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id AND f.origin = 'inferred') as inferred_fact_count,
           (SELECT COUNT(*) FROM entities e WHERE e.document_id = d.id) as entity_count,
           (SELECT COUNT(*) FROM text_segments s WHERE s.document_id = d.id) as segment_count
         FROM documents d
         ORDER BY d.id DESC`,
      )
      .all() as unknown as DocumentSummary[];
  }

  deleteDocument(id: number): boolean {
    const res = this.db.prepare(`DELETE FROM documents WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  // --- Text Segments ---

  insertSegments(
    documentId: number,
    segments: {
      page_number: number;
      paragraph_index: number;
      sentence_index: number;
      text: string;
    }[],
  ): TextSegmentRow[] {
    const stmt = this.db.prepare(
      `INSERT INTO text_segments (document_id, page_number, paragraph_index, sentence_index, text)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const created: TextSegmentRow[] = [];
    for (const seg of segments) {
      const res = stmt.run(
        documentId,
        seg.page_number,
        seg.paragraph_index,
        seg.sentence_index,
        seg.text,
      );
      created.push({
        id: Number(res.lastInsertRowid),
        document_id: documentId,
        page_number: seg.page_number,
        paragraph_index: seg.paragraph_index,
        sentence_index: seg.sentence_index,
        text: seg.text,
      });
    }
    return created;
  }

  getSegmentsPaginated(
    documentId: number,
    page: number,
    limit: number,
  ): {
    items: (TextSegmentRow & { facts: EnrichedFact[] })[];
    total: number;
    page: number;
    limit: number;
    total_pages: number;
  } {
    const totalRow = this.db
      .prepare(`SELECT COUNT(*) as total FROM text_segments WHERE document_id = ?`)
      .get(documentId) as { total: number };
    const total = Number(totalRow.total);
    const offset = (page - 1) * limit;

    const segments = this.db
      .prepare(
        `SELECT * FROM text_segments
         WHERE document_id = ?
         ORDER BY page_number ASC, paragraph_index ASC, sentence_index ASC
         LIMIT ? OFFSET ?`,
      )
      .all(documentId, limit, offset) as unknown as TextSegmentRow[];

    const factsBySeg = new Map<number, EnrichedFact[]>();
    if (segments.length > 0) {
      const segIds = segments.map((s) => s.id);
      const allFacts = this.listEnrichedFacts({ document_id: documentId });
      for (const f of allFacts) {
        if (f.source_segment_id && segIds.includes(f.source_segment_id)) {
          const list = factsBySeg.get(f.source_segment_id) || [];
          list.push(f);
          factsBySeg.set(f.source_segment_id, list);
        }
      }
    }

    return {
      items: segments.map((s) => ({
        ...s,
        facts: factsBySeg.get(s.id) || [],
      })),
      total,
      page,
      limit,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // --- Entities & Frames ---

  upsertEntity(
    documentId: number,
    name: string,
    entityType: EntityType,
    firstSeenSegmentId: number | null,
  ): EntityRow {
    const normalizedName = foldEntityTitle(normalizeWhitespace(name));
    const normKey = normalizeEntityMatchText(normalizedName);
    const docEntities = this.db
      .prepare(`SELECT * FROM entities WHERE document_id = ?`)
      .all(documentId) as unknown as EntityRow[];
    const existing = docEntities.find((e) => normalizeEntityMatchText(e.name) === normKey);

    if (existing) {
      // Upgrade 'other' type if a more specific type is detected later
      if (existing.entity_type === 'other' && entityType !== 'other') {
        this.db
          .prepare(`UPDATE entities SET entity_type = ? WHERE id = ?`)
          .run(entityType, existing.id);
        return { ...existing, entity_type: entityType };
      }
      return existing;
    }

    const res = this.db
      .prepare(
        `INSERT INTO entities (document_id, name, entity_type, first_seen_segment_id)
         VALUES (?, ?, ?, ?)`,
      )
      .run(documentId, normalizedName, entityType, firstSeenSegmentId);

    return {
      id: Number(res.lastInsertRowid),
      document_id: documentId,
      name: normalizedName,
      entity_type: entityType,
      first_seen_segment_id: firstSeenSegmentId,
    };
  }

  listEntities(documentId: number | null = null): EntityWithFrame[] {
    const entities = (
      documentId !== null
        ? this.db
            .prepare(
              `SELECT e.*, d.filename as document_filename
               FROM entities e
               JOIN documents d ON d.id = e.document_id
               WHERE e.document_id = ?
               ORDER BY e.name ASC`,
            )
            .all(documentId)
        : this.db
            .prepare(
              `SELECT e.*, d.filename as document_filename
               FROM entities e
               JOIN documents d ON d.id = e.document_id
               ORDER BY e.name ASC`,
            )
            .all()
    ) as unknown as (EntityRow & { document_filename: string })[];

    const facts = this.listEnrichedFacts({ document_id: documentId ?? undefined });
    const framesByEntityId = new Map<number, Record<string, string[]>>();
    const countByEntityId = new Map<number, number>();

    for (const f of facts) {
      const frame = framesByEntityId.get(f.subject_entity_id) || {};
      const slotValues = frame[f.predicate] || [];
      if (!slotValues.includes(f.object_name)) {
        slotValues.push(f.object_name);
      }
      frame[f.predicate] = slotValues;
      framesByEntityId.set(f.subject_entity_id, frame);
      countByEntityId.set(
        f.subject_entity_id,
        (countByEntityId.get(f.subject_entity_id) || 0) + 1,
      );
      if (f.object_entity_id) {
        countByEntityId.set(
          f.object_entity_id,
          (countByEntityId.get(f.object_entity_id) || 0) + 1,
        );
      }
    }

    return entities.map((e) => ({
      ...e,
      frame: framesByEntityId.get(e.id) || {},
      fact_count: countByEntityId.get(e.id) || 0,
    }));
  }

  // --- Facts ---

  insertFact(input: {
    document_id: number;
    subject_entity_id: number;
    predicate: string;
    object_entity_id: number | null;
    object_literal: string | null;
    source_segment_id: number | null;
    origin: FactOrigin;
    derived_by_rule_id: number | null;
    confidence?: number;
  }): { fact: FactRow; created: boolean } {
    const canonicalPred = canonicalizePredicate(input.predicate);
    const normObjLiteral =
      input.object_literal !== null ? normalizeWhitespace(input.object_literal) : null;

    // Avoid exact duplicate triples within the same document
    const existing = this.db
      .prepare(
        `SELECT * FROM facts
         WHERE document_id = ?
           AND subject_entity_id = ?
           AND predicate = ?
           AND (
             (object_entity_id IS NOT NULL AND object_entity_id = ?)
             OR (object_entity_id IS NULL AND ? IS NULL AND LOWER(COALESCE(object_literal, '')) = LOWER(COALESCE(?, '')))
           )`,
      )
      .get(
        input.document_id,
        input.subject_entity_id,
        canonicalPred,
        input.object_entity_id,
        input.object_entity_id,
        normObjLiteral,
      ) as FactRow | undefined;

    if (existing) {
      return { fact: existing, created: false };
    }

    const res = this.db
      .prepare(
        `INSERT INTO facts (
           document_id, subject_entity_id, predicate, object_entity_id,
           object_literal, source_segment_id, origin, derived_by_rule_id, confidence
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.document_id,
        input.subject_entity_id,
        canonicalPred,
        input.object_entity_id,
        normObjLiteral,
        input.source_segment_id,
        input.origin,
        input.derived_by_rule_id,
        input.confidence ?? 1.0,
      );

    const created = this.db
      .prepare(`SELECT * FROM facts WHERE id = ?`)
      .get(Number(res.lastInsertRowid)) as unknown as FactRow;

    return { fact: created, created: true };
  }

  deleteInferredFactsForDocument(documentId: number): void {
    this.db
      .prepare(`DELETE FROM inference_log WHERE chaining_type = 'forward' AND fact_produced_id IN (SELECT id FROM facts WHERE document_id = ? AND origin = 'inferred')`)
      .run(documentId);
    this.db
      .prepare(`DELETE FROM facts WHERE document_id = ? AND origin = 'inferred'`)
      .run(documentId);
  }

  listEnrichedFacts(filters?: {
    document_id?: number | null;
    origin?: FactOrigin | null;
    predicate?: string | null;
  }): EnrichedFact[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filters?.document_id !== undefined && filters.document_id !== null) {
      clauses.push('f.document_id = ?');
      params.push(filters.document_id);
    }
    if (filters?.origin) {
      clauses.push('f.origin = ?');
      params.push(filters.origin);
    }
    if (filters?.predicate) {
      clauses.push('f.predicate = ?');
      params.push(filters.predicate);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT
           f.*,
           se.name as subject_name,
           se.entity_type as subject_type,
           COALESCE(oe.name, f.object_literal, '') as object_name,
           oe.entity_type as object_type,
           d.filename as document_filename,
           ts.page_number as page_number,
           ts.paragraph_index as paragraph_index,
           ts.text as source_sentence,
           r.name as rule_name,
           r.description as rule_description
         FROM facts f
         JOIN entities se ON se.id = f.subject_entity_id
         LEFT JOIN entities oe ON oe.id = f.object_entity_id
         JOIN documents d ON d.id = f.document_id
         LEFT JOIN text_segments ts ON ts.id = f.source_segment_id
         LEFT JOIN rules r ON r.id = f.derived_by_rule_id
         ${whereSql}
         ORDER BY f.id ASC`,
      )
      .all(...params) as unknown as Omit<EnrichedFact, 'derived_from_fact_ids'>[];

    // Attach derived_from_fact_ids from inference_log for inferred facts
    const logRows = this.db
      .prepare(
        `SELECT fact_produced_id, facts_used
         FROM inference_log
         WHERE fact_produced_id IS NOT NULL`,
      )
      .all() as { fact_produced_id: number; facts_used: string }[];
    const provenanceMap = new Map<number, number[]>();
    for (const log of logRows) {
      try {
        provenanceMap.set(log.fact_produced_id, JSON.parse(log.facts_used));
      } catch {
        provenanceMap.set(log.fact_produced_id, []);
      }
    }

    return rows.map((r) => ({
      ...r,
      derived_from_fact_ids: provenanceMap.get(r.id) || [],
    }));
  }

  getFactById(id: number): EnrichedFact | null {
    const all = this.listEnrichedFacts({});
    return all.find((f) => f.id === id) || null;
  }

  // --- Rules ---

  upsertRule(rule: {
    name: string;
    description: string;
    condition_pattern: TriplePattern[];
    conclusion_pattern: TriplePattern;
    priority: number;
  }): RuleRow {
    const existing = this.db
      .prepare(`SELECT * FROM rules WHERE name = ?`)
      .get(rule.name) as
      | {
          id: number;
          name: string;
          description: string;
          condition_pattern: string;
          conclusion_pattern: string;
          priority: number;
        }
      | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE rules SET description = ?, condition_pattern = ?, conclusion_pattern = ?, priority = ?
           WHERE id = ?`,
        )
        .run(
          rule.description,
          JSON.stringify(rule.condition_pattern),
          JSON.stringify(rule.conclusion_pattern),
          rule.priority,
          existing.id,
        );
      return {
        id: existing.id,
        name: rule.name,
        description: rule.description,
        condition_pattern: rule.condition_pattern,
        conclusion_pattern: rule.conclusion_pattern,
        priority: rule.priority,
      };
    }

    const res = this.db
      .prepare(
        `INSERT INTO rules (name, description, condition_pattern, conclusion_pattern, priority)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        rule.name,
        rule.description,
        JSON.stringify(rule.condition_pattern),
        JSON.stringify(rule.conclusion_pattern),
        rule.priority,
      );

    return {
      id: Number(res.lastInsertRowid),
      ...rule,
    };
  }

  listRules(): RuleRow[] {
    const rows = this.db
      .prepare(`SELECT * FROM rules ORDER BY priority ASC, id ASC`)
      .all() as {
      id: number;
      name: string;
      description: string;
      condition_pattern: string;
      conclusion_pattern: string;
      priority: number;
    }[];

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      condition_pattern: JSON.parse(r.condition_pattern) as TriplePattern[],
      conclusion_pattern: JSON.parse(r.conclusion_pattern) as TriplePattern,
      priority: r.priority,
    }));
  }

  // --- Inference & Questions Log ---

  insertInferenceLog(input: {
    question_id: number | null;
    rule_id: number | null;
    facts_used: number[];
    fact_produced_id: number | null;
    chaining_type: ChainingType;
    step_number: number;
    step_detail?: InferenceStepDetail | null;
  }): InferenceLogRow {
    const createdAt = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO inference_log (
           question_id, rule_id, facts_used, fact_produced_id, chaining_type, step_number, step_detail, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.question_id,
        input.rule_id,
        JSON.stringify(input.facts_used),
        input.fact_produced_id,
        input.chaining_type,
        input.step_number,
        input.step_detail ? JSON.stringify(input.step_detail) : null,
        createdAt,
      );

    return {
      id: Number(res.lastInsertRowid),
      question_id: input.question_id,
      rule_id: input.rule_id,
      facts_used: input.facts_used,
      fact_produced_id: input.fact_produced_id,
      chaining_type: input.chaining_type,
      step_number: input.step_number,
      step_detail: input.step_detail ?? null,
      created_at: createdAt,
    };
  }

  getInferenceTraceByQuestionId(questionId: number): InferenceLogRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM inference_log
         WHERE question_id = ?
         ORDER BY step_number ASC, id ASC`,
      )
      .all(questionId) as {
      id: number;
      question_id: number | null;
      rule_id: number | null;
      facts_used: string;
      fact_produced_id: number | null;
      chaining_type: ChainingType;
      step_number: number;
      step_detail: string | null;
      created_at: string;
    }[];

    return rows.map((r) => ({
      id: r.id,
      question_id: r.question_id,
      rule_id: r.rule_id,
      facts_used: JSON.parse(r.facts_used) as number[],
      fact_produced_id: r.fact_produced_id,
      chaining_type: r.chaining_type,
      step_number: r.step_number,
      step_detail: r.step_detail ? (JSON.parse(r.step_detail) as InferenceStepDetail) : null,
      created_at: r.created_at,
    }));
  }

  getForwardInferenceLogs(documentId: number | null = null): (InferenceLogRow & {
    rule_name: string | null;
    rule_description: string | null;
    produced_triple: string | null;
    used_triples: string[];
  })[] {
    const rows = (
      documentId !== null
        ? this.db
            .prepare(
              `SELECT il.*, r.name as rule_name, r.description as rule_description
               FROM inference_log il
               LEFT JOIN rules r ON r.id = il.rule_id
               JOIN facts f ON f.id = il.fact_produced_id
               WHERE il.chaining_type = 'forward' AND f.document_id = ?
               ORDER BY il.id ASC`,
            )
            .all(documentId)
        : this.db
            .prepare(
              `SELECT il.*, r.name as rule_name, r.description as rule_description
               FROM inference_log il
               LEFT JOIN rules r ON r.id = il.rule_id
               WHERE il.chaining_type = 'forward'
               ORDER BY il.id ASC`,
            )
            .all()
    ) as {
      id: number;
      question_id: number | null;
      rule_id: number | null;
      facts_used: string;
      fact_produced_id: number | null;
      chaining_type: ChainingType;
      step_number: number;
      step_detail: string | null;
      created_at: string;
      rule_name: string | null;
      rule_description: string | null;
    }[];

    const factById = new Map(this.listEnrichedFacts({}).map((f) => [f.id, f]));

    return rows.map((r) => {
      const factsUsed = JSON.parse(r.facts_used) as number[];
      const prod = r.fact_produced_id ? factById.get(r.fact_produced_id) : null;
      return {
        id: r.id,
        question_id: r.question_id,
        rule_id: r.rule_id,
        facts_used: factsUsed,
        fact_produced_id: r.fact_produced_id,
        chaining_type: r.chaining_type,
        step_number: r.step_number,
        step_detail: r.step_detail ? (JSON.parse(r.step_detail) as InferenceStepDetail) : null,
        created_at: r.created_at,
        rule_name: r.rule_name,
        rule_description: r.rule_description,
        produced_triple: prod
          ? `(${prod.subject_name}, ${prod.predicate}, ${prod.object_name})`
          : null,
        used_triples: factsUsed
          .map((fid) => factById.get(fid))
          .filter((f): f is EnrichedFact => Boolean(f))
          .map((f) => `(${f.subject_name}, ${f.predicate}, ${f.object_name})`),
      };
    });
  }

  insertQuestionLog(input: {
    document_id: number | null;
    question_text: string;
    classified_type: QuestionType;
    answer_text: string;
    answer_origin: AnswerOrigin;
    resolution_step?: ResolutionStepLabel | null;
    evidence_fact_ids: number[];
  }): QuestionLogRow {
    const createdAt = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO questions_log (
           document_id, question_text, classified_type, answer_text, answer_origin, resolution_step, evidence_fact_ids, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.document_id,
        input.question_text,
        input.classified_type,
        input.answer_text,
        input.answer_origin,
        input.resolution_step ?? null,
        JSON.stringify(input.evidence_fact_ids),
        createdAt,
      );

    return {
      id: Number(res.lastInsertRowid),
      document_id: input.document_id,
      question_text: input.question_text,
      classified_type: input.classified_type,
      answer_text: input.answer_text,
      answer_origin: input.answer_origin,
      resolution_step: input.resolution_step ?? null,
      evidence_fact_ids: input.evidence_fact_ids,
      created_at: createdAt,
    };
  }

  getQuestionById(id: number): QuestionLogRow | null {
    const row = this.db
      .prepare(`SELECT * FROM questions_log WHERE id = ?`)
      .get(id) as
      | {
          id: number;
          document_id: number | null;
          question_text: string;
          classified_type: QuestionType;
          answer_text: string;
          answer_origin: AnswerOrigin;
          resolution_step?: ResolutionStepLabel | null;
          evidence_fact_ids: string;
          created_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      ...row,
      resolution_step: row.resolution_step ?? null,
      evidence_fact_ids: JSON.parse(row.evidence_fact_ids) as number[],
    };
  }

  listQuestionHistory(documentId: number | null = null): QuestionLogRow[] {
    const rows = (
      documentId !== null
        ? this.db
            .prepare(
              `SELECT * FROM questions_log WHERE document_id = ? ORDER BY id DESC LIMIT 100`,
            )
            .all(documentId)
        : this.db
            .prepare(`SELECT * FROM questions_log ORDER BY id DESC LIMIT 100`)
            .all()
    ) as {
      id: number;
      document_id: number | null;
      question_text: string;
      classified_type: QuestionType;
      answer_text: string;
      answer_origin: AnswerOrigin;
      resolution_step?: ResolutionStepLabel | null;
      evidence_fact_ids: string;
      created_at: string;
    }[];

    return rows.map((r) => ({
      ...r,
      resolution_step: r.resolution_step ?? null,
      evidence_fact_ids: JSON.parse(r.evidence_fact_ids) as number[],
    }));
  }

  getStats(): {
    documents_count: number;
    entities_count: number;
    total_facts: number;
    extracted_facts: number;
    inferred_facts: number;
    rules_count: number;
    rules_fired_count: number;
    questions_count: number;
  } {
    const docs = this.db.prepare(`SELECT COUNT(*) as c FROM documents WHERE status = 'ready'`).get() as { c: number };
    const entities = this.db.prepare(`SELECT COUNT(*) as c FROM entities`).get() as { c: number };
    const extracted = this.db.prepare(`SELECT COUNT(*) as c FROM facts WHERE origin = 'extracted'`).get() as { c: number };
    const inferred = this.db.prepare(`SELECT COUNT(*) as c FROM facts WHERE origin = 'inferred'`).get() as { c: number };
    const rules = this.db.prepare(`SELECT COUNT(*) as c FROM rules`).get() as { c: number };
    const fired = this.db.prepare(`SELECT COUNT(*) as c FROM inference_log WHERE rule_id IS NOT NULL`).get() as { c: number };
    const questions = this.db.prepare(`SELECT COUNT(*) as c FROM questions_log`).get() as { c: number };

    return {
      documents_count: Number(docs.c),
      entities_count: Number(entities.c),
      total_facts: Number(extracted.c) + Number(inferred.c),
      extracted_facts: Number(extracted.c),
      inferred_facts: Number(inferred.c),
      rules_count: Number(rules.c),
      rules_fired_count: Number(fired.c),
      questions_count: Number(questions.c),
    };
  }

  // --- Suggested Questions ---

  replaceSuggestedQuestions(
    documentId: number,
    items: Omit<SuggestedQuestionRow, 'id' | 'created_at' | 'document_filename'>[],
  ): SuggestedQuestionRow[] {
    this.db
      .prepare(`DELETE FROM suggested_questions WHERE document_id = ?`)
      .run(documentId);

    const now = new Date().toISOString();
    const insertStmt = this.db.prepare(
      `INSERT INTO suggested_questions (
         document_id, question_text, question_type, topic_entity, origin, rule_name, source_fact_ids, priority, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const created: SuggestedQuestionRow[] = [];
    for (const item of items) {
      const res = insertStmt.run(
        documentId,
        item.question_text,
        item.question_type,
        item.topic_entity,
        item.origin,
        item.rule_name,
        JSON.stringify(item.source_fact_ids),
        item.priority,
        now,
      );
      created.push({
        id: Number(res.lastInsertRowid),
        document_id: documentId,
        question_text: item.question_text,
        question_type: item.question_type,
        topic_entity: item.topic_entity,
        origin: item.origin,
        rule_name: item.rule_name,
        source_fact_ids: item.source_fact_ids,
        priority: item.priority,
        created_at: now,
      });
    }
    return created;
  }

  listSuggestedQuestions(documentId: number | null = null, limit = 10): SuggestedQuestionRow[] {
    const rows = (
      documentId !== null
        ? this.db
            .prepare(
              `SELECT sq.*, d.filename as document_filename
               FROM suggested_questions sq
               JOIN documents d ON d.id = sq.document_id
               WHERE sq.document_id = ? AND d.status = 'ready'
               ORDER BY sq.priority ASC, sq.id ASC
               LIMIT ?`,
            )
            .all(documentId, limit)
        : this.db
            .prepare(
              `SELECT sq.*, d.filename as document_filename
               FROM suggested_questions sq
               JOIN documents d ON d.id = sq.document_id
               WHERE d.status = 'ready'
               ORDER BY sq.priority ASC, sq.id DESC
               LIMIT ?`,
            )
            .all(limit)
    ) as {
      id: number;
      document_id: number;
      document_filename: string;
      question_text: string;
      question_type: QuestionType;
      topic_entity: string | null;
      origin: FactOrigin;
      rule_name: string | null;
      source_fact_ids: string;
      priority: number;
      created_at: string;
    }[];

    return rows.map((r) => ({
      ...r,
      source_fact_ids: JSON.parse(r.source_fact_ids) as number[],
    }));
  }

  clearQuestionHistory(documentId: number | null = null): number {
    if (documentId !== null) {
      const res = this.db
        .prepare(`DELETE FROM questions_log WHERE document_id = ?`)
        .run(documentId);
      return Number(res.changes);
    }
    const res = this.db.prepare(`DELETE FROM questions_log`).run();
    return Number(res.changes);
  }

  // --- App Settings ---

  getSettings(): AppSettings {
    const rows = this.db
      .prepare(`SELECT key, value FROM app_settings`)
      .all() as { key: string; value: string }[];
    const merged: AppSettings = { ...DEFAULT_APP_SETTINGS };
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.value);
        if (row.key in merged) {
          (merged as unknown as Record<string, unknown>)[row.key] = parsed;
        }
      } catch {
        // Ignore malformed setting rows
      }
    }
    return merged;
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = { ...current, ...partial };
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    for (const [key, value] of Object.entries(next)) {
      stmt.run(key, JSON.stringify(value), now);
    }
    return next;
  }

  // --- 3D Knowledge Graph Data ---

  getGraphData(filters?: {
    document_id?: number | null;
    include_extracted?: boolean;
    include_inferred?: boolean;
    predicate?: string | null;
    max_facts?: number;
  }): KnowledgeGraphResponse {
    const documents = this.listDocuments().filter((d) => d.status === 'ready');
    const docFilter = filters?.document_id ?? null;
    const includeExtracted = filters?.include_extracted ?? true;
    const includeInferred = filters?.include_inferred ?? true;
    const maxFacts = filters?.max_facts ?? 240;

    let originFilter: FactOrigin | null = null;
    if (includeExtracted && !includeInferred) originFilter = 'extracted';
    if (!includeExtracted && includeInferred) originFilter = 'inferred';

    const allFacts =
      !includeExtracted && !includeInferred
        ? []
        : this.listEnrichedFacts({
            document_id: docFilter,
            origin: originFilter,
            predicate: filters?.predicate ?? null,
          }).slice(0, maxFacts);

    const entities = this.listEntities(docFilter);
    const rules = this.listRules();
    const predicates = Array.from(new Set(allFacts.map((f) => f.predicate))).sort();

    // Merge entity stats across same-name entities when viewing All Documents
    const entityMetaMap = new Map<string, EntityWithFrame>();
    for (const ent of entities) {
      const key = ent.name.toLowerCase();
      const existing = entityMetaMap.get(key);
      if (!existing) {
        entityMetaMap.set(key, {
          ...ent,
          frame: { ...ent.frame },
        });
      } else {
        const mergedFrame: Record<string, string[]> = { ...existing.frame };
        for (const [slot, vals] of Object.entries(ent.frame)) {
          mergedFrame[slot] = Array.from(new Set([...(mergedFrame[slot] || []), ...vals]));
        }
        entityMetaMap.set(key, {
          ...existing,
          fact_count: existing.fact_count + ent.fact_count,
          frame: mergedFrame,
        });
      }
    }

    const nodeCounts = new Map<
      string,
      { extracted: number; inferred: number; docId: number; docName: string; type: EntityType; label: string }
    >();

    const touchNode = (
      label: string,
      type: EntityType | null,
      docId: number,
      docName: string,
      origin: FactOrigin,
    ) => {
      const key = label.toLowerCase();
      const prev = nodeCounts.get(key) || {
        extracted: 0,
        inferred: 0,
        docId,
        docName,
        type: type || 'other',
        label,
      };
      if (origin === 'extracted') prev.extracted += 1;
      else prev.inferred += 1;
      if (prev.type === 'other' && type && type !== 'other') {
        prev.type = type;
      }
      nodeCounts.set(key, prev);
    };

    const edges: GraphEdgePayload[] = allFacts.map((f) => {
      touchNode(f.subject_name, f.subject_type, f.document_id, f.document_filename, f.origin);
      touchNode(f.object_name, f.object_type, f.document_id, f.document_filename, f.origin);
      return {
        id: `fact-${f.id}`,
        fact_id: f.id,
        source: f.subject_name.toLowerCase(),
        target: f.object_name.toLowerCase(),
        predicate: f.predicate,
        origin: f.origin,
        document_id: f.document_id,
        document_filename: f.document_filename,
        page_number: f.page_number,
        source_sentence: f.source_sentence,
        rule_name: f.rule_name,
        rule_description: f.rule_description,
        derived_from_fact_ids: f.derived_from_fact_ids,
      };
    });

    const nodes: GraphNodePayload[] = Array.from(nodeCounts.entries()).map(([key, meta]) => {
      const ent = entityMetaMap.get(key);
      return {
        id: key,
        label: ent?.name || meta.label,
        kind: 'entity',
        entity_type: ent?.entity_type || meta.type,
        document_id: ent?.document_id || meta.docId,
        document_filename: ent?.document_filename || meta.docName,
        fact_count: meta.extracted + meta.inferred,
        extracted_count: meta.extracted,
        inferred_count: meta.inferred,
        frame: ent?.frame || {},
      };
    });

    const extractedEdges = edges.filter((e) => e.origin === 'extracted').length;
    const inferredEdges = edges.filter((e) => e.origin === 'inferred').length;

    return {
      documents: docFilter ? documents.filter((d) => d.id === docFilter) : documents,
      nodes,
      edges,
      facts: allFacts,
      entities,
      predicates,
      rules,
      counts: {
        documents: docFilter ? 1 : documents.length,
        entities: nodes.length,
        extracted_edges: extractedEdges,
        inferred_edges: inferredEdges,
      },
    };
  }

  // --- Analytics Data (Real DB Aggregations) ---

  getAnalyticsData(): AnalyticsDataResponse {
    const stats = this.getStats();
    const suggestionsCountRow = this.db
      .prepare(`SELECT COUNT(*) as c FROM suggested_questions`)
      .get() as { c: number };

    const docsByType = this.db
      .prepare(
        `SELECT file_type, COUNT(*) as count
         FROM documents
         WHERE status = 'ready'
         GROUP BY file_type
         ORDER BY count DESC`,
      )
      .all() as { file_type: string; count: number }[];

    const entitiesByType = this.db
      .prepare(
        `SELECT entity_type, COUNT(*) as count
         FROM entities
         GROUP BY entity_type
         ORDER BY count DESC`,
      )
      .all() as { entity_type: string; count: number }[];

    const predicatesDist = this.db
      .prepare(
        `SELECT predicate,
           SUM(CASE WHEN origin = 'extracted' THEN 1 ELSE 0 END) as extracted,
           SUM(CASE WHEN origin = 'inferred' THEN 1 ELSE 0 END) as inferred,
           COUNT(*) as total
         FROM facts
         GROUP BY predicate
         ORDER BY total DESC
         LIMIT 14`,
      )
      .all() as { predicate: string; extracted: number; inferred: number; total: number }[];

    const questionsByOrigin = this.db
      .prepare(
        `SELECT answer_origin as origin, COUNT(*) as count
         FROM questions_log
         GROUP BY answer_origin
         ORDER BY count DESC`,
      )
      .all() as { origin: AnswerOrigin; count: number }[];

    const questionsByType = this.db
      .prepare(
        `SELECT classified_type, COUNT(*) as count
         FROM questions_log
         GROUP BY classified_type
         ORDER BY count DESC`,
      )
      .all() as { classified_type: string; count: number }[];

    const questionsOverTime = this.db
      .prepare(
        `SELECT substr(created_at, 1, 10) as date,
           COUNT(*) as count,
           SUM(CASE WHEN answer_origin = 'extracted' THEN 1 ELSE 0 END) as extracted,
           SUM(CASE WHEN answer_origin = 'inferred' THEN 1 ELSE 0 END) as inferred,
           SUM(CASE WHEN answer_origin = 'not_found' THEN 1 ELSE 0 END) as not_found
         FROM questions_log
         GROUP BY substr(created_at, 1, 10)
         ORDER BY date ASC
         LIMIT 14`,
      )
      .all() as { date: string; count: number; extracted: number; inferred: number; not_found: number }[];

    const topEntities = this.listEntities(null)
      .sort((a, b) => b.fact_count - a.fact_count)
      .slice(0, 10)
      .map((e) => ({
        name: e.name,
        entity_type: e.entity_type,
        document_filename: e.document_filename || '',
        fact_count: e.fact_count,
      }));

    const topRules = this.db
      .prepare(
        `SELECT r.name, r.description, COUNT(il.id) as firings
         FROM rules r
         LEFT JOIN inference_log il ON il.rule_id = r.id
         GROUP BY r.id
         ORDER BY firings DESC, r.priority ASC
         LIMIT 10`,
      )
      .all() as { name: string; description: string; firings: number }[];

    const recentDocs = this.db
      .prepare(
        `SELECT id, filename, file_type, upload_date, status
         FROM documents
         ORDER BY id DESC
         LIMIT 5`,
      )
      .all() as { id: number; filename: string; file_type: string; upload_date: string; status: string }[];

    const recentQuestions = this.db
      .prepare(
        `SELECT id, question_text, answer_origin, classified_type, created_at
         FROM questions_log
         ORDER BY id DESC
         LIMIT 8`,
      )
      .all() as { id: number; question_text: string; answer_origin: string; classified_type: string; created_at: string }[];

    const recentActivity = [
      ...recentDocs.map((d) => ({
        id: `doc-${d.id}`,
        kind: 'document' as const,
        title: `Ingested ${d.filename}`,
        detail: `${d.file_type.toUpperCase()} document · status: ${d.status}`,
        origin: d.status,
        timestamp: d.upload_date,
      })),
      ...recentQuestions.map((q) => ({
        id: `q-${q.id}`,
        kind: 'question' as const,
        title: q.question_text,
        detail: `${q.classified_type} · answer origin: ${q.answer_origin}`,
        origin: q.answer_origin,
        timestamp: q.created_at,
      })),
    ]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 10);

    const answeredCount = questionsByOrigin
      .filter((q) => q.origin !== 'not_found')
      .reduce((acc, q) => acc + Number(q.count), 0);
    const totalQ = Math.max(0, stats.questions_count);
    const answerableRate = totalQ > 0 ? Math.round((answeredCount / totalQ) * 100) : 100;

    return {
      summary: {
        ...stats,
        suggestions_count: Number(suggestionsCountRow.c),
        answerable_rate: answerableRate,
      },
      documents_by_type: docsByType.map((r) => ({ file_type: r.file_type, count: Number(r.count) })),
      entities_by_type: entitiesByType.map((r) => ({ entity_type: r.entity_type, count: Number(r.count) })),
      predicates_distribution: predicatesDist.map((r) => ({
        predicate: r.predicate,
        extracted: Number(r.extracted),
        inferred: Number(r.inferred),
        total: Number(r.total),
      })),
      questions_by_origin: questionsByOrigin.map((r) => ({
        origin: r.origin,
        count: Number(r.count),
      })),
      questions_by_type: questionsByType.map((r) => ({
        classified_type: r.classified_type,
        count: Number(r.count),
      })),
      questions_over_time: questionsOverTime.map((r) => ({
        date: r.date,
        count: Number(r.count),
        extracted: Number(r.extracted),
        inferred: Number(r.inferred),
        not_found: Number(r.not_found),
      })),
      top_entities: topEntities,
      top_rules: topRules.map((r) => ({
        name: r.name,
        description: r.description,
        firings: Number(r.firings),
      })),
      recent_activity: recentActivity,
    };
  }
}
