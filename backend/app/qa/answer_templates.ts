/**
 * Template-Based Answer Generator (Section 10 + Section C Nearest-Match Formatting).
 *
 * Classical-AI Technique: Deterministic slot-filling NLG templates mapped by
 * classified question type and predicate, paired with explicit source evidence
 * citations and literal sentence display for nearest-match fallback. Zero LLMs.
 */
import type {
  EnrichedFact,
  EvidenceItem,
  ProofTraceNode,
  QuestionType,
} from '../db/models.ts';

export function predicateToPhrase(
  subject: string,
  predicate: string,
  object: string,
): string {
  if (predicate === 'is') {
    return `${subject} is ${object}`;
  }
  if (predicate === 'same_as') {
    return `${subject} is also known as ${object}`;
  }
  if (predicate === 'occurred_in') {
    return `${subject} occurred in ${object}`;
  }
  if (predicate === 'occurred_before') {
    return `${subject} occurred before ${object}`;
  }
  if (predicate === 'occurred_after') {
    return `${subject} occurred after ${object}`;
  }
  if (predicate === 'comparative_than') {
    return `${subject} is greater or faster than ${object}`;
  }
  if (predicate.startsWith('is_superlative_')) {
    const noun = predicate.slice('is_superlative_'.length).replace(/_/g, ' ');
    return `${subject} is the ${noun}`;
  }
  if (predicate === 'has_value_dollars') {
    return `${subject} costs $${object}`;
  }
  if (predicate.startsWith('has_value_')) {
    const unit = predicate.slice('has_value_'.length).replace(/_/g, ' ');
    return `${subject} has a value of ${object} ${unit}`;
  }
  if (predicate.startsWith('prep_')) {
    const prep = predicate.slice('prep_'.length).replace(/_/g, ' ');
    return `${subject} (${prep}) ${object}`;
  }
  if (
    predicate.startsWith('has_') &&
    predicate !== 'has_role' &&
    predicate !== 'has_attribute' &&
    predicate !== 'has_year'
  ) {
    const attr = predicate.slice('has_'.length).replace(/_/g, ' ');
    return `${subject}'s ${attr} is ${object}`;
  }

  switch (predicate) {
    case 'is_a':
      return `${subject} is a ${object}`;
    case 'has_role':
      return `${subject} holds the role of ${object}`;
    case 'role_of':
      return `${subject} holds a leadership/key role at ${object}`;
    case 'has_attribute':
      return `${subject} has ${object}`;
    case 'born_year':
      return `${subject} was born in ${object}`;
    case 'born_in':
      return `${subject} was born in ${object}`;
    case 'birthplace_in':
      return `${subject}'s birthplace is in ${object}`;
    case 'founded_in':
      return `${subject} was founded in ${object}`;
    case 'headquartered_in':
      return `${subject} is headquartered in ${object}`;
    case 'located_in':
      return `${subject} is located in ${object}`;
    case 'part_of':
      return `${subject} is part of ${object}`;
    case 'studied_at':
      return `${subject} studied at ${object}`;
    case 'studied_in':
      return `${subject} studied in ${object}`;
    case 'studies':
      return `${subject} studies ${object}`;
    case 'has_year':
      return `${subject} is in ${object}`;
    case 'teaches':
      return `${subject} teaches ${object}`;
    case 'discovered':
      return `${subject} discovered ${object}`;
    case 'invented':
      return `${subject} invented ${object}`;
    case 'developed':
      return `${subject} developed ${object}`;
    case 'works_at':
      return `${subject} works at ${object}`;
    case 'contributed_to':
      return `${subject} contributed to ${object}`;
    case 'won_award':
      return `${subject} won the ${object}`;
    case 'honored_with':
      return `${subject} was honored with ${object}`;
    case 'awarded_in':
      return `${subject} was awarded in ${object}`;
    case 'launched':
      return `${subject} launched ${object}`;
    case 'launched_in':
      return `${subject} was launched in ${object}`;
    case 'produces':
      return `${subject} produces ${object}`;
    case 'subsidiary_of':
      return `${subject} is a subsidiary of ${object}`;
    case 'affiliated_with':
    case 'affiliated_with_location':
      return `${subject} is affiliated with ${object}`;
    case 'causes':
      return `${subject} caused ${object}`;
    case 'indirectly_causes':
      return `${subject} indirectly caused ${object}`;
    case 'caused_by':
      return `${subject} was caused by ${object}`;
    case 'active_since':
      return `${subject} has been active since ${object}`;
    case 'defeated':
      return `${subject} defeated ${object}`;
    default:
      return `${subject} ${predicate.replace(/_/g, ' ')} ${object}`;
  }
}

export function renderTemplateAnswer(
  classifiedType: QuestionType,
  triples: { subject: string; predicate: string; object: string }[],
): string {
  const uniqueTriples: { subject: string; predicate: string; object: string }[] = [];
  const seenTriples = new Set<string>();
  for (const triple of triples) {
    const key = [
      triple.subject.trim().toLowerCase(),
      triple.predicate.trim().toLowerCase(),
      triple.object.trim().toLowerCase(),
    ].join('\u0000');
    if (seenTriples.has(key)) continue;
    seenTriples.add(key);
    uniqueTriples.push(triple);
  }

  if (uniqueTriples.length === 0) {
    return 'Not found in the knowledge base. The document does not contain enough information or matching terms to answer this question.';
  }

  const primary = uniqueTriples[0];

  switch (classifiedType) {
    case 'DEFINITION': {
      const clauses = uniqueTriples
        .slice(0, 3)
        .map((t) => predicateToPhrase(t.subject, t.predicate, t.object));
      return `${clauses.join('; ')}.`;
    }
    case 'LOCATION':
    case 'TEMPORAL':
      return `${predicateToPhrase(primary.subject, primary.predicate, primary.object)}.`;
    case 'CAUSAL':
      if (primary.predicate === 'caused_by') {
        if (/\b(?:grew|increased|rose|fell|dropped|declined|improved)\b/i.test(primary.subject)) {
          return `${primary.subject} because ${primary.object}.`;
        }
        return `${primary.subject} was caused by ${primary.object}.`;
      }
      return `${primary.subject} caused ${primary.object}.`;
    case 'YES_NO':
      return `Yes, because ${predicateToPhrase(primary.subject, primary.predicate, primary.object)}.`;
    case 'LIST': {
      const objects = Array.from(new Set(triples.map((t) => t.object)));
      return `${primary.subject} (${primary.predicate.replace(/_/g, ' ')}): ${objects.join(', ')}.`;
    }
    case 'RELATIONSHIP': {
      const clauses = uniqueTriples
        .slice(0, 3)
        .map((t) => predicateToPhrase(t.subject, t.predicate, t.object));
      return `${clauses.join('; ')}.`;
    }
    case 'ATTRIBUTE':
    default:
      if (uniqueTriples.length > 1) {
        const objects = Array.from(new Set(uniqueTriples.map((t) => t.object)));
        return `${predicateToPhrase(primary.subject, primary.predicate, objects.join(' and '))}.`;
      }
      return `${predicateToPhrase(primary.subject, primary.predicate, primary.object)}.`;
  }
}

export function renderNearestMatchAnswer(
  fact: EnrichedFact,
  matchedTokens: string[],
): string {
  const tokenNote =
    matchedTokens.length > 0 ? ` (matched keywords: ${matchedTokens.join(', ')})` : '';
  let sentence = fact.source_sentence?.trim();
  if (sentence) {
    sentence = sentence.replace(/(.{15,}?)(?:\s*[;,]?\s*\1){1,}/gi, '$1');
    const seen = new Set<string>();
    sentence = sentence
      .split(/(?<=[.!?])\s+|(?:;\s*|\s+-\s+)/)
      .map((part) => part.trim())
      .filter((part) => {
        if (!part) return false;
        const key = part.toLowerCase().replace(/\s+/g, ' ');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .join(' ');
  }
  if (sentence) {
    return `Closest match found${tokenNote}: "${sentence}"`;
  }
  return `Closest match found${tokenNote}: ${predicateToPhrase(
    fact.subject_name,
    fact.predicate,
    fact.object_name,
  )}.`;
}

export function factsToEvidence(facts: EnrichedFact[]): EvidenceItem[] {
  const seen = new Set<number>();
  const items: EvidenceItem[] = [];

  for (const f of facts) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    items.push({
      fact_id: f.id,
      subject: f.subject_name,
      predicate: f.predicate,
      object: f.object_name,
      origin: f.origin,
      document_id: f.document_id,
      document_filename: f.document_filename,
      page_number: f.page_number,
      paragraph_index: f.paragraph_index,
      source_sentence: f.source_sentence,
      rule_name: f.rule_name,
      rule_description: f.rule_description,
    });
  }

  return items;
}

export function flattenProofTraceFacts(nodes: ProofTraceNode[]): number[] {
  const ids = new Set<number>();
  function visit(node: ProofTraceNode) {
    if (node.fact_id) ids.add(node.fact_id);
    for (const child of node.children) visit(child);
  }
  for (const n of nodes) visit(n);
  return Array.from(ids);
}
