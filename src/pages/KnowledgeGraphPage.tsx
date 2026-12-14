import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Box,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  Layers,
  Maximize2,
  Minimize2,
  Move,
  Network,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { kbApi, settingsApi } from '../api/client';
import type { KnowledgeGraphResponse } from '../types';
import { computeGraphLayout, type GraphLayoutMode } from '../utils/graphLayout';
import {
  buildKnowledgeTree,
  buildRelationshipNeighborhood,
  compute3DGraphLayout,
  filterGraphPayload,
  getEntityColor,
  type KnowledgeTreeNode,
} from '../utils/knowledgeGraph3d';
import {
  KnowledgeGraph3DCanvas,
  type KnowledgeGraph3DHandle,
} from '../components/graph3d/KnowledgeGraph3DCanvas';
import { TopBar } from '../components/TopBar';
import { FactBadge } from '../components/FactBadge';
import { ZoomPanViewport } from '../components/ZoomPanViewport';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

type GraphDisplayMode = '3d' | '2d' | 'tree' | 'explorer';

const ENTITY_LEGEND = [
  { type: 'person', label: 'Person', color: '#7C83E8' },
  { type: 'location', label: 'Location', color: '#2ECC71' },
  { type: 'organization', label: 'Organization', color: '#60A5FA' },
  { type: 'concept', label: 'Concept', color: '#C084FC' },
  { type: 'other', label: 'Date / Literal', color: '#FB923C' },
];

export default function KnowledgeGraphPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const focusParam = searchParams.get('focus');
  const docParam = searchParams.get('doc');
  const modeParam = searchParams.get('mode') as GraphDisplayMode | null;

  const canvasRef = useRef<KnowledgeGraph3DHandle | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);

  const [graphData, setGraphData] = useState<KnowledgeGraphResponse | null>(null);
  const [mode, setMode] = useState<GraphDisplayMode>(
    modeParam === '2d' || modeParam === 'tree' || modeParam === 'explorer' || modeParam === '3d'
      ? modeParam
      : '3d',
  );
  const [layout2dMode, setLayout2dMode] = useState<GraphLayoutMode>('clustered');
  const [selectedDocId, setSelectedDocId] = useState<string>(docParam || 'all');
  const [predicateFilter, setPredicateFilter] = useState<string>('all');
  const [showExtracted, setShowExtracted] = useState(true);
  const [showInferred, setShowInferred] = useState(true);
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(() => new Set());
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    focusParam ? focusParam.toLowerCase() : null,
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [dragNodesEnabled, setDragNodesEnabled] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Tree collapse state
  const [collapsedTreeIds, setCollapsedTreeIds] = useState<Set<string>>(() => new Set());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput), 160);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Apply persisted graph preferences on initial mount unless overridden by query params
  useEffect(() => {
    if (modeParam) return;
    settingsApi
      .get()
      .then((s) => {
        if (s.default_graph_mode) setMode(s.default_graph_mode);
        setShowInferred(s.show_inferred_by_default);
      })
      .catch(() => {});
  }, [modeParam]);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const docNum = selectedDocId === 'all' ? null : Number(selectedDocId);
      const data = await kbApi.getGraph({
        document_id: docNum,
        include_extracted: true,
        include_inferred: true,
        max_facts: 260,
      });
      setGraphData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Knowledge Graph.');
    } finally {
      setLoading(false);
    }
  }, [selectedDocId]);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const filtered = useMemo(() => {
    if (!graphData) return { nodes: [], edges: [], facts: [] };
    return filterGraphPayload(graphData, {
      search: debouncedSearch,
      documentId: selectedDocId === 'all' ? null : Number(selectedDocId),
      hiddenTypes,
      predicate: predicateFilter,
      showExtracted,
      showInferred,
    });
  }, [graphData, debouncedSearch, selectedDocId, hiddenTypes, predicateFilter, showExtracted, showInferred]);

  const layout3D = useMemo(
    () => compute3DGraphLayout(filtered.nodes, filtered.edges),
    [filtered.nodes, filtered.edges],
  );

  const layout2D = useMemo(
    () => computeGraphLayout(filtered.facts.slice(0, 150), layout2dMode, 1600, 1020),
    [filtered.facts, layout2dMode],
  );

  // Sync focus parameter once data loads
  useEffect(() => {
    if (!focusParam || layout3D.nodes.length === 0) return;
    const target = focusParam.toLowerCase();
    const matched = layout3D.nodes.find(
      (n) => n.id === target || n.label.toLowerCase().includes(target),
    );
    if (matched) {
      setSelectedNodeId(matched.id);
      setTimeout(() => canvasRef.current?.focusNode(matched.id), 120);
    }
  }, [focusParam, layout3D.nodes]);

  const knowledgeTree = useMemo(() => {
    if (!graphData) return null;
    return buildKnowledgeTree(graphData.documents, filtered.nodes, filtered.facts);
  }, [graphData, filtered.nodes, filtered.facts]);

  const neighborhood = useMemo(() => {
    const fallbackId = selectedNodeId || filtered.nodes[0]?.id || null;
    return buildRelationshipNeighborhood(
      fallbackId,
      filtered.nodes,
      filtered.edges,
      graphData?.facts || filtered.facts,
    );
  }, [selectedNodeId, filtered.nodes, filtered.edges, graphData?.facts, filtered.facts]);

  const selectedEdgeDetails = useMemo(() => {
    if (!selectedEdgeId) return null;
    const edge = filtered.edges.find((e) => e.id === selectedEdgeId) || null;
    if (!edge) return null;
    const fact = (graphData?.facts || []).find((f) => f.id === edge.fact_id) || null;
    const premises = fact
      ? (fact.derived_from_fact_ids || [])
          .map((fid) => (graphData?.facts || []).find((f) => f.id === fid))
          .filter(Boolean)
      : [];
    return { edge, fact, premises };
  }, [selectedEdgeId, filtered.edges, graphData?.facts]);

  const highlightedSets = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (selectedEdgeDetails?.edge) {
      nodeIds.add(selectedEdgeDetails.edge.source);
      nodeIds.add(selectedEdgeDetails.edge.target);
      edgeIds.add(selectedEdgeDetails.edge.id);
    }
    if (debouncedSearch.trim()) {
      for (const n of filtered.nodes) {
        if (n.label.toLowerCase().includes(debouncedSearch.trim().toLowerCase())) {
          nodeIds.add(n.id);
        }
      }
    }
    return { nodeIds, edgeIds };
  }, [selectedEdgeDetails, debouncedSearch, filtered.nodes]);

  function toggleType(typeKey: string) {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(typeKey)) next.delete(typeKey);
      else next.add(typeKey);
      return next;
    });
  }

  function toggleFullscreen() {
    if (!stageContainerRef.current) return;
    if (!document.fullscreenElement) {
      stageContainerRef.current.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function collectAllTreeBranchIds(node: KnowledgeTreeNode, out: string[] = []): string[] {
    if (node.children.length > 0 && node.kind !== 'root') {
      out.push(node.id);
    }
    for (const child of node.children) collectAllTreeBranchIds(child, out);
    return out;
  }

  function renderTreeBranch(node: KnowledgeTreeNode, depth = 0) {
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedTreeIds.has(node.id);
    const isSelected = node.entityId && node.entityId === selectedNodeId;

    return (
      <div key={node.id} className={depth > 0 ? 'ml-4 border-l border-[#303A70] pl-3' : ''}>
        <div
          className={`my-1 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
            isSelected
              ? 'border-[#7C83E8] bg-[#222229]'
              : 'border-[#25252D] bg-[#141418] hover:border-[#353540]'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasChildren ? (
              <button
                type="button"
                aria-label={isCollapsed ? `Expand ${node.label}` : `Collapse ${node.label}`}
                onClick={() =>
                  setCollapsedTreeIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  })
                }
                className="rounded p-0.5 text-[#AEB4D4] hover:bg-[#22222A] hover:text-[#F0F2FF]"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: node.color }}
              />
            )}

            <button
              type="button"
              onClick={() => {
                if (node.entityId) {
                  setSelectedEdgeId(null);
                  setSelectedNodeId(node.entityId);
                } else if (node.factId) {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(`fact-${node.factId}`);
                }
              }}
              className="min-w-0 text-left font-medium text-[#F0F2FF] hover:text-[#7C83E8]"
            >
              <span className={node.kind === 'fact' || node.kind === 'inferred_fact' ? 'font-mono' : ''}>
                {node.label}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {node.origin && <FactBadge origin={node.origin} compact />}
            {typeof node.count === 'number' && (
              <span className="font-mono text-[11px] text-[#AEB4D4] tabular-nums">
                {node.count}
              </span>
            )}
          </div>

          {node.sublabel && (
            <div className="w-full pl-6 text-[11px] text-[#AEB4D4]">{node.sublabel}</div>
          )}
        </div>

        {hasChildren && !isCollapsed && (
          <div className="mt-0.5">
            {node.children.map((child) => renderTreeBranch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <TopBar
        title="Knowledge Graph & Explorer"
        subtitle="Explore extracted entities, relationships, and inferred rule chains across 3D spatial, 2D interactive, hierarchical tree, and neighborhood views"
        primaryCtaLabel="Ask InfoAI"
        primaryCtaTo="/qa"
      />

      <main className="mx-auto max-w-[1380px] space-y-5 p-6">
        {/* Top Mode & Filter Control Bar */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
          <div
            role="tablist"
            aria-label="Knowledge graph display modes"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#303A70] bg-[#141934] p-1"
          >
            {(
              [
                { id: '3d', label: '3D Knowledge Graph', icon: Box },
                { id: '2d', label: '2D Knowledge Graph', icon: Layers },
                { id: 'tree', label: 'Hierarchical Tree View', icon: GitBranch },
                { id: 'explorer', label: 'Relationship Explorer', icon: Network },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === item.id}
                  onClick={() => {
                    setMode(item.id);
                    const next = new URLSearchParams(searchParams);
                    next.set('mode', item.id);
                    setSearchParams(next, { replace: true });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    mode === item.id
                      ? 'bg-[#7C83E8] text-[#11152F]'
                      : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#AEB4D4]" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search entity, predicate, rule..."
                aria-label="Search knowledge graph"
                className="w-52 rounded-xl border border-[#303A70] bg-[#141934] py-1.5 pl-8 pr-3 text-xs text-[#F0F2FF] placeholder-[#9AA3CA] focus:border-[#7C83E8] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter graph by document"
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="rounded-xl border border-[#303A70] bg-[#141934] px-3 py-1.5 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              <option value="all">All Documents</option>
              {(graphData?.documents || []).map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.filename}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter graph by predicate"
              value={predicateFilter}
              onChange={(e) => setPredicateFilter(e.target.value)}
              className="rounded-xl border border-[#303A70] bg-[#141934] px-3 py-1.5 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              <option value="all">All Relationships</option>
              {(graphData?.predicates || []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowExtracted((v) => !v)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showExtracted
                  ? 'border-[#7C83E8]/50 bg-[#7C83E8]/12 text-[#7C83E8]'
                  : 'border-[#303A70] bg-[#141934] text-[#7A7A86]'
              }`}
            >
              Extracted Facts
            </button>
            <button
              type="button"
              onClick={() => setShowInferred((v) => !v)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                showInferred
                  ? 'border-[#2ECC71]/50 bg-[#2ECC71]/12 text-[#34D399]'
                  : 'border-[#303A70] bg-[#141934] text-[#7A7A86]'
              }`}
            >
              Inferred Facts
            </button>
          </div>
        </section>

        {loading ? (
          <LoadingSkeleton rows={6} variant="stats" />
        ) : error ? (
          <div className="rounded-2xl border border-red-500/35 bg-[#1B2045] p-6 text-sm text-red-400">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadGraph}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#252B5A] px-3.5 py-2 text-xs font-medium text-[#F0F2FF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : !graphData || filtered.nodes.length === 0 ? (
          <EmptyState
            title="No knowledge graph triples match the active filters"
            description="Reset filters or upload a document to construct a 3D entity and relationship graph."
            actionLabel="Reset Graph Filters"
            onAction={() => {
              setSelectedDocId('all');
              setPredicateFilter('all');
              setShowExtracted(true);
              setShowInferred(true);
              setHiddenTypes(new Set());
              setSearchInput('');
            }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Primary Visualization Area */}
            <div className="space-y-3 xl:col-span-8">
              {mode === '3d' ? (
                <div
                  ref={stageContainerRef}
                  className="relative flex h-[590px] flex-col overflow-hidden rounded-2xl border border-[#303A70] bg-[#11152F]"
                >
                  {/* Solid Top Toolbar (Zero backdrop-blur over WebGL canvas) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303A70] bg-[#141418] px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#AEB4D4] tabular-nums">
                      <span>{layout3D.nodes.length} entities</span>
                      <span aria-hidden="true">·</span>
                      <span>{layout3D.edges.length} relationships</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#7C83E8]">Drag to orbit · Scroll to zoom · Click node</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDragNodesEnabled((v) => !v)}
                        title="Toggle direct node dragging (or hold Shift + drag)"
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          dragNodesEnabled
                            ? 'border-[#7C83E8] bg-[#7C83E8]/15 text-[#7C83E8]'
                            : 'border-[#303A70] bg-[#1C1C22] text-[#CDD2F0] hover:bg-[#25252D]'
                        }`}
                      >
                        <Move className="h-3 w-3" />
                        Drag Nodes
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowLabels((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#303A70] bg-[#1C1C22] px-2.5 py-1 text-[11px] font-medium text-[#CDD2F0] hover:bg-[#25252D]"
                      >
                        {showLabels ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                        Labels
                      </button>
                      <button
                        type="button"
                        onClick={() => setAutoRotate((v) => !v)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          autoRotate
                            ? 'border-[#2ECC71] bg-[#2ECC71]/15 text-[#34D399]'
                            : 'border-[#303A70] bg-[#1C1C22] text-[#CDD2F0] hover:bg-[#25252D]'
                        }`}
                      >
                        Orbit
                      </button>
                      <button
                        type="button"
                        aria-label="Zoom in 3D graph"
                        onClick={() => canvasRef.current?.zoomIn()}
                        className="rounded-lg border border-[#303A70] bg-[#1C1C22] p-1.5 text-[#F0F2FF] hover:bg-[#25252D]"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Zoom out 3D graph"
                        onClick={() => canvasRef.current?.zoomOut()}
                        className="rounded-lg border border-[#303A70] bg-[#1C1C22] p-1.5 text-[#F0F2FF] hover:bg-[#25252D]"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Reset 3D camera"
                        onClick={() => {
                          setSelectedNodeId(null);
                          setSelectedEdgeId(null);
                          canvasRef.current?.resetCamera();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#303A70] bg-[#1C1C22] px-2.5 py-1 text-[11px] font-medium text-[#F0F2FF] hover:bg-[#25252D]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset View
                      </button>
                      <button
                        type="button"
                        aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen 3D graph'}
                        onClick={toggleFullscreen}
                        className="rounded-lg border border-[#303A70] bg-[#1C1C22] p-1.5 text-[#F0F2FF] hover:bg-[#25252D]"
                      >
                        {isFullscreen ? (
                          <Minimize2 className="h-3.5 w-3.5" />
                        ) : (
                          <Maximize2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* WebGL Canvas Viewport */}
                  <div className="relative flex-1 min-h-0">
                    <KnowledgeGraph3DCanvas
                      ref={canvasRef}
                      nodes={layout3D.nodes}
                      edges={layout3D.edges}
                      selectedNodeId={selectedNodeId}
                      selectedEdgeId={selectedEdgeId}
                      highlightedNodeIds={highlightedSets.nodeIds}
                      highlightedEdgeIds={highlightedSets.edgeIds}
                      dragNodesEnabled={dragNodesEnabled}
                      showLabels={showLabels}
                      autoRotate={autoRotate}
                      onSelectNode={setSelectedNodeId}
                      onSelectEdge={setSelectedEdgeId}
                    />
                  </div>
                </div>
              ) : mode === '2d' ? (
                <div data-testid="graph-2d-view">
                  <ZoomPanViewport
                    title="2D knowledge graph"
                    testId="graph-2d-viewport"
                    heightClassName="h-[536px]"
                    minZoom={0.35}
                    maxZoom={2.6}
                    initialZoom={0.48}
                    toolbarLeft={
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#AEB4D4]">
                        <span className="tabular-nums">
                          {layout2D.nodes.length} entities · {layout2D.edges.length} relationships
                        </span>
                        <div className="inline-flex items-center gap-1 rounded-lg border border-[#303A70] bg-[#141934] p-0.5">
                          <button
                            type="button"
                            onClick={() => setLayout2dMode('clustered')}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                              layout2dMode === 'clustered'
                                ? 'bg-[#7C83E8] text-[#11152F]'
                                : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                            }`}
                          >
                            <Layers className="h-3 w-3" />
                            Clustered
                          </button>
                          <button
                            type="button"
                            onClick={() => setLayout2dMode('radial')}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                              layout2dMode === 'radial'
                                ? 'bg-[#7C83E8] text-[#11152F]'
                                : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            Radial Hub
                          </button>
                        </div>
                      </div>
                    }
                  >
                    {({ zoom, panX, panY }) => (
                      <div
                        style={{
                          transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                          transformOrigin: '0 0',
                          width: 1600,
                          height: 1020,
                        }}
                      >
                        <svg
                          width={1600}
                          height={1020}
                          viewBox="0 0 1600 1020"
                          className="block select-none"
                          data-testid="graph-2d-svg"
                        >
                          <defs>
                            <marker
                              id="kg2d-arrow-extracted"
                              markerWidth="8"
                              markerHeight="6"
                              refX="18"
                              refY="3"
                              orient="auto"
                            >
                              <polygon points="0 0, 8 3, 0 6" fill="#7C83E8" />
                            </marker>
                            <marker
                              id="kg2d-arrow-inferred"
                              markerWidth="8"
                              markerHeight="6"
                              refX="18"
                              refY="3"
                              orient="auto"
                            >
                              <polygon points="0 0, 8 3, 0 6" fill="#2ECC71" />
                            </marker>
                          </defs>

                          {/* Directed 2D Edges */}
                          {layout2D.edges.map((edge) => {
                            const src = layout2D.nodes.find((n) => n.id === edge.subject_name);
                            const dst = layout2D.nodes.find((n) => n.id === edge.object_name);
                            if (!src || !dst) return null;
                            const mx = (src.x + dst.x) / 2;
                            const my = (src.y + dst.y) / 2;
                            const stroke = edge.origin === 'inferred' ? '#2ECC71' : '#7C83E8';
                            const matchingEdge = filtered.edges.find((fe) => fe.fact_id === edge.id);
                            const isEdgeSelected =
                              Boolean(selectedEdgeId) && matchingEdge?.id === selectedEdgeId;
                            const isRelated =
                              (!selectedNodeId && !selectedEdgeId) ||
                              isEdgeSelected ||
                              (selectedNodeId !== null &&
                                (edge.subject_name.toLowerCase() === selectedNodeId ||
                                  edge.object_name.toLowerCase() === selectedNodeId));
                            const showLabel =
                              isEdgeSelected ||
                              (selectedNodeId && isRelated) ||
                              layout2D.edges.length <= 24 ||
                              zoom >= 1.1;

                            return (
                              <g
                                key={edge.id}
                                opacity={isRelated ? 0.9 : 0.14}
                                style={{ cursor: 'pointer' }}
                                onClick={() => {
                                  if (matchingEdge) {
                                    setSelectedNodeId(null);
                                    setSelectedEdgeId(matchingEdge.id);
                                  }
                                }}
                              >
                                <line
                                  x1={src.x}
                                  y1={src.y}
                                  x2={dst.x}
                                  y2={dst.y}
                                  stroke="transparent"
                                  strokeWidth={12}
                                />
                                <line
                                  x1={src.x}
                                  y1={src.y}
                                  x2={dst.x}
                                  y2={dst.y}
                                  stroke={stroke}
                                  strokeWidth={
                                    isEdgeSelected ? 3 : edge.origin === 'inferred' ? 1.9 : 1.4
                                  }
                                  strokeDasharray={edge.origin === 'inferred' ? '5 3' : undefined}
                                  markerEnd={
                                    edge.origin === 'inferred'
                                      ? 'url(#kg2d-arrow-inferred)'
                                      : 'url(#kg2d-arrow-extracted)'
                                  }
                                />
                                {showLabel && (
                                  <text
                                    x={mx}
                                    y={my - 6}
                                    textAnchor="middle"
                                    fill="#CDD2F0"
                                    fontSize="11"
                                    fontFamily="JetBrains Mono, monospace"
                                  >
                                    {edge.predicate}
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* 2D Entity Nodes */}
                          {layout2D.nodes.map((node) => {
                            const normId = node.id.toLowerCase();
                            const isSelected = selectedNodeId === normId;
                            const fill = getEntityColor(node.type);
                            const radius = isSelected ? 15 : Math.min(14, 9 + node.degree * 0.45);
                            const displayLabel =
                              node.label.length > 22
                                ? `${node.label.slice(0, 20)}...`
                                : node.label;
                            const labelWidth = Math.max(58, displayLabel.length * 6.8 + 14);
                            return (
                              <g
                                key={node.id}
                                transform={`translate(${node.x}, ${node.y})`}
                                onClick={() => {
                                  setSelectedEdgeId(null);
                                  setSelectedNodeId((prev) => (prev === normId ? null : normId));
                                }}
                                style={{ cursor: 'pointer' }}
                              >
                                <circle
                                  r={radius}
                                  fill="#1B2045"
                                  stroke={fill}
                                  strokeWidth={isSelected ? 3.2 : 2.2}
                                />
                                <rect
                                  x={-labelWidth / 2}
                                  y={radius + 4}
                                  width={labelWidth}
                                  height={19}
                                  rx={5}
                                  fill="#101014"
                                  fillOpacity="0.9"
                                  stroke={isSelected ? '#7C83E8' : '#26262F'}
                                  strokeWidth="0.9"
                                />
                                <text
                                  y={radius + 17}
                                  textAnchor="middle"
                                  fill="#F0F2FF"
                                  fontSize="11.5"
                                  fontWeight={isSelected ? '700' : '500'}
                                >
                                  {displayLabel}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    )}
                  </ZoomPanViewport>
                </div>
              ) : mode === 'tree' && knowledgeTree ? (
                <div
                  data-testid="hierarchical-tree-view"
                  className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#303A70] pb-3.5">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[#F0F2FF]">
                        Hierarchical Knowledge Tree
                      </h2>
                      <p className="mt-0.5 text-xs text-[#AEB4D4]">
                        Document -&gt; Entities -&gt; Relationships -&gt; Extracted Facts &amp; Inferred Knowledge
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCollapsedTreeIds(new Set())}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#303038] bg-[#252B5A] px-2.5 py-1.5 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78]"
                      >
                        <ChevronsUpDown className="h-3.5 w-3.5" />
                        Expand All
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedTreeIds(new Set(collectAllTreeBranchIds(knowledgeTree)))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#303038] bg-[#252B5A] px-2.5 py-1.5 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78]"
                      >
                        <ChevronsDownUp className="h-3.5 w-3.5" />
                        Collapse All
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 max-h-[520px] overflow-y-auto pr-1">
                    {renderTreeBranch(knowledgeTree)}
                  </div>
                </div>
              ) : (
                <div
                  data-testid="relationship-explorer-view"
                  className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#303A70] pb-3.5">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[#F0F2FF]">
                        Relationship Neighborhood Explorer
                      </h2>
                      <p className="mt-0.5 text-xs text-[#AEB4D4]">
                        Inspect direct outgoing/incoming assertions and derived rule chains around an entity
                      </p>
                    </div>
                    <select
                      aria-label="Select focal entity"
                      value={neighborhood.centerNode?.id || ''}
                      onChange={(e) => {
                        setSelectedEdgeId(null);
                        setSelectedNodeId(e.target.value);
                      }}
                      className="rounded-xl border border-[#303A70] bg-[#141934] px-3 py-1.5 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                    >
                      {filtered.nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label} ({n.fact_count} facts)
                        </option>
                      ))}
                    </select>
                  </div>

                  {neighborhood.centerNode && (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-[#303A70] bg-[#141934] p-4">
                        <div className="text-xs font-semibold text-[#7C83E8]">
                          Outgoing Relationships ({neighborhood.outgoing.length})
                        </div>
                        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                          {neighborhood.outgoing.length === 0 ? (
                            <p className="text-xs text-[#AEB4D4]">No outgoing relationships.</p>
                          ) : (
                            neighborhood.outgoing.map((edge) => (
                              <button
                                key={edge.id}
                                type="button"
                                onClick={() => setSelectedEdgeId(edge.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#24242B] bg-[#17171C] px-3 py-2 text-left text-xs hover:border-[#7C83E8]/50"
                              >
                                <span className="font-mono text-[#F0F2FF] truncate">
                                  <span className="text-[#7C83E8]">{edge.predicate}</span> -&gt; {edge.target}
                                </span>
                                <FactBadge origin={edge.origin} compact />
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#303A70] bg-[#141934] p-4">
                        <div className="text-xs font-semibold text-[#60A5FA]">
                          Incoming Relationships ({neighborhood.incoming.length})
                        </div>
                        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                          {neighborhood.incoming.length === 0 ? (
                            <p className="text-xs text-[#AEB4D4]">No incoming relationships.</p>
                          ) : (
                            neighborhood.incoming.map((edge) => (
                              <button
                                key={edge.id}
                                type="button"
                                onClick={() => setSelectedEdgeId(edge.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#24242B] bg-[#17171C] px-3 py-2 text-left text-xs hover:border-[#60A5FA]/50"
                              >
                                <span className="font-mono text-[#F0F2FF] truncate">
                                  {edge.source} -&gt; <span className="text-[#60A5FA]">{edge.predicate}</span>
                                </span>
                                <FactBadge origin={edge.origin} compact />
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {neighborhood.neighborNodes.length > 0 && (
                    <div>
                      <div className="mb-2 text-xs font-medium text-[#AEB4D4]">
                        Connected Neighbor Entities (Click to Pivot)
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {neighborhood.neighborNodes.map((nb) => (
                          <button
                            key={nb.id}
                            type="button"
                            onClick={() => {
                              setSelectedNodeId(nb.id);
                              setSelectedEdgeId(null);
                            }}
                            className="inline-flex items-center gap-2 rounded-lg border border-[#303A70] bg-[#141934] px-3 py-1.5 text-xs text-[#F0F2FF] hover:border-[#7C83E8]"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: getEntityColor(nb.entity_type) }}
                            />
                            {nb.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Entity Category Legend & Type Filter Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#303A70] bg-[#1B2045] px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#AEB4D4]">Categories:</span>
                  {ENTITY_LEGEND.map((item) => {
                    const active = !hiddenTypes.has(item.type);
                    return (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => toggleType(item.type)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[#34343E] bg-[#252B5A] text-[#F0F2FF]'
                            : 'border-[#25252C] bg-[#121215] text-[#6B6B76] line-through'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#AEB4D4]">
                  <span className="text-[#7C83E8]">Gold = Extracted</span>
                  <span className="text-[#34D399]">Green = Inferred</span>
                </div>
              </div>
            </div>

            {/* Right Inspection Panel */}
            <aside className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 xl:col-span-4 space-y-5">
              {selectedEdgeDetails ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#AEB4D4]">Selected Relationship</div>
                      <h2 className="mt-1 font-mono text-sm font-semibold text-[#F0F2FF]">
                        ({selectedEdgeDetails.edge.source}, {selectedEdgeDetails.edge.predicate},{' '}
                        {selectedEdgeDetails.edge.target})
                      </h2>
                    </div>
                    <FactBadge origin={selectedEdgeDetails.edge.origin} compact />
                  </div>

                  <div className="rounded-xl bg-[#141934] p-3.5 text-xs space-y-2">
                    <div className="flex items-center justify-between text-[#AEB4D4]">
                      <span>Source Document</span>
                      <span className="font-medium text-[#F0F2FF]">
                        {selectedEdgeDetails.edge.document_filename}
                        {selectedEdgeDetails.edge.page_number
                          ? ` · p.${selectedEdgeDetails.edge.page_number}`
                          : ''}
                      </span>
                    </div>
                    {selectedEdgeDetails.edge.source_sentence && (
                      <p className="border-t border-[#222229] pt-2 italic text-[#CDD2F0]">
                        &ldquo;{selectedEdgeDetails.edge.source_sentence}&rdquo;
                      </p>
                    )}
                    {selectedEdgeDetails.edge.rule_name && (
                      <div className="border-t border-[#222229] pt-2">
                        <div className="font-mono text-[#34D399]">
                          Rule: {selectedEdgeDetails.edge.rule_name}
                        </div>
                        {selectedEdgeDetails.edge.rule_description && (
                          <p className="mt-1 text-[#AEB4D4]">
                            {selectedEdgeDetails.edge.rule_description}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {selectedEdgeDetails.premises.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-[#AEB4D4]">
                        Supporting Premises Used by Rule
                      </div>
                      {selectedEdgeDetails.premises.map(
                        (p) =>
                          p && (
                            <div
                              key={p.id}
                              className="rounded-lg border border-[#303A70] bg-[#141934] p-2.5 text-xs"
                            >
                              <div className="font-mono text-[#F0F2FF]">
                                ({p.subject_name}, {p.predicate}, {p.object_name})
                              </div>
                              {p.source_sentence && (
                                <div className="mt-1 text-[#AEB4D4]">&ldquo;{p.source_sentence}&rdquo;</div>
                              )}
                            </div>
                          ),
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedNodeId(selectedEdgeDetails.edge.source);
                        setSelectedEdgeId(null);
                        canvasRef.current?.focusNode(selectedEdgeDetails.edge.source);
                      }}
                      className="rounded-lg border border-[#303038] bg-[#252B5A] px-3 py-1.5 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78]"
                    >
                      Focus {selectedEdgeDetails.edge.source}
                    </button>
                    <Link
                      to={`/viewer/${selectedEdgeDetails.edge.document_id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#303038] bg-[#252B5A] px-3 py-1.5 text-xs font-medium text-[#7C83E8] hover:bg-[#343C78]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      View Document
                    </Link>
                  </div>
                </>
              ) : neighborhood.centerNode ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#AEB4D4]">Entity Inspection</div>
                      <h2 className="mt-0.5 font-display text-base font-bold text-[#F0F2FF]">
                        {neighborhood.centerNode.label}
                      </h2>
                      <div className="mt-1 flex items-center gap-2 text-xs text-[#AEB4D4] tabular-nums">
                        <span
                          className="font-mono uppercase"
                          style={{ color: getEntityColor(neighborhood.centerNode.entity_type) }}
                        >
                          {neighborhood.centerNode.entity_type}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{neighborhood.centerNode.document_filename}</span>
                      </div>
                    </div>
                    {mode === '3d' && (
                      <button
                        type="button"
                        onClick={() => canvasRef.current?.focusNode(neighborhood.centerNode!.id)}
                        className="rounded-lg border border-[#303038] bg-[#252B5A] px-2.5 py-1 text-xs font-medium text-[#7C83E8] hover:bg-[#343C78]"
                      >
                        Center
                      </button>
                    )}
                  </div>

                  {/* Entity Frame Attributes */}
                  <div className="rounded-xl border border-[#303A70] bg-[#141934] p-3.5 text-xs">
                    <div className="mb-2 font-medium text-[#AEB4D4]">Entity Frame Slots</div>
                    {Object.keys(neighborhood.centerNode.frame).length === 0 ? (
                      <p className="text-[#7A7A86]">Target entity node (no outgoing frame slots).</p>
                    ) : (
                      <dl className="space-y-1.5">
                        {Object.entries(neighborhood.centerNode.frame).map(([slot, vals]) => (
                          <div
                            key={slot}
                            className="flex items-start justify-between gap-3 border-b border-[#1E1E24] pb-1.5 last:border-b-0 last:pb-0"
                          >
                            <dt className="font-mono text-[#7C83E8] shrink-0">{slot}</dt>
                            <dd className="text-right text-[#F0F2FF]">{vals.join(', ')}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>

                  {/* Connected Facts & Source Citations */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[#AEB4D4] tabular-nums">
                      Connected Relationships ({neighborhood.outgoing.length + neighborhood.incoming.length})
                    </div>
                    <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                      {[...neighborhood.outgoing, ...neighborhood.incoming].map((edge) => (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => setSelectedEdgeId(edge.id)}
                          className="w-full rounded-lg border border-[#303A70] bg-[#141934] p-2.5 text-left text-xs transition-colors hover:border-[#3A3A46]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#F0F2FF] break-all">
                              ({edge.source}, {edge.predicate}, {edge.target})
                            </span>
                            <FactBadge origin={edge.origin} compact />
                          </div>
                          {edge.source_sentence && (
                            <p className="mt-1 text-[11px] text-[#AEB4D4] line-clamp-2">
                              &ldquo;{edge.source_sentence}&rdquo;
                            </p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Inferred Knowledge Rule Chains */}
                  {neighborhood.inferredChains.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-[#34D399]">
                        Inferred Rule Chains ({neighborhood.inferredChains.length})
                      </div>
                      <div className="space-y-2">
                        {neighborhood.inferredChains.slice(0, 4).map((chain) => (
                          <div
                            key={chain.inferredFact.id}
                            className="rounded-lg border border-[#2ECC71]/30 bg-[#2ECC71]/8 p-2.5 text-xs"
                          >
                            <div className="font-mono font-semibold text-[#34D399]">
                              ({chain.inferredFact.subject_name}, {chain.inferredFact.predicate},{' '}
                              {chain.inferredFact.object_name})
                            </div>
                            {chain.inferredFact.rule_name && (
                              <div className="mt-0.5 text-[11px] text-[#AEB4D4]">
                                Rule: {chain.inferredFact.rule_name}
                              </div>
                            )}
                            {chain.premises.length > 0 && (
                              <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-[#CDD2F0]">
                                {chain.premises.map((p) => (
                                  <li key={p.id}>
                                    &lt;- ({p.subject_name}, {p.predicate}, {p.object_name})
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link
                      to={`/qa?q=${encodeURIComponent(`What information is available about ${neighborhood.centerNode.label}?`)}`}
                      className="rounded-lg bg-[#7C83E8] px-3 py-1.5 text-xs font-semibold text-[#11152F] hover:bg-[#9DA5FF]"
                    >
                      Ask About {neighborhood.centerNode.label}
                    </Link>
                    <Link
                      to={`/viewer/${neighborhood.centerNode.document_id}`}
                      className="rounded-lg border border-[#303038] bg-[#252B5A] px-3 py-1.5 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78]"
                    >
                      Open Source Document
                    </Link>
                  </div>
                </>
              ) : (
                <div className="text-xs text-[#AEB4D4]">
                  Click any node or edge in the 3D Knowledge Graph to inspect its Entity Frame, source citation, and inferred rule chains.
                </div>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
