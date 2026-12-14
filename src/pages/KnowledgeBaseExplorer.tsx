import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Download,
  GitBranch,
  Layers,
  Orbit,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { documentsApi, kbApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import type {
  DocumentSummary,
  EnrichedFact,
  EntityWithFrame,
  FactOrigin,
  KBSearchResult,
  ProductionRule,
} from '../types';
import { computeGraphLayout, type GraphLayoutMode } from '../utils/graphLayout';
import { TopBar } from '../components/TopBar';
import { FactBadge } from '../components/FactBadge';
import { RuleCard } from '../components/RuleCard';
import { ZoomPanViewport } from '../components/ZoomPanViewport';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

type ExplorerTab = 'graph' | 'facts' | 'search' | 'rules';

const ENTITY_TYPE_META: { type: string; label: string; color: string }[] = [
  { type: 'person', label: 'Person', color: '#7C83E8' },
  { type: 'location', label: 'Location', color: '#2ECC71' },
  { type: 'organization', label: 'Organization', color: '#60A5FA' },
  { type: 'concept', label: 'Concept', color: '#C084FC' },
  { type: 'other', label: 'Other / Date', color: '#AEB4D4' },
];

export default function KnowledgeBaseExplorer() {
  const [searchParams] = useSearchParams();
  const { addToast } = useAppStore();

  const initialTab = searchParams.get('tab');
  const initialQuery = searchParams.get('q') || '';

  const [tab, setTab] = useState<ExplorerTab>(
    initialTab === 'search' || initialTab === 'facts' || initialTab === 'rules'
      ? initialTab
      : 'graph',
  );
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [facts, setFacts] = useState<EnrichedFact[]>([]);
  const [entities, setEntities] = useState<EntityWithFrame[]>([]);
  const [rules, setRules] = useState<ProductionRule[]>([]);

  const [selectedDocId, setSelectedDocId] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<'all' | FactOrigin>('all');
  const [predicateFilter, setPredicateFilter] = useState<string>('all');
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>('clustered');
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState<string>(initialQuery);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Inverted Index Search state
  const [kbSearchInput, setKbSearchInput] = useState<string>(initialQuery);
  const [kbSearchResult, setKbSearchResult] = useState<KBSearchResult | null>(null);
  const [searchingKb, setSearchingKb] = useState(false);

  // Custom Production Rule Builder state
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [cond1Subj, setCond1Subj] = useState('?x');
  const [cond1Pred, setCond1Pred] = useState('developed');
  const [cond1Obj, setCond1Obj] = useState('?y');
  const [cond2Subj, setCond2Subj] = useState('?x');
  const [cond2Pred, setCond2Pred] = useState('works_at');
  const [cond2Obj, setCond2Obj] = useState('?z');
  const [useSecondCond, setUseSecondCond] = useState(true);
  const [conclSubj, setConclSubj] = useState('?z');
  const [conclPred, setConclPred] = useState('developed');
  const [conclObj, setConclObj] = useState('?y');
  const [ruleSaving, setRuleSaving] = useState(false);
  const [replayingAll, setReplayingAll] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const docParam = selectedDocId === 'all' ? null : Number(selectedDocId);
      const [docList, factList, entList, ruleList] = await Promise.all([
        documentsApi.list(),
        kbApi.listFacts({
          document_id: docParam,
          origin: originFilter === 'all' ? null : originFilter,
          predicate: predicateFilter === 'all' ? null : predicateFilter,
        }),
        kbApi.listEntities(docParam),
        kbApi.listRules(),
      ]);
      setDocuments(docList);
      setFacts(factList);
      setEntities(entList);
      setRules(ruleList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Knowledge Base.');
    } finally {
      setLoading(false);
    }
  }, [selectedDocId, originFilter, predicateFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const runKbSearch = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (!trimmed) {
        setKbSearchResult(null);
        return;
      }
      setSearchingKb(true);
      try {
        const docParam = selectedDocId === 'all' ? null : Number(selectedDocId);
        const res = await kbApi.search(trimmed, docParam);
        setKbSearchResult(res);
      } catch {
        // Error surfaced by API interceptor toast
      } finally {
        setSearchingKb(false);
      }
    },
    [selectedDocId],
  );

  useEffect(() => {
    if (tab === 'search' && initialQuery) {
      runKbSearch(initialQuery);
    }
  }, [tab, initialQuery, runKbSearch]);

  const predicates = useMemo(
    () => Array.from(new Set(facts.map((f) => f.predicate))).sort(),
    [facts],
  );

  const filteredFacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return facts.filter((f) => {
      const sType = f.subject_type === 'date' ? 'other' : f.subject_type;
      const oType = !f.object_type || f.object_type === 'date' ? 'other' : f.object_type;
      if (hiddenTypes.has(sType) && hiddenTypes.has(oType)) return false;
      if (!q) return true;
      return (
        f.subject_name.toLowerCase().includes(q) ||
        f.predicate.toLowerCase().includes(q) ||
        f.object_name.toLowerCase().includes(q) ||
        (f.source_sentence || '').toLowerCase().includes(q)
      );
    });
  }, [facts, searchQuery, hiddenTypes]);

  const graphData = useMemo(
    () => computeGraphLayout(filteredFacts.slice(0, 150), layoutMode, 1600, 1020),
    [filteredFacts, layoutMode],
  );

  const selectedEntityDetails = useMemo(() => {
    if (!selectedNodeId) return null;
    const entity = entities.find(
      (e) => e.name.toLowerCase() === selectedNodeId.toLowerCase(),
    );
    const connected = filteredFacts.filter(
      (f) =>
        f.subject_name.toLowerCase() === selectedNodeId.toLowerCase() ||
        f.object_name.toLowerCase() === selectedNodeId.toLowerCase(),
    );
    return { entity, connected };
  }, [selectedNodeId, entities, filteredFacts]);

  function toggleTypeFilter(t: string) {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }

  function exportFacts(format: 'json' | 'csv') {
    const rows = filteredFacts;
    let content = '';
    let mime = 'application/json';
    const filename = `knowledgevault_facts.${format}`;

    if (format === 'json') {
      content = JSON.stringify(
        rows.map((f) => ({
          id: f.id,
          subject: f.subject_name,
          predicate: f.predicate,
          object: f.object_name,
          origin: f.origin,
          document: f.document_filename,
          page: f.page_number,
          rule: f.rule_name,
          source_sentence: f.source_sentence,
        })),
        null,
        2,
      );
    } else {
      mime = 'text/csv;charset=utf-8;';
      const escapeCsv = (val: string | number | null) =>
        `"${String(val ?? '').replace(/"/g, '""')}"`;
      const header = ['id', 'subject', 'predicate', 'object', 'origin', 'document', 'page', 'rule'].join(',');
      const lines = rows.map((f) =>
        [
          f.id,
          escapeCsv(f.subject_name),
          escapeCsv(f.predicate),
          escapeCsv(f.object_name),
          f.origin,
          escapeCsv(f.document_filename),
          f.page_number ?? '',
          escapeCsv(f.rule_name),
        ].join(','),
      );
      content = [header, ...lines].join('\n');
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    addToast('success', `Exported ${rows.length} facts as ${format.toUpperCase()}.`);
  }

  async function handleCreateRule(e: FormEvent) {
    e.preventDefault();
    setRuleSaving(true);
    try {
      const conditions = [
        { subject: cond1Subj.trim(), predicate: cond1Pred.trim(), object: cond1Obj.trim() },
      ];
      if (useSecondCond) {
        conditions.push({
          subject: cond2Subj.trim(),
          predicate: cond2Pred.trim(),
          object: cond2Obj.trim(),
        });
      }
      await kbApi.createRule({
        name: ruleName.trim(),
        description: ruleDesc.trim(),
        condition_pattern: conditions,
        conclusion_pattern: {
          subject: conclSubj.trim(),
          predicate: conclPred.trim(),
          object: conclObj.trim(),
        },
        priority: 45,
      });
      setShowRuleModal(false);
      setRuleName('');
      setRuleDesc('');
      addToast('success', 'Production rule saved. Click "Run Rules on All Docs" to materialize new inferences.');
      await loadData();
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setRuleSaving(false);
    }
  }

  async function handleReplayAll() {
    setReplayingAll(true);
    try {
      const res = await kbApi.replayForwardChainAll();
      addToast(
        'success',
        `Forward chaining ran across ${res.documents_processed} documents (${res.total_inferred} total inferred facts).`,
      );
      await loadData();
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setReplayingAll(false);
    }
  }

  return (
    <div className="min-h-screen">
      <TopBar
        title="Knowledge Base Explorer"
        subtitle="Zoomable directed knowledge graph, inverted keyword search, facts table, and custom rules"
        action={
          <Link
            to="/graph"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#1B2045] px-3.5 py-2 text-xs font-medium text-[#F0F2FF] transition-colors hover:border-[#7C83E8]/50 hover:text-[#7C83E8] whitespace-nowrap shrink-0"
          >
            <Orbit className="h-3.5 w-3.5 text-[#7C83E8]" />
            Explore 3D Graph
          </Link>
        }
        primaryCtaLabel="Ask Question"
        primaryCtaTo="/qa"
      />

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        {/* Controls & Tabs Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Knowledge Base views"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#303A70] bg-[#1B2045] p-1"
          >
            {(
              [
                { id: 'graph', label: 'Knowledge Graph' },
                { id: 'facts', label: `Facts Table (${filteredFacts.length})` },
                { id: 'search', label: 'Keyword Search' },
                { id: 'rules', label: `Production Rules (${rules.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-[#7C83E8] text-[#11152F]'
                    : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab !== 'rules' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter by document"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
              >
                <option value="all">All Documents</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.filename}
                  </option>
                ))}
              </select>

              {tab !== 'search' && (
                <>
                  <select
                    aria-label="Filter by fact origin"
                    value={originFilter}
                    onChange={(e) => setOriginFilter(e.target.value as 'all' | FactOrigin)}
                    className="rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                  >
                    <option value="all">All Origins</option>
                    <option value="extracted">Extracted Only</option>
                    <option value="inferred">Inferred Only</option>
                  </select>

                  <select
                    aria-label="Filter by predicate"
                    value={predicateFilter}
                    onChange={(e) => setPredicateFilter(e.target.value)}
                    className="rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                  >
                    <option value="all">All Predicates</option>
                    {predicates.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <LoadingSkeleton rows={6} variant="table" />
        ) : error ? (
          <div className="rounded-2xl border border-red-500/35 bg-[#1B2045] p-6 text-sm text-red-400">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#252B5A] px-3.5 py-2 text-xs font-medium text-[#F0F2FF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : tab === 'graph' ? (
          graphData.nodes.length === 0 ? (
            <EmptyState
              title="No facts match the current filters"
              description="Reset filters or upload a document to populate the Knowledge Graph."
              actionLabel="Reset Filters"
              onAction={() => {
                setSelectedDocId('all');
                setOriginFilter('all');
                setPredicateFilter('all');
                setHiddenTypes(new Set());
                setSearchQuery('');
              }}
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <ZoomPanViewport
                  title="knowledge graph"
                  testId="knowledge-graph-viewport"
                  heightClassName="h-[560px]"
                  minZoom={0.35}
                  maxZoom={2.6}
                  initialZoom={0.58}
                  toolbarLeft={
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#AEB4D4]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-4 rounded bg-[#7C83E8]" /> Extracted
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-4 rounded bg-[#2ECC71]" /> Inferred
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-lg border border-[#303A70] bg-[#141934] p-0.5">
                        <button
                          type="button"
                          onClick={() => setLayoutMode('clustered')}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                            layoutMode === 'clustered'
                              ? 'bg-[#7C83E8] text-[#11152F]'
                              : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                          }`}
                        >
                          <Layers className="h-3 w-3" />
                          Clustered
                        </button>
                        <button
                          type="button"
                          onClick={() => setLayoutMode('radial')}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                            layoutMode === 'radial'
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
                        data-testid="knowledge-graph-svg"
                      >
                        <defs>
                          <marker
                            id="arrow-extracted"
                            markerWidth="8"
                            markerHeight="6"
                            refX="18"
                            refY="3"
                            orient="auto"
                          >
                            <polygon points="0 0, 8 3, 0 6" fill="#7C83E8" />
                          </marker>
                          <marker
                            id="arrow-inferred"
                            markerWidth="8"
                            markerHeight="6"
                            refX="18"
                            refY="3"
                            orient="auto"
                          >
                            <polygon points="0 0, 8 3, 0 6" fill="#2ECC71" />
                          </marker>
                        </defs>

                        {/* Directed Edges */}
                        {graphData.edges.map((edge) => {
                          const src = graphData.nodes.find((n) => n.id === edge.subject_name);
                          const dst = graphData.nodes.find((n) => n.id === edge.object_name);
                          if (!src || !dst) return null;
                          const mx = (src.x + dst.x) / 2;
                          const my = (src.y + dst.y) / 2;
                          const stroke = edge.origin === 'inferred' ? '#2ECC71' : '#7C83E8';
                          const isRelated =
                            !selectedNodeId ||
                            edge.subject_name === selectedNodeId ||
                            edge.object_name === selectedNodeId;
                          const showLabel =
                            (selectedNodeId && isRelated) ||
                            graphData.edges.length <= 24 ||
                            zoom >= 1.15;

                          return (
                            <g key={edge.id} opacity={isRelated ? 0.85 : 0.14}>
                              <line
                                x1={src.x}
                                y1={src.y}
                                x2={dst.x}
                                y2={dst.y}
                                stroke={stroke}
                                strokeWidth={edge.origin === 'inferred' ? 1.9 : 1.4}
                                strokeDasharray={edge.origin === 'inferred' ? '5 3' : undefined}
                                markerEnd={
                                  edge.origin === 'inferred'
                                    ? 'url(#arrow-inferred)'
                                    : 'url(#arrow-extracted)'
                                }
                              />
                              {showLabel && (
                                <text
                                  x={mx}
                                  y={my - 5}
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

                        {/* Entity Nodes */}
                        {graphData.nodes.map((node) => {
                          const isSelected = selectedNodeId === node.id;
                          const fill =
                            node.type === 'person'
                              ? '#7C83E8'
                              : node.type === 'location'
                                ? '#2ECC71'
                                : node.type === 'organization'
                                  ? '#60A5FA'
                                  : node.type === 'concept'
                                    ? '#C084FC'
                                    : '#AEB4D4';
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
                              onClick={() =>
                                setSelectedNodeId((prev) => (prev === node.id ? null : node.id))
                              }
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
                                fillOpacity="0.88"
                                stroke={isSelected ? '#7C83E8' : '#26262F'}
                                strokeWidth="0.8"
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

                {/* Interactive Entity Type Legend Filters */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#303A70] bg-[#1B2045] px-4 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[#AEB4D4]">Entity types:</span>
                    {ENTITY_TYPE_META.map((item) => {
                      const active = !hiddenTypes.has(item.type);
                      return (
                        <button
                          key={item.type}
                          type="button"
                          onClick={() => toggleTypeFilter(item.type)}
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
                  <span className="font-mono text-[11px] text-[#AEB4D4] tabular-nums">
                    Showing {graphData.nodes.length} nodes · {graphData.edges.length} edges
                  </span>
                </div>
              </div>

              {/* Node / Entity Frame Inspector */}
              <aside className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 lg:col-span-4">
                <h2 className="font-display text-sm font-semibold text-[#F0F2FF]">
                  {selectedNodeId ? `Entity: ${selectedNodeId}` : 'Select a Graph Node'}
                </h2>
                {selectedEntityDetails ? (
                  <div className="mt-4 space-y-4">
                    {selectedEntityDetails.entity && (
                      <div className="space-y-2 rounded-xl bg-[#141934] p-3.5 text-xs">
                        <div className="flex items-center justify-between text-[#AEB4D4]">
                          <span>Entity Frame</span>
                          <span className="font-mono uppercase text-[#7C83E8]">
                            {selectedEntityDetails.entity.entity_type}
                          </span>
                        </div>
                        {Object.entries(selectedEntityDetails.entity.frame).length === 0 ? (
                          <p className="text-[#AEB4D4]">No outgoing slots on this entity.</p>
                        ) : (
                          <dl className="space-y-1.5">
                            {Object.entries(selectedEntityDetails.entity.frame).map(
                              ([slot, vals]) => (
                                <div key={slot} className="flex justify-between gap-2">
                                  <dt className="font-mono text-[#AEB4D4]">{slot}</dt>
                                  <dd className="text-right text-[#F0F2FF]">
                                    {vals.join(', ')}
                                  </dd>
                                </div>
                              ),
                            )}
                          </dl>
                        )}
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="text-xs font-medium text-[#AEB4D4]">
                        Connected Triples ({selectedEntityDetails.connected.length})
                      </div>
                      <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                        {selectedEntityDetails.connected.map((f) => (
                          <div
                            key={f.id}
                            className="rounded-lg border border-[#303A70] bg-[#141934] p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[#F0F2FF] break-all">
                                ({f.subject_name}, {f.predicate}, {f.object_name})
                              </span>
                              <FactBadge origin={f.origin} compact />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-xs leading-relaxed text-[#AEB4D4]">
                    Scroll the mouse wheel inside the graph canvas to zoom out (minimize) or zoom in (maximize), drag to pan, or click any node to inspect its Entity Frame slots.
                  </p>
                )}
              </aside>
            </div>
          )
        ) : tab === 'facts' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#AEB4D4]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter subject, predicate, object, or sentence..."
                  aria-label="Search facts table"
                  className="w-full rounded-xl border border-[#303A70] bg-[#1B2045] py-2 pl-10 pr-4 text-sm text-[#F0F2FF] placeholder-[#AEB4D4] focus:border-[#7C83E8] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportFacts('json')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs font-medium text-[#F0F2FF] hover:bg-[#252B5A]"
                >
                  <Download className="h-3.5 w-3.5 text-[#7C83E8]" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => exportFacts('csv')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs font-medium text-[#F0F2FF] hover:bg-[#252B5A]"
                >
                  <Download className="h-3.5 w-3.5 text-[#34D399]" />
                  Export CSV
                </button>
              </div>
            </div>

            {filteredFacts.length === 0 ? (
              <EmptyState
                title="No matching facts"
                description="Try clearing your search or filter criteria."
              />
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#303A70] bg-[#1B2045]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#25252C] text-[#AEB4D4]">
                      <th className="px-4 py-3 font-medium">Subject</th>
                      <th className="px-4 py-3 font-medium">Predicate</th>
                      <th className="px-4 py-3 font-medium">Object</th>
                      <th className="px-4 py-3 font-medium">Origin</th>
                      <th className="px-4 py-3 font-medium">Source / Rule</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredFacts.map((fact) => (
                      <tr
                        key={fact.id}
                        className="border-b border-[#222229] last:border-b-0 hover:bg-[#1C1C22]"
                      >
                        <td className="px-4 py-3 font-medium text-[#F0F2FF]">
                          {fact.subject_name}
                        </td>
                        <td className="px-4 py-3 font-mono text-[#7C83E8]">
                          {fact.predicate}
                        </td>
                        <td className="px-4 py-3 text-[#F0F2FF]">{fact.object_name}</td>
                        <td className="px-4 py-3">
                          <FactBadge origin={fact.origin} compact />
                        </td>
                        <td className="px-4 py-3 text-[#AEB4D4]">
                          {fact.origin === 'inferred' && fact.rule_name ? (
                            <span className="font-mono text-[#34D399]">
                              rule: {fact.rule_name}
                            </span>
                          ) : (
                            <span>
                              {fact.document_filename}
                              {fact.page_number ? ` · p.${fact.page_number}` : ''}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : tab === 'search' ? (
          <div className="space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runKbSearch(kbSearchInput);
              }}
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#303A70] bg-[#1B2045] p-4"
            >
              <div className="relative flex-1 min-w-[240px]">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#AEB4D4]" />
                <input
                  type="text"
                  value={kbSearchInput}
                  onChange={(e) => setKbSearchInput(e.target.value)}
                  placeholder="Query the inverted keyword index (e.g., Eiffel Tower, Turing, Polonium, capital)..."
                  aria-label="Inverted index keyword search"
                  className="w-full rounded-xl border border-[#2C2C34] bg-[#141934] py-2.5 pl-10 pr-4 text-sm text-[#F0F2FF] placeholder-[#9AA3CA] focus:border-[#7C83E8] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searchingKb}
                className="rounded-xl bg-[#7C83E8] px-4 py-2.5 text-xs font-semibold text-[#11152F] hover:bg-[#9DA5FF] disabled:opacity-50"
              >
                {searchingKb ? 'Searching...' : 'Search Index'}
              </button>
            </form>

            {kbSearchResult ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#AEB4D4]">
                  <div>
                    Stopword-filtered tokens:{' '}
                    <span className="font-mono text-[#7C83E8]">
                      {kbSearchResult.keywords.join(', ') || '(exact phrase)'}
                    </span>
                  </div>
                  <div className="tabular-nums">
                    {kbSearchResult.entities.length} entities · {kbSearchResult.facts.length} ranked triples
                  </div>
                </div>

                {kbSearchResult.facts.length === 0 && kbSearchResult.entities.length === 0 ? (
                  <EmptyState
                    title={`No inverted index matches for "${kbSearchResult.query}"`}
                    description="Try searching another entity name, predicate keyword, or location."
                  />
                ) : (
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <div className="space-y-2.5 lg:col-span-8">
                      {kbSearchResult.facts.map((f) => (
                        <div
                          key={f.id}
                          className="rounded-xl border border-[#303A70] bg-[#1B2045] p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-[#F0F2FF]">
                              ({f.subject_name}, <span className="text-[#7C83E8]">{f.predicate}</span>, {f.object_name})
                            </span>
                            <FactBadge origin={f.origin} compact />
                          </div>
                          {f.source_sentence && (
                            <p className="mt-1.5 text-xs text-[#AEB4D4]">
                              {f.document_filename} · &ldquo;{f.source_sentence}&rdquo;
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2.5 lg:col-span-4">
                      <div className="text-xs font-semibold text-[#F0F2FF]">
                        Matched Entities ({kbSearchResult.entities.length})
                      </div>
                      {kbSearchResult.entities.map((ent) => (
                        <div
                          key={ent.id}
                          className="rounded-xl border border-[#303A70] bg-[#1B2045] p-3.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#F0F2FF]">{ent.name}</span>
                            <span className="font-mono uppercase text-[#7C83E8]">
                              {ent.entity_type}
                            </span>
                          </div>
                          <div className="mt-1 text-[#AEB4D4] tabular-nums">
                            {ent.fact_count} linked facts
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                title="Inverted Keyword Index Search"
                description="Enter keywords above to query tokenized inverted index postings across every indexed document and triple."
              />
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
              <div className="text-xs text-[#AEB4D4]">
                Define new IF–THEN Horn-clause rules or re-run forward chaining across all indexed documents.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowRuleModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C83E8] px-3.5 py-2 text-xs font-semibold text-[#11152F] hover:bg-[#9DA5FF]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Production Rule
                </button>
                <button
                  type="button"
                  disabled={replayingAll}
                  onClick={handleReplayAll}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2ECC71]/40 bg-[#2ECC71]/15 px-3.5 py-2 text-xs font-semibold text-[#34D399] hover:bg-[#2ECC71]/25 disabled:opacity-50"
                >
                  {replayingAll ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Run Rules on All Docs
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {rules.map((rule) => (
                <RuleCard key={rule.id} rule={rule} />
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Custom Rule Builder Modal */}
      {showRuleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rule-builder-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <motion.form
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            onSubmit={handleCreateRule}
            className="w-full max-w-xl space-y-4 rounded-2xl border border-[#32323B] bg-[#1B2045] p-6"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-[#7C83E8]" />
                <h2 id="rule-builder-title" className="font-display text-base font-bold text-[#F0F2FF]">
                  New Production Rule
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowRuleModal(false)}
                aria-label="Close rule modal"
                className="rounded-lg p-1 text-[#AEB4D4] hover:bg-[#222229] hover:text-[#F0F2FF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#AEB4D4]">Rule ID (snake_case)</label>
                <input
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="org_invention_attribution"
                  className="w-full rounded-xl border border-[#2D2D35] bg-[#141934] px-3 py-2 font-mono text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#AEB4D4]">Description</label>
                <input
                  required
                  value={ruleDesc}
                  onChange={(e) => setRuleDesc(e.target.value)}
                  placeholder="If person X developed Y and works at Z, attribute Y to Z."
                  className="w-full rounded-xl border border-[#2D2D35] bg-[#141934] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#303A70] bg-[#141934] p-3.5">
              <div className="font-mono text-[11px] uppercase text-[#7C83E8]">
                IF Premises (Variables start with ?)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={cond1Subj}
                  onChange={(e) => setCond1Subj(e.target.value)}
                  placeholder="?x"
                  className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#F0F2FF]"
                />
                <input
                  required
                  value={cond1Pred}
                  onChange={(e) => setCond1Pred(e.target.value)}
                  placeholder="predicate"
                  className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#7C83E8]"
                />
                <input
                  required
                  value={cond1Obj}
                  onChange={(e) => setCond1Obj(e.target.value)}
                  placeholder="?y"
                  className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#F0F2FF]"
                />
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-[#AEB4D4]">
                <input
                  type="checkbox"
                  checked={useSecondCond}
                  onChange={(e) => setUseSecondCond(e.target.checked)}
                />
                Include second joined premise (AND)
              </label>

              {useSecondCond && (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    required
                    value={cond2Subj}
                    onChange={(e) => setCond2Subj(e.target.value)}
                    placeholder="?x"
                    className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#F0F2FF]"
                  />
                  <input
                    required
                    value={cond2Pred}
                    onChange={(e) => setCond2Pred(e.target.value)}
                    placeholder="predicate"
                    className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#7C83E8]"
                  />
                  <input
                    required
                    value={cond2Obj}
                    onChange={(e) => setCond2Obj(e.target.value)}
                    placeholder="?z"
                    className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#F0F2FF]"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-[#303A70] bg-[#141934] p-3.5">
              <div className="font-mono text-[11px] uppercase text-[#34D399]">
                THEN Conclusion
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={conclSubj}
                  onChange={(e) => setConclSubj(e.target.value)}
                  placeholder="?z"
                  className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#F0F2FF]"
                />
                <input
                  required
                  value={conclPred}
                  onChange={(e) => setConclPred(e.target.value)}
                  placeholder="predicate"
                  className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#34D399]"
                />
                <input
                  required
                  value={conclObj}
                  onChange={(e) => setConclObj(e.target.value)}
                  placeholder="?y"
                  className="rounded-lg border border-[#2D2D35] bg-[#18181D] px-2.5 py-1.5 font-mono text-xs text-[#F0F2FF]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRuleModal(false)}
                className="rounded-xl border border-[#303038] bg-[#252B5A] px-4 py-2 text-xs font-semibold text-[#F0F2FF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ruleSaving}
                className="rounded-xl bg-[#7C83E8] px-4 py-2 text-xs font-semibold text-[#11152F] hover:bg-[#9DA5FF] disabled:opacity-50"
              >
                {ruleSaving ? 'Saving...' : 'Save Rule'}
              </button>
            </div>
          </motion.form>
        </div>
      )}
    </div>
  );
}
