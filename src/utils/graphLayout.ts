import type { EnrichedFact, ProofTraceNode } from '../types';

export interface GraphNode {
  id: string;
  label: string;
  type: string;
  x: number;
  y: number;
  degree: number;
}

export type GraphLayoutMode = 'clustered' | 'radial';

export interface PositionedProofNode {
  id: string;
  node: ProofTraceNode;
  x: number;
  y: number;
  parentX: number | null;
  parentY: number | null;
}

export function clampZoom(value: number, min = 0.35, max = 2.6): number {
  return Math.min(max, Math.max(min, Number(value.toFixed(3))));
}

export function computeWheelZoomTransform(params: {
  deltaY: number;
  currentZoom: number;
  panX: number;
  panY: number;
  pointerX: number;
  pointerY: number;
  minZoom?: number;
  maxZoom?: number;
}): { zoom: number; panX: number; panY: number } {
  const minZoom = params.minZoom ?? 0.35;
  const maxZoom = params.maxZoom ?? 2.6;
  const factor = params.deltaY < 0 ? 1.12 : 0.89;
  const nextZoom = clampZoom(params.currentZoom * factor, minZoom, maxZoom);
  if (nextZoom === params.currentZoom) {
    return { zoom: params.currentZoom, panX: params.panX, panY: params.panY };
  }

  // Keep the point beneath the cursor stationary during wheel zoom
  const ratio = nextZoom / params.currentZoom;
  const nextPanX = params.pointerX - (params.pointerX - params.panX) * ratio;
  const nextPanY = params.pointerY - (params.pointerY - params.panY) * ratio;

  return {
    zoom: nextZoom,
    panX: Number(nextPanX.toFixed(2)),
    panY: Number(nextPanY.toFixed(2)),
  };
}

export function computeGraphLayout(
  facts: EnrichedFact[],
  mode: GraphLayoutMode = 'clustered',
  width = 1600,
  height = 1020,
): { nodes: GraphNode[]; edges: EnrichedFact[] } {
  const nodeMap = new Map<string, GraphNode>();

  for (const f of facts) {
    if (!nodeMap.has(f.subject_name)) {
      nodeMap.set(f.subject_name, {
        id: f.subject_name,
        label: f.subject_name,
        type: f.subject_type,
        x: 0,
        y: 0,
        degree: 0,
      });
    }
    nodeMap.get(f.subject_name)!.degree += 1;

    if (!nodeMap.has(f.object_name)) {
      nodeMap.set(f.object_name, {
        id: f.object_name,
        label: f.object_name,
        type: f.object_type || 'other',
        x: 0,
        y: 0,
        degree: 0,
      });
    }
    nodeMap.get(f.object_name)!.degree += 1;
  }

  const nodes = Array.from(nodeMap.values());
  const n = nodes.length;
  if (n === 0) return { nodes: [], edges: [] };

  if (mode === 'radial') {
    const sorted = [...nodes].sort((a, b) => b.degree - a.degree);
    const cx = width / 2;
    const cy = height / 2;
    const hubs = sorted.slice(0, Math.min(4, sorted.length));
    const mid = sorted.slice(hubs.length, Math.min(hubs.length + 18, sorted.length));
    const outer = sorted.slice(hubs.length + mid.length);

    hubs.forEach((nd, idx) => {
      if (hubs.length === 1) {
        nd.x = cx;
        nd.y = cy;
      } else {
        const angle = (2 * Math.PI * idx) / hubs.length - Math.PI / 4;
        nd.x = cx + 115 * Math.cos(angle);
        nd.y = cy + 92 * Math.sin(angle);
      }
    });

    mid.forEach((nd, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(mid.length, 1);
      nd.x = cx + 315 * Math.cos(angle);
      nd.y = cy + 230 * Math.sin(angle);
    });

    outer.forEach((nd, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(outer.length, 1) + 0.12;
      const rx = 590 + (idx % 3) * 58;
      const ry = 375 + (idx % 3) * 40;
      nd.x = Math.max(95, Math.min(width - 95, cx + rx * Math.cos(angle)));
      nd.y = Math.max(58, Math.min(height - 64, cy + ry * Math.sin(angle)));
    });

    return { nodes, edges: facts };
  }

  // Clustered Force layout across connected components
  const adj = new Map<string, Set<string>>();
  for (const nd of nodes) adj.set(nd.id, new Set());
  for (const f of facts) {
    adj.get(f.subject_name)?.add(f.object_name);
    adj.get(f.object_name)?.add(f.subject_name);
  }

  const visited = new Set<string>();
  const components: GraphNode[][] = [];
  for (const nd of nodes) {
    if (visited.has(nd.id)) continue;
    const comp: GraphNode[] = [];
    const queue = [nd.id];
    visited.add(nd.id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(nodeMap.get(curr)!);
      for (const nxt of adj.get(curr) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    components.push(comp);
  }
  components.sort((a, b) => b.length - a.length);

  const cols = components.length > 2 ? 3 : components.length > 1 ? 2 : 1;
  const rows = Math.ceil(components.length / cols);

  components.forEach((comp, cIdx) => {
    const col = cIdx % cols;
    const row = Math.floor(cIdx / cols);
    const sectorCx = ((col + 0.5) * width) / cols;
    const sectorCy = ((row + 0.5) * height) / rows;
    const sectorR = Math.min(width / cols, height / rows) * 0.4;

    const sortedComp = [...comp].sort((a, b) => b.degree - a.degree);
    sortedComp[0].x = sectorCx;
    sortedComp[0].y = sectorCy;
    const rest = sortedComp.slice(1);
    rest.forEach((nd, i) => {
      const angle = (2 * Math.PI * i) / Math.max(rest.length, 1) - Math.PI / 6;
      const ringScale = rest.length > 14 ? 0.55 + (i % 3) * 0.28 : 0.85;
      nd.x = sectorCx + sectorR * ringScale * Math.cos(angle);
      nd.y = sectorCy + sectorR * ringScale * Math.sin(angle);
    });
  });

  const indexById = new Map(nodes.map((nd, i) => [nd.id, i]));
  const idealDist = n > 35 ? 165 : 130;

  for (let iter = 0; iter < 42; iter++) {
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const vx = nodes[i].x - nodes[j].x;
        const vy = nodes[i].y - nodes[j].y;
        const dist = Math.hypot(vx, vy) || 1;
        if (dist > 260) continue;
        const force = ((idealDist * idealDist) / (dist * dist)) * 22;
        const fx = (vx / dist) * force;
        const fy = (vy / dist) * force;
        dx[i] += fx;
        dy[i] += fy;
        dx[j] -= fx;
        dy[j] -= fy;
      }
    }

    for (const f of facts) {
      const i = indexById.get(f.subject_name);
      const j = indexById.get(f.object_name);
      if (i === undefined || j === undefined || i === j) continue;
      const vx = nodes[i].x - nodes[j].x;
      const vy = nodes[i].y - nodes[j].y;
      const dist = Math.hypot(vx, vy) || 1;
      const force = (dist - idealDist) * 0.1;
      const fx = (vx / dist) * force;
      const fy = (vy / dist) * force;
      dx[i] -= fx;
      dy[i] -= fy;
      dx[j] += fx;
      dy[j] += fy;
    }

    const damping = 0.26 * (1 - iter / 52);
    for (let i = 0; i < n; i++) {
      nodes[i].x = Math.max(95, Math.min(width - 95, nodes[i].x + dx[i] * damping));
      nodes[i].y = Math.max(58, Math.min(height - 64, nodes[i].y + dy[i] * damping));
    }
  }

  const minDx = n > 35 ? 140 : 112;
  const minDy = n > 35 ? 62 : 50;
  for (let pass = 0; pass < 24; pass++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const vx = nodes[i].x - nodes[j].x;
        const vy = nodes[i].y - nodes[j].y;
        if (Math.abs(vx) < minDx && Math.abs(vy) < minDy) {
          const pushX = (minDx - Math.abs(vx)) * 0.36 * (vx >= 0 ? 1 : -1);
          const pushY = (minDy - Math.abs(vy)) * 0.45 * (vy >= 0 ? 1 : -1);
          nodes[i].x = Math.max(95, Math.min(width - 95, nodes[i].x + pushX));
          nodes[j].x = Math.max(95, Math.min(width - 95, nodes[j].x - pushX));
          nodes[i].y = Math.max(58, Math.min(height - 64, nodes[i].y + pushY));
          nodes[j].y = Math.max(58, Math.min(height - 64, nodes[j].y - pushY));
        }
      }
    }
  }

  return { nodes, edges: facts };
}

export function computeVisualProofTreeLayout(
  root: ProofTraceNode | null,
  collapsedKeys: Set<string>,
): { nodes: PositionedProofNode[]; width: number; height: number } {
  if (!root) return { nodes: [], width: 760, height: 320 };

  const nodeW = 240;
  const hGap = 36;
  const vStep = 148;

  function getSubtreeUnits(node: ProofTraceNode, key: string): number {
    if (collapsedKeys.has(key) || node.children.length === 0) return 1;
    return node.children.reduce(
      (sum, child, idx) => sum + getSubtreeUnits(child, `${key}.${idx}`),
      0,
    );
  }

  const totalUnits = getSubtreeUnits(root, '0');
  const width = Math.max(760, totalUnits * (nodeW + hGap) + 80);
  const positioned: PositionedProofNode[] = [];
  let maxDepth = 0;

  function assign(
    node: ProofTraceNode,
    key: string,
    depth: number,
    leftX: number,
    rightX: number,
    parentX: number | null,
    parentY: number | null,
  ) {
    maxDepth = Math.max(maxDepth, depth);
    const cx = (leftX + rightX) / 2;
    const cy = 66 + depth * vStep;

    positioned.push({
      id: key,
      node,
      x: cx,
      y: cy,
      parentX,
      parentY,
    });

    if (collapsedKeys.has(key) || node.children.length === 0) return;

    const childUnits = node.children.map((c, idx) => getSubtreeUnits(c, `${key}.${idx}`));
    const sumUnits = childUnits.reduce((a, b) => a + b, 0) || 1;
    let cursor = leftX;
    const span = rightX - leftX;

    node.children.forEach((child, idx) => {
      const share = (childUnits[idx] / sumUnits) * span;
      assign(child, `${key}.${idx}`, depth + 1, cursor, cursor + share, cx, cy);
      cursor += share;
    });
  }

  assign(root, '0', 0, 40, width - 40, null, null);
  const height = Math.max(360, (maxDepth + 1) * vStep + 80);

  return { nodes: positioned, width, height };
}
