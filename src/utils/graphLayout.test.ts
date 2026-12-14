import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampZoom,
  computeGraphLayout,
  computeVisualProofTreeLayout,
  computeWheelZoomTransform,
} from './graphLayout';
import type { EnrichedFact, ProofTraceNode } from '../types';

function makeFact(id: number, subj: string, pred: string, obj: string): EnrichedFact {
  return {
    id,
    document_id: 1,
    subject_entity_id: id * 10,
    predicate: pred,
    object_entity_id: id * 10 + 1,
    object_literal: null,
    source_segment_id: 1,
    origin: id % 2 === 0 ? 'inferred' : 'extracted',
    derived_by_rule_id: null,
    confidence: 1,
    subject_name: subj,
    subject_type: 'person',
    object_name: obj,
    object_type: 'location',
    document_filename: 'doc.txt',
    page_number: 1,
    paragraph_index: 0,
    source_sentence: `${subj} ${pred} ${obj}`,
    rule_name: null,
    rule_description: null,
    derived_from_fact_ids: [],
  };
}

test('clampZoom respects min and max bounds', () => {
  assert.equal(clampZoom(0.1, 0.35, 2.6), 0.35);
  assert.equal(clampZoom(4.5, 0.35, 2.6), 2.6);
  assert.equal(clampZoom(1.25, 0.35, 2.6), 1.25);
});

test('computeWheelZoomTransform zooms in on negative deltaY and keeps pointer fixed', () => {
  const res = computeWheelZoomTransform({
    deltaY: -120,
    currentZoom: 1,
    panX: 0,
    panY: 0,
    pointerX: 250,
    pointerY: 150,
  });
  assert.ok(res.zoom > 1);
  assert.ok(res.panX < 0);
  assert.ok(res.panY < 0);

  const out = computeWheelZoomTransform({
    deltaY: 120,
    currentZoom: res.zoom,
    panX: res.panX,
    panY: res.panY,
    pointerX: 250,
    pointerY: 150,
  });
  assert.ok(out.zoom < res.zoom);
});

test('computeGraphLayout builds nodes for clustered and radial modes', () => {
  const facts = [
    makeFact(1, 'Marie Curie', 'born_in', 'Warsaw'),
    makeFact(2, 'Warsaw', 'located_in', 'Poland'),
    makeFact(3, 'Marie Curie', 'birthplace_in', 'Poland'),
  ];

  const clustered = computeGraphLayout(facts, 'clustered');
  assert.equal(clustered.nodes.length, 3);
  assert.equal(clustered.edges.length, 3);

  const radial = computeGraphLayout(facts, 'radial');
  assert.equal(radial.nodes.length, 3);
  assert.ok(radial.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test('computeVisualProofTreeLayout respects collapsed branches', () => {
  const tree: ProofTraceNode = {
    step_number: 3,
    chaining_type: 'backward',
    goal: '(Marie Curie, birthplace_in, Poland)',
    status: 'inferred_by_rule',
    rule_name: 'birthplace_country_inference',
    rule_description: 'Birthplace rule',
    bindings: {},
    fact_id: 3,
    fact_triple: '(Marie Curie, birthplace_in, Poland)',
    source_citation: null,
    children: [
      {
        step_number: 1,
        chaining_type: 'backward',
        goal: '(Marie Curie, born_in, Warsaw)',
        status: 'base_fact',
        rule_name: null,
        rule_description: null,
        bindings: {},
        fact_id: 1,
        fact_triple: '(Marie Curie, born_in, Warsaw)',
        source_citation: 'bio.txt, p.1',
        children: [],
      },
      {
        step_number: 2,
        chaining_type: 'backward',
        goal: '(Warsaw, located_in, Poland)',
        status: 'base_fact',
        rule_name: null,
        rule_description: null,
        bindings: {},
        fact_id: 2,
        fact_triple: '(Warsaw, located_in, Poland)',
        source_citation: 'bio.txt, p.1',
        children: [],
      },
    ],
  };

  const expanded = computeVisualProofTreeLayout(tree, new Set());
  assert.equal(expanded.nodes.length, 3);

  const collapsed = computeVisualProofTreeLayout(tree, new Set(['0']));
  assert.equal(collapsed.nodes.length, 1);
});
