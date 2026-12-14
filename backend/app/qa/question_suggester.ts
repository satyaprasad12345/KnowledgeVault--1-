/**
 * Deterministic Rule-Based Question Suggester ("Questions You Can Ask").
 *
 * Classical-AI Technique: Analyzes structured Knowledge Base triples, entity
 * frames, numerical/temporal attributes, reverse-lookup patterns, and inferred
 * rule conclusions using deterministic templates — then verifies every candidate
 * against `QAService.dryRunAsk()` so 100% of suggested questions are guaranteed
 * answerable from the current Knowledge Base.
 *
 * Zero LLM APIs, zero NLP toolkits, zero embeddings, zero RAG.
 */
import type { DatabaseSync } from 'node:sqlite';
import type {
  EnrichedFact,
  FactOrigin,
  QuestionType,
  SuggestedQuestionRow,
} from '../db/models.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';
import { QAService } from './qa_service.ts';

interface QuestionCandidate {
  question_text: string;
  question_type: QuestionType;
  topic_entity: string;
  origin: FactOrigin;
  rule_name: string | null;
  source_fact_ids: number[];
  priority: number;
  categoryKey: string;
}

function addCandidate(
  list: QuestionCandidate[],
  seenTexts: Set<string>,
  cand: QuestionCandidate,
): void {
  const normalized = cand.question_text.trim().replace(/\s+/g, ' ');
  const key = normalized.toLowerCase();
  if (!normalized || seenTexts.has(key)) return;
  seenTexts.add(key);
  list.push({ ...cand, question_text: normalized });
}

function buildCandidatesFromFacts(
  facts: EnrichedFact[],
  store: KnowledgeBaseStore,
  documentId: number,
): QuestionCandidate[] {
  const candidates: QuestionCandidate[] = [];
  const seenTexts = new Set<string>();

  const inferredFacts = facts.filter((f) => f.origin === 'inferred');
  const extractedFacts = facts.filter((f) => f.origin === 'extracted');

  // 1. Inferred multi-hop questions (prioritized so users discover rule deductions)
  for (const f of inferredFacts) {
    if (f.predicate === 'birthplace_in') {
      addCandidate(candidates, seenTexts, {
        question_text: `Is ${f.subject_name}'s birthplace in ${f.object_name}?`,
        question_type: 'YES_NO',
        topic_entity: f.subject_name,
        origin: 'inferred',
        rule_name: f.rule_name,
        source_fact_ids: [f.id, ...f.derived_from_fact_ids],
        priority: 1,
        categoryKey: `inferred:birthplace:${f.subject_name}`,
      });
    } else if (f.predicate === 'studied_in') {
      addCandidate(candidates, seenTexts, {
        question_text: `Did ${f.subject_name} study in ${f.object_name}?`,
        question_type: 'YES_NO',
        topic_entity: f.subject_name,
        origin: 'inferred',
        rule_name: f.rule_name,
        source_fact_ids: [f.id, ...f.derived_from_fact_ids],
        priority: 1,
        categoryKey: `inferred:studied_in:${f.subject_name}`,
      });
    } else if (f.predicate === 'located_in') {
      addCandidate(candidates, seenTexts, {
        question_text: `Is ${f.subject_name} located in ${f.object_name}?`,
        question_type: 'YES_NO',
        topic_entity: f.subject_name,
        origin: 'inferred',
        rule_name: f.rule_name,
        source_fact_ids: [f.id, ...f.derived_from_fact_ids],
        priority: 2,
        categoryKey: `inferred:located_in:${f.subject_name}`,
      });
    } else if (f.predicate === 'affiliated_with_location' || f.predicate === 'affiliated_with') {
      addCandidate(candidates, seenTexts, {
        question_text: `Is ${f.subject_name} affiliated with ${f.object_name}?`,
        question_type: 'YES_NO',
        topic_entity: f.subject_name,
        origin: 'inferred',
        rule_name: f.rule_name,
        source_fact_ids: [f.id, ...f.derived_from_fact_ids],
        priority: 2,
        categoryKey: `inferred:affiliated:${f.subject_name}`,
      });
    } else if (f.predicate === 'indirectly_causes') {
      addCandidate(candidates, seenTexts, {
        question_text: `What did ${f.subject_name} cause?`,
        question_type: 'CAUSAL',
        topic_entity: f.subject_name,
        origin: 'inferred',
        rule_name: f.rule_name,
        source_fact_ids: [f.id, ...f.derived_from_fact_ids],
        priority: 2,
        categoryKey: `inferred:causal:${f.subject_name}`,
      });
    }
  }

  // 2. Extracted direct, reverse, temporal, spatial, causal & list questions
  const awardSubjects = new Set<string>();
  for (const f of extractedFacts) {
    switch (f.predicate) {
      case 'studies':
        addCandidate(candidates, seenTexts, {
          question_text: `Who studies ${f.object_name}?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.object_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 3,
          categoryKey: `reverse:studies:${f.object_name}`,
        });
        addCandidate(candidates, seenTexts, {
          question_text: `What does ${f.subject_name} study?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 5,
          categoryKey: `direct:studies:${f.subject_name}`,
        });
        break;
      case 'studied_at':
        addCandidate(candidates, seenTexts, {
          question_text: /\buniversity\b/i.test(f.object_name)
            ? `Which university does ${f.subject_name} attend?`
            : `Where did ${f.subject_name} study?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 3,
          categoryKey: `direct:studied_at:${f.subject_name}`,
        });
        break;
      case 'has_year':
        addCandidate(candidates, seenTexts, {
          question_text: `Which year is ${f.subject_name} studying in?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 3,
          categoryKey: `direct:has_year:${f.subject_name}`,
        });
        break;
      case 'located_in':
        addCandidate(candidates, seenTexts, {
          question_text: `Where is ${f.subject_name} located?`,
          question_type: 'LOCATION',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 3,
          categoryKey: `direct:located_in:${f.subject_name}`,
        });
        break;
      case 'headquartered_in':
        addCandidate(candidates, seenTexts, {
          question_text: `Where is ${f.subject_name} headquartered?`,
          question_type: 'LOCATION',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `direct:headquartered_in:${f.subject_name}`,
        });
        break;
      case 'born_in':
        addCandidate(candidates, seenTexts, {
          question_text: `Where was ${f.subject_name} born?`,
          question_type: 'LOCATION',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `direct:born_in:${f.subject_name}`,
        });
        break;
      case 'born_year':
        addCandidate(candidates, seenTexts, {
          question_text: `When was ${f.subject_name} born?`,
          question_type: 'TEMPORAL',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `direct:born_year:${f.subject_name}`,
        });
        break;
      case 'founded_in':
        addCandidate(candidates, seenTexts, {
          question_text: `When was ${f.subject_name} founded?`,
          question_type: 'TEMPORAL',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 5,
          categoryKey: `direct:founded_in:${f.subject_name}`,
        });
        break;
      case 'launched_in':
        addCandidate(candidates, seenTexts, {
          question_text: `When was ${f.subject_name} launched?`,
          question_type: 'TEMPORAL',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 6,
          categoryKey: `direct:launched_in:${f.subject_name}`,
        });
        break;
      case 'discovered':
        addCandidate(candidates, seenTexts, {
          question_text: `What did ${f.subject_name} discover?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `direct:discovered:${f.subject_name}`,
        });
        addCandidate(candidates, seenTexts, {
          question_text: `Who discovered ${f.object_name}?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.object_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 6,
          categoryKey: `reverse:discovered:${f.object_name}`,
        });
        break;
      case 'invented':
        addCandidate(candidates, seenTexts, {
          question_text: `What did ${f.subject_name} invent?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `direct:invented:${f.subject_name}`,
        });
        addCandidate(candidates, seenTexts, {
          question_text: `Who invented ${f.object_name}?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.object_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 5,
          categoryKey: `reverse:invented:${f.object_name}`,
        });
        break;
      case 'developed':
        addCandidate(candidates, seenTexts, {
          question_text: `What did ${f.subject_name} develop?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `direct:developed:${f.subject_name}`,
        });
        break;
      case 'produces':
        addCandidate(candidates, seenTexts, {
          question_text: `What does ${f.subject_name} produce?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 5,
          categoryKey: `direct:produces:${f.subject_name}`,
        });
        break;
      case 'won_award':
        if (!awardSubjects.has(f.subject_name.toLowerCase())) {
          awardSubjects.add(f.subject_name.toLowerCase());
          addCandidate(candidates, seenTexts, {
            question_text: `List all of ${f.subject_name}'s awards.`,
            question_type: 'LIST',
            topic_entity: f.subject_name,
            origin: 'extracted',
            rule_name: null,
            source_fact_ids: [f.id],
            priority: 4,
            categoryKey: `list:awards:${f.subject_name}`,
          });
        }
        break;
      case 'caused_by':
        addCandidate(candidates, seenTexts, {
          question_text: `Why did ${f.subject_name}?`,
          question_type: 'CAUSAL',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `causal:why:${f.subject_name}`,
        });
        break;
      case 'causes':
        addCandidate(candidates, seenTexts, {
          question_text: `What did ${f.subject_name} cause?`,
          question_type: 'CAUSAL',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 5,
          categoryKey: `causal:causes:${f.subject_name}`,
        });
        break;
      case 'subsidiary_of':
      case 'part_of':
        addCandidate(candidates, seenTexts, {
          question_text: `What is the relationship between ${f.subject_name} and ${f.object_name}?`,
          question_type: 'RELATIONSHIP',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `rel:${f.subject_name}:${f.object_name}`,
        });
        break;
      case 'is_a':
      case 'role_of': {
        const isPerson = f.subject_type === 'person';
        addCandidate(candidates, seenTexts, {
          question_text: `${isPerson ? 'Who' : 'What'} is ${f.subject_name}?`,
          question_type: 'DEFINITION',
          topic_entity: f.subject_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 4,
          categoryKey: `def:${f.subject_name}`,
        });
        break;
      }
      case 'works_at':
        addCandidate(candidates, seenTexts, {
          question_text: `Who works at ${f.object_name}?`,
          question_type: 'ATTRIBUTE',
          topic_entity: f.object_name,
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [f.id],
          priority: 5,
          categoryKey: `reverse:works_at:${f.object_name}`,
        });
        break;
      default:
        if (f.predicate === 'has_value_dollars') {
          addCandidate(candidates, seenTexts, {
            question_text: `How much does ${f.subject_name} cost?`,
            question_type: 'ATTRIBUTE',
            topic_entity: f.subject_name,
            origin: 'extracted',
            rule_name: null,
            source_fact_ids: [f.id],
            priority: 4,
            categoryKey: `value:cost:${f.subject_name}`,
          });
        } else if (f.predicate.startsWith('has_value_')) {
          addCandidate(candidates, seenTexts, {
            question_text: `What facts are known about ${f.subject_name}?`,
            question_type: 'DEFINITION',
            topic_entity: f.subject_name,
            origin: 'extracted',
            rule_name: null,
            source_fact_ids: [f.id],
            priority: 6,
            categoryKey: `value:${f.predicate}:${f.subject_name}`,
          });
        } else if (
          f.predicate.startsWith('has_') &&
          f.predicate !== 'has_attribute' &&
          f.predicate !== 'has_role'
        ) {
          const attrLabel = f.predicate.slice(4).replace(/_/g, ' ');
          addCandidate(candidates, seenTexts, {
            question_text: `What is ${f.subject_name}'s ${attrLabel}?`,
            question_type: 'ATTRIBUTE',
            topic_entity: f.subject_name,
            origin: 'extracted',
            rule_name: null,
            source_fact_ids: [f.id],
            priority: 4,
            categoryKey: `possessive:${f.predicate}:${f.subject_name}`,
          });
        } else if (f.predicate === 'defeated') {
          addCandidate(candidates, seenTexts, {
            question_text: `Who defeated ${f.object_name}?`,
            question_type: 'ATTRIBUTE',
            topic_entity: f.object_name,
            origin: 'extracted',
            rule_name: null,
            source_fact_ids: [f.id],
            priority: 4,
            categoryKey: `reverse:defeated:${f.object_name}`,
          });
        } else if (f.predicate === 'is' || f.predicate.startsWith('prep_')) {
          addCandidate(candidates, seenTexts, {
            question_text: `What facts are known about ${f.subject_name}?`,
            question_type: 'DEFINITION',
            topic_entity: f.subject_name,
            origin: 'extracted',
            rule_name: null,
            source_fact_ids: [f.id],
            priority: 6,
            categoryKey: `summary:${f.subject_name}`,
          });
        }
        break;
    }
  }

  // 3. Entity summary questions for top connected entities
  const entities = store
    .listEntities(documentId)
    .filter((e) => e.fact_count >= 2 && e.entity_type !== 'date')
    .sort((a, b) => b.fact_count - a.fact_count)
    .slice(0, 3);

  for (const ent of entities) {
    addCandidate(candidates, seenTexts, {
      question_text: `What facts are known about ${ent.name}?`,
      question_type: 'DEFINITION',
      topic_entity: ent.name,
      origin: 'extracted',
      rule_name: null,
      source_fact_ids: [],
      priority: 6,
      categoryKey: `summary:${ent.name}`,
    });
  }

  return candidates;
}

export function generateSuggestedQuestionsForDocument(
  db: DatabaseSync,
  documentId: number,
  options?: { limit?: number },
): SuggestedQuestionRow[] {
  const store = new KnowledgeBaseStore(db);
  const settings = store.getSettings();
  const limit = Math.min(12, Math.max(5, options?.limit ?? settings.suggestions_limit ?? 8));

  const doc = store.getDocumentById(documentId);
  if (!doc) return [];

  const facts = store.listEnrichedFacts({ document_id: documentId });
  if (facts.length === 0) {
    store.replaceSuggestedQuestions(documentId, []);
    return [];
  }

  const rawCandidates = buildCandidatesFromFacts(facts, store, documentId);
  const qa = new QAService(db);

  // Verify every candidate against the deterministic QA engine so 0 unanswerable
  // or nearest-match-only questions are ever suggested.
  const verified: QuestionCandidate[] = [];
  for (const cand of rawCandidates) {
    const check = qa.dryRunAsk(cand.question_text, documentId, settings.max_backward_depth);
    if (check.answer_origin === 'not_found' || check.resolution_step === 'NEAREST-MATCH') continue;
    verified.push({
      ...cand,
      question_type: check.classified_type,
      origin: check.answer_origin === 'inferred' ? 'inferred' : cand.origin,
    });
  }

  // Sort by priority, then diversify by topic_entity and question_type
  verified.sort((a, b) => a.priority - b.priority);

  const selected: QuestionCandidate[] = [];
  const entityCount = new Map<string, number>();
  const typeCount = new Map<string, number>();
  const categoryCount = new Map<string, number>();

  // Pass 1: maximize diversity across categories, entities, and types
  for (const cand of verified) {
    if (selected.length >= limit) break;
    const entKey = cand.topic_entity.toLowerCase();
    const catCount = categoryCount.get(cand.categoryKey) || 0;
    const eCount = entityCount.get(entKey) || 0;
    const tCount = typeCount.get(cand.question_type) || 0;
    if (catCount >= 1 || eCount >= 3 || (tCount >= 4 && verified.length > limit)) continue;
    selected.push(cand);
    categoryCount.set(cand.categoryKey, catCount + 1);
    entityCount.set(entKey, eCount + 1);
    typeCount.set(cand.question_type, tCount + 1);
  }

  // Pass 2: fill remaining slots up to limit
  if (selected.length < limit) {
    const chosenSet = new Set(selected.map((s) => s.question_text.toLowerCase()));
    for (const cand of verified) {
      if (selected.length >= limit) break;
      if (chosenSet.has(cand.question_text.toLowerCase())) continue;
      selected.push(cand);
      chosenSet.add(cand.question_text.toLowerCase());
    }
  }

  return store.replaceSuggestedQuestions(
    documentId,
    selected.map((s) => ({
      document_id: documentId,
      question_text: s.question_text,
      question_type: s.question_type,
      topic_entity: s.topic_entity,
      origin: s.origin,
      rule_name: s.rule_name,
      source_fact_ids: s.source_fact_ids,
      priority: s.priority,
    })),
  );
}

export function getSuggestedQuestions(
  db: DatabaseSync,
  documentId: number | null = null,
  options?: { limit?: number; refresh?: boolean },
): SuggestedQuestionRow[] {
  const store = new KnowledgeBaseStore(db);
  const settings = store.getSettings();
  const limit = Math.min(12, Math.max(5, options?.limit ?? settings.suggestions_limit ?? 8));

  if (documentId !== null) {
    const existing = store.listSuggestedQuestions(documentId, limit);
    if (existing.length === 0 || options?.refresh) {
      return generateSuggestedQuestionsForDocument(db, documentId, { limit });
    }
    return existing;
  }

  // All Documents: ensure ready documents have suggestions populated
  const readyDocs = store.listDocuments().filter((d) => d.status === 'ready');
  for (const doc of readyDocs) {
    const cached = store.listSuggestedQuestions(doc.id, 1);
    if (cached.length === 0 || options?.refresh) {
      generateSuggestedQuestionsForDocument(db, doc.id, { limit });
    }
  }

  // Interleave across documents for rich variety
  const perDocLists = readyDocs.map((d) => store.listSuggestedQuestions(d.id, limit));
  const combined: SuggestedQuestionRow[] = [];
  const seen = new Set<string>();
  let round = 0;

  while (combined.length < limit) {
    let addedInRound = false;
    for (const list of perDocLists) {
      if (round < list.length) {
        const item = list[round];
        const key = item.question_text.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(item);
          if (combined.length >= limit) break;
        }
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return combined;
}
