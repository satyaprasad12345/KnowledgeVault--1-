import type {
  DocumentSummary,
  EnrichedFact,
  EntityType,
  GraphEdgePayload,
  GraphNodePayload,
  KnowledgeGraphResponse,
} from '../types';

export interface Graph3DNode extends GraphNodePayload {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: string;
  degree: number;
}

export interface Graph3DEdge extends GraphEdgePayload {
  curveOffset: number;
}

export interface KnowledgeTreeNode {
  id: string;
  kind: 'root' | 'document' | 'type_group' | 'entity' | 'section' | 'fact' | 'inferred_fact';
  label: string;
  sublabel?: string;
  color: string;
  count?: number;
  entityId?: string;
  factId?: number;
  origin?: 'extracted' | 'inferred';
  ruleName?: string | null;
  children: KnowledgeTreeNode[];
}

export interface RelationshipNeighborhood {
  centerNode: GraphNodePayload | null;
  outgoing: GraphEdgePayload[];
  incoming: GraphEdgePayload[];
  inferredChains: {
    inferredFact: EnrichedFact;
    premises: EnrichedFact[];
  }[];
  neighborNodes: GraphNodePayload[];
}

export const ENTITY_COLORS: Record<string, string> = {
  person: '#FFC93C',
  location: '#2ECC71',
  organization: '#60A5FA',
  concept: '#C084FC',
  date: '#FB923C',
  other: '#FB923C',
  document: '#F5F5F5',
  fact: '#FFC93C',
  inferred: '#2ECC71',
};

export function getEntityColor(entityType: EntityType | string | null | undefined): string {
  if (!entityType) return ENTITY_COLORS.other;
  return ENTITY_COLORS[entityType] || ENTITY_COLORS.other;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function filterGraphPayload(
  data: KnowledgeGraphResponse,
  filters: {
    search?: string;
    documentId?: number | null;
    hiddenTypes?: Set<string>;
    predicate?: string | null;
    showExtracted?: boolean;
    showInferred?: boolean;
  },
): { nodes: GraphNodePayload[]; edges: GraphEdgePayload[]; facts: EnrichedFact[] } {
  const q = (filters.search || '').trim().toLowerCase();
  const docId = filters.documentId ?? null;
  const hiddenTypes = filters.hiddenTypes ?? new Set<string>();
  const predicate = filters.predicate && filters.predicate !== 'all' ? filters.predicate : null;
  const showExtracted = filters.showExtracted ?? true;
  const showInferred = filters.showInferred ?? true;

  const nodeById = new Map<string, GraphNodePayload>();
  for (const n of data.nodes) nodeById.set(n.id, n);

  const normType = (t: string | undefined | null) =>
    !t || t === 'date' ? 'other' : t;

  const edges = data.edges.filter((e) => {
    if (docId && e.document_id !== docId) return false;
    if (e.origin === 'extracted' && !showExtracted) return false;
    if (e.origin === 'inferred' && !showInferred) return false;
    if (predicate && e.predicate !== predicate) return false;

    const src = nodeById.get(e.source);
    const dst = nodeById.get(e.target);
    if (src && hiddenTypes.has(normType(src.entity_type)) && dst && hiddenTypes.has(normType(dst.entity_type))) {
      return false;
    }

    if (q) {
      const srcMatch = src?.label.toLowerCase().includes(q) || e.source.includes(q);
      const dstMatch = dst?.label.toLowerCase().includes(q) || e.target.includes(q);
      const predMatch = e.predicate.toLowerCase().includes(q);
      const ruleMatch = (e.rule_name || '').toLowerCase().includes(q);
      const sentMatch = (e.source_sentence || '').toLowerCase().includes(q);
      if (!srcMatch && !dstMatch && !predMatch && !ruleMatch && !sentMatch) {
        return false;
      }
    }
    return true;
  });

  const activeNodeIds = new Set<string>();
  for (const e of edges) {
    activeNodeIds.add(e.source);
    activeNodeIds.add(e.target);
  }

  // Also include directly searched matching nodes even if no edges pass
  const nodes = data.nodes.filter((n) => {
    if (hiddenTypes.has(normType(n.entity_type))) return false;
    if (activeNodeIds.has(n.id)) return true;
    if (q && n.label.toLowerCase().includes(q) && (!docId || n.document_id === docId)) {
      return true;
    }
    return false;
  });

  const edgeFactIds = new Set(edges.map((e) => e.fact_id));
  const facts = data.facts.filter((f) => edgeFactIds.has(f.id));

  return { nodes, edges, facts };
}

export function compute3DGraphLayout(
  nodesInput: GraphNodePayload[],
  edgesInput: GraphEdgePayload[],
  spread = 28,
): { nodes: Graph3DNode[]; edges: Graph3DEdge[] } {
  if (nodesInput.length === 0) {
    return { nodes: [], edges: [] };
  }

  const degreeMap = new Map<string, number>();
  for (const n of nodesInput) degreeMap.set(n.id, 0);
  for (const e of edgesInput) {
    degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
    degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
  }

  // Deterministic Fibonacci-sphere initialization scaled by degree & hash
  const sorted = [...nodesInput].sort(
    (a, b) => (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.id.localeCompare(b.id),
  );
  const count = sorted.length;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  const nodes: Graph3DNode[] = sorted.map((n, idx) => {
    const deg = degreeMap.get(n.id) || 1;
    const h = hashSeed(n.id);
    // Higher degree nodes gravitate closer to center
    const shell = count === 1 ? 0 : Math.max(0.22, 1 - Math.min(0.65, deg / (count + 3))) * spread;
    const yNorm = count === 1 ? 0 : 1 - (idx / Math.max(1, count - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const theta = goldenAngle * idx + (h % 360) * (Math.PI / 1800);

    return {
      ...n,
      x: count === 1 ? 0 : Number((Math.cos(theta) * radiusAtY * shell).toFixed(3)),
      y: count === 1 ? 0 : Number((yNorm * shell * 0.72).toFixed(3)),
      z: count === 1 ? 0 : Number((Math.sin(theta) * radiusAtY * shell).toFixed(3)),
      radius: Number(Math.min(2.15, 0.72 + Math.sqrt(deg) * 0.24).toFixed(3)),
      color: getEntityColor(n.entity_type),
      degree: deg,
    };
  });

  // Deterministic 3D force-directed relaxation for clean clustering and spacing
  const idxById = new Map(nodes.map((n, i) => [n.id, i]));
  const nLen = nodes.length;
  const idealDist = Math.max(8.5, Math.min(16, spread * 0.45));
  const minDist = 4.2;

  for (let iter = 0; iter < 55; iter++) {
    const fx = new Float64Array(nLen);
    const fy = new Float64Array(nLen);
    const fz = new Float64Array(nLen);

    // Pairwise repulsion
    for (let i = 0; i < nLen; i++) {
      for (let j = i + 1; j < nLen; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dz = nodes[i].z - nodes[j].z;
        const distSq = dx * dx + dy * dy + dz * dz || 0.01;
        const dist = Math.sqrt(distSq);
        if (dist > spread * 1.35) continue;
        const rep = ((idealDist * idealDist) / distSq) * 0.68;
        const ux = dx / dist;
        const uy = dy / dist;
        const uz = dz / dist;
        fx[i] += ux * rep;
        fy[i] += uy * rep;
        fz[i] += uz * rep;
        fx[j] -= ux * rep;
        fy[j] -= uy * rep;
        fz[j] -= uz * rep;
      }
    }

    // Spring attraction along edges
    for (const e of edgesInput) {
      const i = idxById.get(e.source);
      const j = idxById.get(e.target);
      if (i === undefined || j === undefined || i === j) continue;
      const dx = nodes[j].x - nodes[i].x;
      const dy = nodes[j].y - nodes[i].y;
      const dz = nodes[j].z - nodes[i].z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
      const att = (dist - idealDist) * 0.085;
      const ux = dx / dist;
      const uy = dy / dist;
      const uz = dz / dist;
      fx[i] += ux * att;
      fy[i] += uy * att;
      fz[i] += uz * att;
      fx[j] -= ux * att;
      fy[j] -= uy * att;
      fz[j] -= uz * att;
    }

    // Gentle centering gravity
    for (let i = 0; i < nLen; i++) {
      fx[i] -= nodes[i].x * 0.025;
      fy[i] -= nodes[i].y * 0.032;
      fz[i] -= nodes[i].z * 0.025;
    }

    const step = 0.34 * (1 - iter / 72);
    for (let i = 0; i < nLen; i++) {
      nodes[i].x = Number((nodes[i].x + fx[i] * step).toFixed(3));
      nodes[i].y = Number((nodes[i].y + fy[i] * step).toFixed(3));
      nodes[i].z = Number((nodes[i].z + fz[i] * step).toFixed(3));
    }
  }

  // Minimum distance separation pass
  for (let pass = 0; pass < 12; pass++) {
    for (let i = 0; i < nLen; i++) {
      for (let j = i + 1; j < nLen; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dz = nodes[i].z - nodes[j].z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
        if (dist < minDist) {
          const push = ((minDist - dist) * 0.5) / dist;
          nodes[i].x = Number((nodes[i].x + dx * push).toFixed(3));
          nodes[i].y = Number((nodes[i].y + dy * push).toFixed(3));
          nodes[i].z = Number((nodes[i].z + dz * push).toFixed(3));
          nodes[j].x = Number((nodes[j].x - dx * push).toFixed(3));
          nodes[j].y = Number((nodes[j].y - dy * push).toFixed(3));
          nodes[j].z = Number((nodes[j].z - dz * push).toFixed(3));
        }
      }
    }
  }

  // Assign subtle curve offsets when multiple predicates connect the same pair
  const pairCounter = new Map<string, number>();
  const edges: Graph3DEdge[] = edgesInput.map((e) => {
    const pairKey = [e.source, e.target].sort().join('::');
    const seen = pairCounter.get(pairKey) || 0;
    pairCounter.set(pairKey, seen + 1);
    const sign = seen % 2 === 0 ? 1 : -1;
    const magnitude = seen === 0 ? 0 : Math.ceil(seen / 2) * 1.45;
    return {
      ...e,
      curveOffset: sign * magnitude,
    };
  });

  return { nodes, edges };
}

export function buildKnowledgeTree(
  documents: DocumentSummary[],
  nodes: GraphNodePayload[],
  facts: EnrichedFact[],
): KnowledgeTreeNode {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const docsWithFacts = documents.filter((doc) =>
    facts.some((f) => f.document_id === doc.id),
  );
  const activeDocs = docsWithFacts.length > 0 ? docsWithFacts : documents;

  const docChildren: KnowledgeTreeNode[] = activeDocs.map((doc) => {
    const docFacts = facts.filter((f) => f.document_id === doc.id);
    const entitiesByType = new Map<string, Map<string, EnrichedFact[]>>();

    for (const fact of docFacts) {
      const sType = fact.subject_type === 'date' ? 'other' : fact.subject_type;
      if (!entitiesByType.has(sType)) entitiesByType.set(sType, new Map());
      const entMap = entitiesByType.get(sType)!;
      if (!entMap.has(fact.subject_name)) entMap.set(fact.subject_name, []);
      entMap.get(fact.subject_name)!.push(fact);
    }

    const typeGroupNodes: KnowledgeTreeNode[] = Array.from(entitiesByType.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([typeKey, entMap]) => {
        const entityNodes: KnowledgeTreeNode[] = Array.from(entMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([entityName, entityFacts]) => {
            const extractedFacts = entityFacts.filter((f) => f.origin === 'extracted');
            const inferredFacts = entityFacts.filter((f) => f.origin === 'inferred');

            const predicateGroups = new Map<string, EnrichedFact[]>();
            for (const ef of extractedFacts) {
              if (!predicateGroups.has(ef.predicate)) predicateGroups.set(ef.predicate, []);
              predicateGroups.get(ef.predicate)!.push(ef);
            }

            const sections: KnowledgeTreeNode[] = [];

            if (predicateGroups.size > 0) {
              sections.push({
                id: `doc-${doc.id}-ent-${entityName}-rels`,
                kind: 'section',
                label: 'RELATIONSHIPS & FACTS',
                sublabel: `${extractedFacts.length} extracted assertions`,
                color: '#FFC93C',
                count: extractedFacts.length,
                children: Array.from(predicateGroups.entries()).map(([pred, pFacts]) => ({
                  id: `doc-${doc.id}-ent-${entityName}-pred-${pred}`,
                  kind: 'section',
                  label: pred,
                  color: '#60A5FA',
                  count: pFacts.length,
                  children: pFacts.map((f) => ({
                    id: `tree-fact-${f.id}`,
                    kind: 'fact',
                    label: `(${f.subject_name}, ${f.predicate}, ${f.object_name})`,
                    sublabel: f.source_sentence || undefined,
                    color: '#FFC93C',
                    factId: f.id,
                    origin: 'extracted',
                    entityId: f.subject_name.toLowerCase(),
                    children: [],
                  })),
                })),
              });
            }

            if (inferredFacts.length > 0) {
              sections.push({
                id: `doc-${doc.id}-ent-${entityName}-inferred`,
                kind: 'section',
                label: 'INFERRED KNOWLEDGE',
                sublabel: `${inferredFacts.length} rule-derived deductions`,
                color: '#2ECC71',
                count: inferredFacts.length,
                children: inferredFacts.map((f) => ({
                  id: `tree-inf-${f.id}`,
                  kind: 'inferred_fact',
                  label: `(${f.subject_name}, ${f.predicate}, ${f.object_name})`,
                  sublabel: f.rule_name
                    ? `Rule: ${f.rule_name}${f.rule_description ? ` — ${f.rule_description}` : ''}`
                    : undefined,
                  color: '#2ECC71',
                  factId: f.id,
                  origin: 'inferred',
                  ruleName: f.rule_name,
                  entityId: f.subject_name.toLowerCase(),
                  children: [],
                })),
              });
            }

            const entityMeta = nodeById.get(entityName.toLowerCase());
            return {
              id: `doc-${doc.id}-ent-${entityName}`,
              kind: 'entity',
              label: entityName,
              sublabel: `${entityFacts.length} facts · ${Object.keys(entityMeta?.frame || {}).length} frame slots`,
              color: getEntityColor(typeKey),
              count: entityFacts.length,
              entityId: entityName.toLowerCase(),
              children: sections,
            };
          });

        return {
          id: `doc-${doc.id}-type-${typeKey}`,
          kind: 'type_group',
          label: `ENTITIES · ${typeKey.toUpperCase()}`,
          color: getEntityColor(typeKey),
          count: entityNodes.length,
          children: entityNodes,
        };
      });

    return {
      id: `tree-doc-${doc.id}`,
      kind: 'document',
      label: doc.filename,
      sublabel: `${doc.extracted_fact_count} extracted · ${doc.inferred_fact_count} inferred`,
      color: '#F5F5F5',
      count: docFacts.length,
      children: typeGroupNodes,
    };
  });

  return {
    id: 'knowledge-vault-root',
    kind: 'root',
    label: 'KNOWLEDGEVAULT REPOSITORY',
    sublabel: `${activeDocs.length} documents · ${facts.length} triples`,
    color: '#FFC93C',
    count: facts.length,
    children: docChildren,
  };
}

export function buildRelationshipNeighborhood(
  centerNodeId: string | null,
  nodes: GraphNodePayload[],
  edges: GraphEdgePayload[],
  allFacts: EnrichedFact[],
): RelationshipNeighborhood {
  if (!centerNodeId) {
    return {
      centerNode: null,
      outgoing: [],
      incoming: [],
      inferredChains: [],
      neighborNodes: [],
    };
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const factById = new Map(allFacts.map((f) => [f.id, f]));
  const centerNode = nodeMap.get(centerNodeId) || null;

  const outgoing = edges.filter((e) => e.source === centerNodeId);
  const incoming = edges.filter((e) => e.target === centerNodeId);

  const neighborIds = new Set<string>();
  for (const e of outgoing) neighborIds.add(e.target);
  for (const e of incoming) neighborIds.add(e.source);
  neighborIds.delete(centerNodeId);

  const neighborNodes = Array.from(neighborIds)
    .map((id) => nodeMap.get(id))
    .filter((n): n is GraphNodePayload => Boolean(n));

  const relatedInferredFacts = [...outgoing, ...incoming]
    .filter((e) => e.origin === 'inferred')
    .map((e) => factById.get(e.fact_id))
    .filter((f): f is EnrichedFact => Boolean(f));

  const inferredChains = relatedInferredFacts.map((inf) => ({
    inferredFact: inf,
    premises: (inf.derived_from_fact_ids || [])
      .map((fid) => factById.get(fid))
      .filter((f): f is EnrichedFact => Boolean(f)),
  }));

  return {
    centerNode,
    outgoing,
    incoming,
    inferredChains,
    neighborNodes,
  };
}
