import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKnowledgeTree,
  buildRelationshipNeighborhood,
  compute3DGraphLayout,
  filterGraphPayload,
} from './knowledgeGraph3d';
import type { DocumentSummary, EnrichedFact, KnowledgeGraphResponse } from '../types';

const sampleDocs: DocumentSummary[] = [
  {
    id: 1,
    filename: 'student_notes.txt',
    file_type: 'txt',
    upload_date: '2026-01-01T00:00:00.000Z',
    page_count: 1,
    raw_text_path: '/tmp/student_notes.txt',
    status: 'ready',
    error_reason: null,
    fact_count: 4,
    extracted_fact_count: 3,
    inferred_fact_count: 1,
    entity_count: 4,
    segment_count: 3,
  },
];

const sampleFacts: EnrichedFact[] = [
  {
    id: 1,
    document_id: 1,
    subject_entity_id: 1,
    predicate: 'is_a',
    object_entity_id: 2,
    object_literal: null,
    source_segment_id: 1,
    origin: 'extracted',
    derived_by_rule_id: null,
    confidence: 1,
    subject_name: 'Ravi',
    subject_type: 'person',
    object_name: 'student',
    object_type: 'concept',
    document_filename: 'student_notes.txt',
    page_number: 1,
    paragraph_index: 0,
    source_sentence: 'Ravi is a student.',
    rule_name: null,
    rule_description: null,
    derived_from_fact_ids: [],
  },
  {
    id: 2,
    document_id: 1,
    subject_entity_id: 1,
    predicate: 'studies',
    object_entity_id: 3,
    object_literal: null,
    source_segment_id: 2,
    origin: 'extracted',
    derived_by_rule_id: null,
    confidence: 1,
    subject_name: 'Ravi',
    subject_type: 'person',
    object_name: 'Artificial Intelligence',
    object_type: 'concept',
    document_filename: 'student_notes.txt',
    page_number: 1,
    paragraph_index: 0,
    source_sentence: 'Ravi studies Artificial Intelligence.',
    rule_name: null,
    rule_description: null,
    derived_from_fact_ids: [],
  },
  {
    id: 3,
    document_id: 1,
    subject_entity_id: 1,
    predicate: 'studied_at',
    object_entity_id: 4,
    object_literal: null,
    source_segment_id: 3,
    origin: 'extracted',
    derived_by_rule_id: null,
    confidence: 1,
    subject_name: 'Ravi',
    subject_type: 'person',
    object_name: 'ABC University',
    object_type: 'organization',
    document_filename: 'student_notes.txt',
    page_number: 1,
    paragraph_index: 0,
    source_sentence: 'Ravi attends ABC University.',
    rule_name: null,
    rule_description: null,
    derived_from_fact_ids: [],
  },
  {
    id: 4,
    document_id: 1,
    subject_entity_id: 1,
    predicate: 'is_a',
    object_entity_id: 5,
    object_literal: null,
    source_segment_id: null,
    origin: 'inferred',
    derived_by_rule_id: 12,
    confidence: 0.9,
    subject_name: 'Ravi',
    subject_type: 'person',
    object_name: 'Artificial Intelligence student',
    object_type: 'concept',
    document_filename: 'student_notes.txt',
    page_number: null,
    paragraph_index: null,
    source_sentence: null,
    rule_name: 'student_field_specialization',
    rule_description: 'If X is a student and X studies Y, then X is a Y student.',
    derived_from_fact_ids: [1, 2],
  },
];

const samplePayload: KnowledgeGraphResponse = {
  documents: sampleDocs,
  nodes: [
    {
      id: 'ravi',
      label: 'Ravi',
      kind: 'entity',
      entity_type: 'person',
      document_id: 1,
      document_filename: 'student_notes.txt',
      fact_count: 4,
      extracted_count: 3,
      inferred_count: 1,
      frame: { is_a: ['student', 'Artificial Intelligence student'], studies: ['Artificial Intelligence'] },
    },
    {
      id: 'student',
      label: 'student',
      kind: 'entity',
      entity_type: 'concept',
      document_id: 1,
      document_filename: 'student_notes.txt',
      fact_count: 1,
      extracted_count: 1,
      inferred_count: 0,
      frame: {},
    },
    {
      id: 'artificial intelligence',
      label: 'Artificial Intelligence',
      kind: 'entity',
      entity_type: 'concept',
      document_id: 1,
      document_filename: 'student_notes.txt',
      fact_count: 1,
      extracted_count: 1,
      inferred_count: 0,
      frame: {},
    },
    {
      id: 'abc university',
      label: 'ABC University',
      kind: 'entity',
      entity_type: 'organization',
      document_id: 1,
      document_filename: 'student_notes.txt',
      fact_count: 1,
      extracted_count: 1,
      inferred_count: 0,
      frame: {},
    },
    {
      id: 'artificial intelligence student',
      label: 'Artificial Intelligence student',
      kind: 'entity',
      entity_type: 'concept',
      document_id: 1,
      document_filename: 'student_notes.txt',
      fact_count: 1,
      extracted_count: 0,
      inferred_count: 1,
      frame: {},
    },
  ],
  edges: sampleFacts.map((f) => ({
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
  })),
  facts: sampleFacts,
  entities: [],
  predicates: ['is_a', 'studied_at', 'studies'],
  rules: [],
  counts: {
    documents: 1,
    entities: 5,
    extracted_edges: 3,
    inferred_edges: 1,
  },
};

test('compute3DGraphLayout produces finite, separated 3D coordinates deterministically', () => {
  const first = compute3DGraphLayout(samplePayload.nodes, samplePayload.edges);
  const second = compute3DGraphLayout(samplePayload.nodes, samplePayload.edges);

  assert.equal(first.nodes.length, 5);
  assert.equal(first.edges.length, 4);
  assert.deepEqual(first.nodes, second.nodes);

  for (let i = 0; i < first.nodes.length; i++) {
    const a = first.nodes[i];
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z));
    for (let j = i + 1; j < first.nodes.length; j++) {
      const b = first.nodes[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      assert.ok(dist >= 3.5, `Nodes ${a.id} and ${b.id} too close: ${dist}`);
    }
  }
});

test('filterGraphPayload filters by origin, predicate, and search query', () => {
  const inferredOnly = filterGraphPayload(samplePayload, {
    showExtracted: false,
    showInferred: true,
  });
  assert.equal(inferredOnly.edges.length, 1);
  assert.equal(inferredOnly.edges[0].origin, 'inferred');

  const searchUni = filterGraphPayload(samplePayload, {
    search: 'ABC University',
  });
  assert.equal(searchUni.edges.length, 1);
  assert.equal(searchUni.edges[0].predicate, 'studied_at');
});

test('buildKnowledgeTree constructs Document -> Entities -> Relationships & Inferred hierarchy', () => {
  const tree = buildKnowledgeTree(sampleDocs, samplePayload.nodes, sampleFacts);
  assert.equal(tree.kind, 'root');
  assert.equal(tree.children.length, 1);
  const docNode = tree.children[0];
  assert.equal(docNode.label, 'student_notes.txt');
  const personGroup = docNode.children.find((c) => c.label.includes('PERSON'));
  assert.ok(personGroup);
  const raviNode = personGroup.children.find((e) => e.label === 'Ravi');
  assert.ok(raviNode);
  assert.ok(raviNode.children.some((s) => s.label === 'RELATIONSHIPS & FACTS'));
  assert.ok(raviNode.children.some((s) => s.label === 'INFERRED KNOWLEDGE'));
});

test('buildRelationshipNeighborhood returns outgoing, incoming, and inferred rule premise chains', () => {
  const hood = buildRelationshipNeighborhood(
    'ravi',
    samplePayload.nodes,
    samplePayload.edges,
    sampleFacts,
  );
  assert.equal(hood.centerNode?.label, 'Ravi');
  assert.equal(hood.outgoing.length, 4);
  assert.equal(hood.inferredChains.length, 1);
  assert.equal(hood.inferredChains[0].premises.length, 2);
});
