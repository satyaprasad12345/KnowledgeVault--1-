/**
 * Seeded IF-THEN Production Rules (Section 6.3).
 *
 * Classical-AI Technique: Symbolic production rules with variable bindings
 * (?x, ?y, ?z) covering spatial transitivity, part-of inheritance, birthplace
 * containment, organizational affiliation, causal chaining, and temporal activity.
 */
import type { TriplePattern } from '../db/models.ts';
import type { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';

export interface ProductionRuleDefinition {
  name: string;
  description: string;
  condition_pattern: TriplePattern[];
  conclusion_pattern: TriplePattern;
  priority: number;
}

export const SEEDED_RULES: ProductionRuleDefinition[] = [
  {
    name: 'location_transitivity',
    description: 'If X is located in Y and Y is located in Z, then X is located in Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'located_in', object: '?y' },
      { subject: '?y', predicate: 'located_in', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'located_in', object: '?z' },
    priority: 1,
  },
  {
    name: 'located_part_of_transitivity',
    description: 'If X is located in Y and Y is part of Z, then X is located in Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'located_in', object: '?y' },
      { subject: '?y', predicate: 'part_of', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'located_in', object: '?z' },
    priority: 2,
  },
  {
    name: 'part_of_transitivity',
    description: 'If X is part of Y and Y is part of Z, then X is part of Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'part_of', object: '?y' },
      { subject: '?y', predicate: 'part_of', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'part_of', object: '?z' },
    priority: 3,
  },
  {
    name: 'birthplace_country_inference',
    description: 'If person X was born in city Y and Y is located in region/country Z, then X has birthplace in Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'born_in', object: '?y' },
      { subject: '?y', predicate: 'located_in', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'birthplace_in', object: '?z' },
    priority: 4,
  },
  {
    name: 'headquarters_location_inheritance',
    description: 'If organization X is headquartered in Y and Y is located in Z, then X is located in Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'headquartered_in', object: '?y' },
      { subject: '?y', predicate: 'located_in', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'located_in', object: '?z' },
    priority: 5,
  },
  {
    name: 'study_location_inheritance',
    description: 'If person X studied at institution Y and Y is located in Z, then X studied in Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'studied_at', object: '?y' },
      { subject: '?y', predicate: 'located_in', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'studied_in', object: '?z' },
    priority: 6,
  },
  {
    name: 'subsidiary_location_affiliation',
    description: 'If X is a subsidiary of Y and Y is located in Z, then X is affiliated with location Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'subsidiary_of', object: '?y' },
      { subject: '?y', predicate: 'located_in', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'affiliated_with_location', object: '?z' },
    priority: 7,
  },
  {
    name: 'role_affiliation_inference',
    description: 'If person X holds a role of organization Y, then X is affiliated with Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'role_of', object: '?y' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'affiliated_with', object: '?y' },
    priority: 8,
  },
  {
    name: 'discovery_contribution_inference',
    description: 'If X discovered Y, then X contributed to Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'discovered', object: '?y' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'contributed_to', object: '?y' },
    priority: 9,
  },
  {
    name: 'award_recognition_inference',
    description: 'If X won award Y, then X is honored with Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'won_award', object: '?y' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'honored_with', object: '?y' },
    priority: 10,
  },
  {
    name: 'causal_transitivity',
    description: 'If X causes Y and Y causes Z, then X indirectly causes Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'causes', object: '?y' },
      { subject: '?y', predicate: 'causes', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'indirectly_causes', object: '?z' },
    priority: 11,
  },
  {
    name: 'temporal_activity_inference',
    description: 'If organization X was founded in year Y and launched product Z, then X has been active since Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'founded_in', object: '?y' },
      { subject: '?x', predicate: 'launched', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'active_since', object: '?y' },
    priority: 12,
  },
  {
    name: 'invention_contribution_inference',
    description: 'If person X invented Y, then X contributed to Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'invented', object: '?y' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'contributed_to', object: '?y' },
    priority: 13,
  },
  {
    name: 'development_production_inference',
    description: 'If X developed Y, then X produces/created Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'developed', object: '?y' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'produces', object: '?y' },
    priority: 14,
  },
  {
    name: 'role_location_affiliation',
    description: 'If X holds a role at Y and Y is located in Z, then X is affiliated with location Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'role_of', object: '?y' },
      { subject: '?y', predicate: 'located_in', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'affiliated_with_location', object: '?z' },
    priority: 15,
  },
  {
    name: 'works_affiliation_inference',
    description: 'If person X works at organization Y, then X is affiliated with Y.',
    condition_pattern: [
      { subject: '?x', predicate: 'works_at', object: '?y' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'affiliated_with', object: '?y' },
    priority: 16,
  },
  {
    name: 'indirect_causal_transitivity',
    description: 'If X indirectly causes Y and Y causes Z, then X indirectly causes Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'indirectly_causes', object: '?y' },
      { subject: '?y', predicate: 'causes', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'indirectly_causes', object: '?z' },
    priority: 17,
  },
  {
    name: 'attribute_inheritance',
    description: 'If X is_a/is Y and Y has_<attr> Z, then X inherits has_<attr> Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'is|is_a', object: '?y' },
      { subject: '?y', predicate: '?pred:has_*', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: '?pred', object: '?z' },
    priority: 18,
  },
  {
    name: 'alias_symmetry_mutual',
    description: 'If X same_as Y, then Y same_as X.',
    condition_pattern: [
      { subject: '?x', predicate: 'same_as', object: '?y' },
    ],
    conclusion_pattern: { subject: '?y', predicate: 'same_as', object: '?x' },
    priority: 19,
  },
  {
    name: 'alias_subject_transfer',
    description: 'If X same_as Y and (X, P, Z), then (Y, P, Z) via wildcard predicate transfer.',
    condition_pattern: [
      { subject: '?x', predicate: 'same_as', object: '?y' },
      { subject: '?x', predicate: '?pred:*', object: '?z' },
    ],
    conclusion_pattern: { subject: '?y', predicate: '?pred', object: '?z' },
    priority: 20,
  },
  {
    name: 'alias_object_transfer',
    description: 'If X same_as Y and (Z, P, X), then (Z, P, Y) via wildcard predicate transfer.',
    condition_pattern: [
      { subject: '?x', predicate: 'same_as', object: '?y' },
      { subject: '?z', predicate: '?pred:*', object: '?x' },
    ],
    conclusion_pattern: { subject: '?z', predicate: '?pred', object: '?y' },
    priority: 21,
  },
  {
    name: 'temporal_ordering_transitivity',
    description: 'If X occurred_before Y and Y occurred_before Z, then X occurred_before Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'occurred_before', object: '?y' },
      { subject: '?y', predicate: 'occurred_before', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'occurred_before', object: '?z' },
    priority: 22,
  },
  {
    name: 'preposition_location_transitivity',
    description: 'If X sits/lies/is in/at/near Y and Y is located_in or part_of Z, then X is located_in Z.',
    condition_pattern: [
      { subject: '?x', predicate: 'prep_in|prep_at|prep_on|prep_near', object: '?y' },
      { subject: '?y', predicate: 'located_in|part_of', object: '?z' },
    ],
    conclusion_pattern: { subject: '?x', predicate: 'located_in', object: '?z' },
    priority: 23,
  },
];

export function ensureSeededRules(store: KnowledgeBaseStore): void {
  for (const rule of SEEDED_RULES) {
    store.upsertRule(rule);
  }
}
