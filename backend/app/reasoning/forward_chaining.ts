/**
 * Forward Chaining Inference Engine.
 *
 * Classical-AI Technique: Data-driven (bottom-up) forward chaining over a live
 * working memory of facts until a fixpoint is reached (a full pass over all
 * production rules yields zero new inferred facts). Every rule firing records
 * provenance (`derived_by_rule_id`, `facts_used`, `fact_produced_id`) in
 * `inference_log`.
 */
import type { EnrichedFact, RuleRow, TriplePattern } from '../db/models.ts';
import type { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';
import type { InvertedIndex } from '../knowledge_base/inverted_index.ts';
import { normalizeEntityMatchText, normalizeText } from '../extraction/patterns.ts';

export function isVariable(token: string): boolean {
  return token.startsWith('?');
}

export function predicateMatchesConstraint(constraint: string, factPredicate: string): boolean {
  const cNorm = normalizeText(constraint);
  const fNorm = normalizeText(factPredicate);
  if (!cNorm || !fNorm) return false;
  if (cNorm === '*') {
    return fNorm !== 'same_as';
  }
  if (cNorm.includes('|')) {
    return cNorm.split('|').some((part) => predicateMatchesConstraint(part.trim(), fNorm));
  }
  if (cNorm.endsWith('*')) {
    return fNorm.startsWith(cNorm.slice(0, -1));
  }
  return cNorm === fNorm;
}

export function matchPredicatePattern(
  patternPred: string,
  factPred: string,
  bindings: Record<string, string>,
): Record<string, string> | null {
  const fNorm = normalizeText(factPred);
  const nextBindings = { ...bindings };

  if (isVariable(patternPred)) {
    const colonIdx = patternPred.indexOf(':');
    const varName = colonIdx >= 0 ? patternPred.slice(0, colonIdx) : patternPred;
    const constraint = colonIdx >= 0 ? patternPred.slice(colonIdx + 1) : '*';
    if (!predicateMatchesConstraint(constraint, fNorm)) return null;

    const existing = nextBindings[varName];
    if (existing !== undefined) {
      if (normalizeText(existing) !== fNorm) return null;
    } else {
      nextBindings[varName] = fNorm;
    }
    return nextBindings;
  }

  return predicateMatchesConstraint(patternPred, fNorm) ? nextBindings : null;
}

export function matchPatternAgainstFact(
  pattern: TriplePattern,
  fact: EnrichedFact,
  bindings: Record<string, string>,
): Record<string, string> | null {
  const nextBindings = matchPredicatePattern(pattern.predicate, fact.predicate, bindings);
  if (!nextBindings) return null;

  // Unify subject
  if (isVariable(pattern.subject)) {
    const existing = nextBindings[pattern.subject];
    if (existing !== undefined) {
      if (normalizeEntityMatchText(existing) !== normalizeEntityMatchText(fact.subject_name)) return null;
    } else {
      nextBindings[pattern.subject] = fact.subject_name;
    }
  } else if (normalizeEntityMatchText(pattern.subject) !== normalizeEntityMatchText(fact.subject_name)) {
    return null;
  }

  // Unify object
  if (isVariable(pattern.object)) {
    const existing = nextBindings[pattern.object];
    if (existing !== undefined) {
      if (normalizeEntityMatchText(existing) !== normalizeEntityMatchText(fact.object_name)) return null;
    } else {
      nextBindings[pattern.object] = fact.object_name;
    }
  } else if (normalizeEntityMatchText(pattern.object) !== normalizeEntityMatchText(fact.object_name)) {
    return null;
  }

  return nextBindings;
}

export function findConditionMatches(
  conditions: TriplePattern[],
  workingMemory: EnrichedFact[],
  index = 0,
  bindings: Record<string, string> = {},
  usedFactIds: number[] = [],
): { bindings: Record<string, string>; usedFactIds: number[] }[] {
  if (index >= conditions.length) {
    return [{ bindings, usedFactIds }];
  }

  const pattern = conditions[index];
  const results: { bindings: Record<string, string>; usedFactIds: number[] }[] = [];

  for (const fact of workingMemory) {
    if (usedFactIds.includes(fact.id)) continue;
    const nextBindings = matchPatternAgainstFact(pattern, fact, bindings);
    if (!nextBindings) continue;

    const subResults = findConditionMatches(
      conditions,
      workingMemory,
      index + 1,
      nextBindings,
      [...usedFactIds, fact.id],
    );
    results.push(...subResults);
  }

  return results;
}

export function instantiatePattern(
  pattern: TriplePattern,
  bindings: Record<string, string>,
): TriplePattern | null {
  const subject = isVariable(pattern.subject) ? bindings[pattern.subject] : pattern.subject;
  const predKey = pattern.predicate.split(':')[0];
  const predicate = isVariable(pattern.predicate) ? bindings[predKey] : pattern.predicate;
  const object = isVariable(pattern.object) ? bindings[pattern.object] : pattern.object;
  if (!subject || !predicate || !object) return null;
  return {
    subject,
    predicate,
    object,
  };
}

export interface ForwardChainingResult {
  document_id: number;
  passes: number;
  inferred_count: number;
  steps_logged: number;
  fixpoint_reached: boolean;
}

/**
 * Run forward chaining to fixpoint for a single document.
 */
export function runForwardChaining(
  store: KnowledgeBaseStore,
  invertedIndex: InvertedIndex,
  documentId: number,
  options?: { resetInferred?: boolean; maxPasses?: number },
): ForwardChainingResult {
  if (options?.resetInferred) {
    store.deleteInferredFactsForDocument(documentId);
  }

  const rules: RuleRow[] = store.listRules();
  const workingMemory: EnrichedFact[] = store.listEnrichedFacts({ document_id: documentId });
  const maxPasses = options?.maxPasses ?? 12;

  const existingTripleKeys = new Set<string>(
    workingMemory.map(
      (f) => `${normalizeText(f.subject_name)}|${normalizeText(f.predicate)}|${normalizeText(f.object_name)}`,
    ),
  );

  let passes = 0;
  let inferredCount = 0;
  let stepNumber = 1;
  let fixpointReached = false;

  while (passes < maxPasses) {
    passes += 1;
    let addedInPass = 0;

    for (const rule of rules) {
      const matches = findConditionMatches(rule.condition_pattern, workingMemory);

      for (const match of matches) {
        const conclusion = instantiatePattern(rule.conclusion_pattern, match.bindings);
        if (!conclusion) continue;

        // Avoid trivial reflexive derivations (e.g., X located_in X)
        if (normalizeEntityMatchText(conclusion.subject) === normalizeEntityMatchText(conclusion.object)) {
          continue;
        }

        const tripleKey = `${normalizeEntityMatchText(conclusion.subject)}|${normalizeText(conclusion.predicate)}|${normalizeEntityMatchText(conclusion.object)}`;
        if (existingTripleKeys.has(tripleKey)) {
          continue;
        }

        // Resolve or create subject and object entities in this document
        const usedFacts = match.usedFactIds
          .map((id) => workingMemory.find((f) => f.id === id))
          .filter((f): f is EnrichedFact => Boolean(f));

        const primarySourceFact = usedFacts[0];
        const subjEntity = store.upsertEntity(
          documentId,
          conclusion.subject,
          primarySourceFact?.subject_type || 'other',
          primarySourceFact?.source_segment_id ?? null,
        );

        const existingObjFact = workingMemory.find(
          (f) =>
            normalizeEntityMatchText(f.subject_name) === normalizeEntityMatchText(conclusion.object) ||
            normalizeEntityMatchText(f.object_name) === normalizeEntityMatchText(conclusion.object),
        );
        const isNumericYear = /^\d{4}$/.test(conclusion.object);

        let objEntityId: number | null = null;
        let objLiteral: string | null = null;

        if (!isNumericYear) {
          const objType =
            existingObjFact &&
            normalizeEntityMatchText(existingObjFact.object_name) === normalizeEntityMatchText(conclusion.object)
              ? existingObjFact.object_type || 'other'
              : 'other';
          const objEntity = store.upsertEntity(
            documentId,
            conclusion.object,
            objType,
            primarySourceFact?.source_segment_id ?? null,
          );
          objEntityId = objEntity.id;
        } else {
          objLiteral = conclusion.object;
        }

        const { fact, created } = store.insertFact({
          document_id: documentId,
          subject_entity_id: subjEntity.id,
          predicate: conclusion.predicate,
          object_entity_id: objEntityId,
          object_literal: objLiteral,
          source_segment_id: primarySourceFact?.source_segment_id ?? null,
          origin: 'inferred',
          derived_by_rule_id: rule.id,
          confidence: 0.95,
        });

        if (!created) continue;

        existingTripleKeys.add(tripleKey);
        invertedIndex.indexFact(
          documentId,
          fact.id,
          conclusion.subject,
          conclusion.predicate,
          conclusion.object,
        );

        store.insertInferenceLog({
          question_id: null,
          rule_id: rule.id,
          facts_used: match.usedFactIds,
          fact_produced_id: fact.id,
          chaining_type: 'forward',
          step_number: stepNumber,
          step_detail: {
            goal: conclusion,
            bindings: match.bindings,
            status: 'derived',
            rule_name: rule.name,
            message: `Fired rule "${rule.name}" to infer (${conclusion.subject}, ${conclusion.predicate}, ${conclusion.object})`,
          },
        });

        const enrichedNewFact = store.getFactById(fact.id);
        if (enrichedNewFact) {
          workingMemory.push(enrichedNewFact);
        }

        stepNumber += 1;
        addedInPass += 1;
        inferredCount += 1;
      }
    }

    if (addedInPass === 0) {
      fixpointReached = true;
      break;
    }
  }

  return {
    document_id: documentId,
    passes,
    inferred_count: inferredCount,
    steps_logged: stepNumber - 1,
    fixpoint_reached: fixpointReached,
  };
}
