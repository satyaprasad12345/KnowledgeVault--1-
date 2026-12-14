import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Box,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GitBranch,
  Network,
  Play,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { documentsApi, inferenceApi, kbApi, qaApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import type {
  DocumentSummary,
  ForwardLogStep,
  InferenceTraceStep,
  ProofTraceNode as ProofTraceNodeType,
  QuestionHistoryItem,
} from '../types';
import { computeVisualProofTreeLayout } from '../utils/graphLayout';
import { TopBar } from '../components/TopBar';
import { FactBadge } from '../components/FactBadge';
import { ProofTreeNode } from '../components/ProofTreeNode';
import { ZoomPanViewport } from '../components/ZoomPanViewport';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

type VisualizerMode = 'backward' | 'forward';
type TreeRenderMode = 'structured' | 'diagram';

function buildProofTreeFromSteps(steps: InferenceTraceStep[]): ProofTraceNodeType | null {
  if (steps.length === 0) return null;

  const pendingByDepth = new Map<number, ProofTraceNodeType[]>();

  for (const s of steps) {
    const status = s.step_detail?.status;
    const depth = s.step_detail?.depth ?? 0;

    if (status === 'matched_fact') {
      const f = s.used_facts[0];
      const node: ProofTraceNodeType = {
        step_number: s.step_number,
        chaining_type: 'backward',
        goal: s.step_detail?.message || '',
        status: 'base_fact',
        rule_name: null,
        rule_description: null,
        bindings: s.step_detail?.bindings || {},
        fact_id: f?.id || null,
        fact_triple: f ? `(${f.subject_name}, ${f.predicate}, ${f.object_name})` : null,
        source_citation: f
          ? `${f.document_filename}${f.page_number ? `, p.${f.page_number}` : ''} — "${f.source_sentence || ''}"`
          : null,
        children: [],
      };
      const list = pendingByDepth.get(depth) || [];
      list.push(node);
      pendingByDepth.set(depth, list);
    } else if (status === 'derived') {
      const g = s.step_detail?.goal;
      const triple = g
        ? `(${g.subject}, ${g.predicate}, ${g.object})`
        : s.step_detail?.message || '';
      const children = pendingByDepth.get(depth + 1) || [];
      pendingByDepth.delete(depth + 1);

      const node: ProofTraceNodeType = {
        step_number: s.step_number,
        chaining_type: 'backward',
        goal: triple,
        status: 'inferred_by_rule',
        rule_name: s.rule_name,
        rule_description: s.rule_description,
        bindings: s.step_detail?.bindings || {},
        fact_id: s.fact_produced_id,
        fact_triple: triple,
        source_citation: null,
        children,
      };
      const list = pendingByDepth.get(depth) || [];
      list.push(node);
      pendingByDepth.set(depth, list);
    }
  }

  const depths = Array.from(pendingByDepth.keys()).sort((a, b) => a - b);
  if (depths.length === 0) return null;
  const topList = pendingByDepth.get(depths[0]) || [];
  return topList[0] || null;
}

export default function InferenceVisualizer() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { addToast } = useAppStore();

  const initialQid = searchParams.get('questionId');
  const [mode, setMode] = useState<VisualizerMode>('backward');
  const [treeRenderMode, setTreeRenderMode] = useState<TreeRenderMode>('structured');
  const [showExampleCard, setShowExampleCard] = useState(true);

  const [history, setHistory] = useState<QuestionHistoryItem[]>([]);
  const [selectedQuestionId, setSelectedQuestionId] = useState<number | null>(
    initialQid ? Number(initialQid) : null,
  );
  const [traceSteps, setTraceSteps] = useState<InferenceTraceStep[]>([]);
  const [selectedQuestion, setSelectedQuestion] = useState<QuestionHistoryItem | null>(null);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [forwardSteps, setForwardSteps] = useState<ForwardLogStep[]>([]);

  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [expandSignal, setExpandSignal] = useState({ version: 0, expanded: true });
  const [collapsedSvgKeys, setCollapsedSvgKeys] = useState<Set<string>>(() => new Set());

  const [loading, setLoading] = useState(true);
  const [replaying, setReplaying] = useState(false);

  const loadInitialLists = useCallback(async () => {
    setLoading(true);
    try {
      const [hist, docs] = await Promise.all([
        qaApi.history().then((r) => r || []),
        documentsApi.list().then((r) => r || []),
      ]);
      setHistory(hist);
      setDocuments(docs);

      setSelectedQuestionId((prev) => {
        if (prev) return prev;
        const inferredQ = hist.find((q) => q.answer_origin === 'inferred') || hist[0];
        return inferredQ ? inferredQ.id : null;
      });
      setSelectedDocId((prev) => {
        if (prev) return prev;
        return docs.length > 0 ? docs[0].id : null;
      });
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialLists();
  }, [loadInitialLists]);

  const loadBackwardTrace = useCallback(async (qid: number) => {
    try {
      const data = await inferenceApi.getTrace(qid);
      setSelectedQuestion(data.question);
      setTraceSteps(data.steps);
      setCollapsedSvgKeys(new Set());
      setActiveStepIdx(data.steps.length > 0 ? data.steps.length - 1 : 0);
    } catch {
      setTraceSteps([]);
    }
  }, []);

  const loadForwardLog = useCallback(async (docId: number) => {
    try {
      const steps = await inferenceApi.getForwardLog(docId);
      setForwardSteps(steps);
      setActiveStepIdx(steps.length > 0 ? steps.length - 1 : 0);
    } catch {
      setForwardSteps([]);
    }
  }, []);

  useEffect(() => {
    if (mode === 'backward' && selectedQuestionId) {
      loadBackwardTrace(selectedQuestionId);
    }
  }, [mode, selectedQuestionId, loadBackwardTrace]);

  useEffect(() => {
    if (mode === 'forward' && selectedDocId) {
      loadForwardLog(selectedDocId);
    }
  }, [mode, selectedDocId, loadForwardLog]);

  async function handleReplayForwardChaining() {
    if (!selectedDocId) return;
    setReplaying(true);
    try {
      const res = await kbApi.replayForwardChain(selectedDocId);
      await loadForwardLog(selectedDocId);
      setActiveStepIdx(0);
      addToast(
        'success',
        `Forward chaining reached fixpoint in ${res.passes} passes (${res.inferred_count} inferred facts).`,
      );
    } catch {
      // Error surfaced by API interceptor toast
    } finally {
      setReplaying(false);
    }
  }

  const activeListLength = mode === 'backward' ? traceSteps.length : forwardSteps.length;
  const currentStepNumber =
    mode === 'backward' && traceSteps[activeStepIdx]
      ? traceSteps[activeStepIdx].step_number
      : activeStepIdx + 1;

  const proofTree = useMemo(
    () => buildProofTreeFromSteps(traceSteps),
    [traceSteps],
  );

  const visualTree = useMemo(
    () => computeVisualProofTreeLayout(proofTree, collapsedSvgKeys),
    [proofTree, collapsedSvgKeys],
  );

  function toggleExpandAll(expanded: boolean) {
    setExpandSignal((s) => ({ version: s.version + 1, expanded }));
    if (expanded) {
      setCollapsedSvgKeys(new Set());
    } else if (proofTree) {
      setCollapsedSvgKeys(new Set(['0']));
    }
  }

  function toggleSvgNodeCollapse(nodeKey: string) {
    setCollapsedSvgKeys((prev) => {
      const next = new Set(prev);
      if (next.has(nodeKey)) next.delete(nodeKey);
      else next.add(nodeKey);
      return next;
    });
  }

  const activeBackwardStep = traceSteps[activeStepIdx] || null;
  const focusEntityForGraph = useMemo(() => {
    if (mode === 'backward' && activeBackwardStep) {
      return (
        activeBackwardStep.used_facts[0]?.subject_name ||
        activeBackwardStep.step_detail?.goal?.subject ||
        null
      );
    }
    if (mode === 'forward' && forwardSteps[activeStepIdx]?.produced_triple) {
      const match = forwardSteps[activeStepIdx].produced_triple?.match(/^\(([^,]+),/);
      return match ? match[1].trim() : null;
    }
    return null;
  }, [mode, activeBackwardStep, forwardSteps, activeStepIdx]);

  return (
    <div className="min-h-screen">
      <TopBar
        title="Reasoning Lab & Inference Visualizer"
        subtitle="Inspect starting facts, applied production rules, proof trees, and source evidence — plus highlight chains in the 3D Graph"
        action={
          <Link
            to="/methodology"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs font-medium text-[#CDD2F0] hover:text-[#7C83E8]"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Symbolic Methodology
          </Link>
        }
        primaryCtaLabel="Ask InfoAI"
        primaryCtaTo="/qa"
      />

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        {/* Worked Symbolic Deduction Reference */}
        <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#F0F2FF]">
                How Rule-Based Inference Works (Worked Example)
              </h2>
              <p className="mt-0.5 text-xs text-[#AEB4D4]">
                Every deduction combines grounded base facts with Horn-clause production rules — zero black-box guessing
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowExampleCard((v) => !v)}
              className="text-xs font-medium text-[#7C83E8] hover:underline"
            >
              {showExampleCard ? 'Hide Example' : 'Show Example'}
            </button>
          </div>

          {showExampleCard && (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4 text-xs">
              <div className="rounded-xl border border-[#303A70] bg-[#141934] p-3.5">
                <div className="font-mono text-[11px] text-[#7C83E8]">1. Starting Facts</div>
                <ul className="mt-2 space-y-1 font-mono text-[#F0F2FF]">
                  <li>(A, is_a, student)</li>
                  <li>(A, studies, AI)</li>
                </ul>
              </div>
              <div className="rounded-xl border border-[#303A70] bg-[#141934] p-3.5">
                <div className="font-mono text-[11px] text-[#60A5FA]">2. Applied Rule</div>
                <p className="mt-2 font-mono text-[#CDD2F0]">
                  IF (?x, is_a, student) AND (?x, studies, ?y) THEN (?x, is_a, ?y student)
                </p>
              </div>
              <div className="rounded-xl border border-[#2ECC71]/35 bg-[#2ECC71]/8 p-3.5">
                <div className="font-mono text-[11px] text-[#34D399]">3. Final Inferred Fact</div>
                <p className="mt-2 font-mono font-semibold text-[#34D399]">
                  (A, is_a, AI student)
                </p>
                <p className="mt-1 text-[#AEB4D4]">Derived deterministically with rule provenance</p>
              </div>
              <div className="rounded-xl border border-[#303A70] bg-[#141934] p-3.5 flex flex-col justify-between">
                <div>
                  <div className="font-mono text-[11px] text-[#AEB4D4]">4. Graph Highlight</div>
                  <p className="mt-1.5 text-[#CDD2F0]">
                    Inspect any inferred edge and its source premises directly inside the 3D Knowledge Graph.
                  </p>
                </div>
                <Link
                  to={
                    focusEntityForGraph
                      ? `/graph?focus=${encodeURIComponent(focusEntityForGraph)}`
                      : '/graph'
                  }
                  className="mt-3 inline-flex items-center gap-1.5 font-semibold text-[#7C83E8] hover:underline"
                >
                  <Box className="h-3.5 w-3.5" />
                  Highlight in 3D Graph
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* Mode Switch & Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
          <div className="inline-flex items-center gap-1 rounded-xl border border-[#303A70] bg-[#141934] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('backward');
                setActiveStepIdx(0);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'backward'
                  ? 'bg-[#7C83E8] text-[#11152F]'
                  : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
              }`}
            >
              Backward Chaining (Proof Tree)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('forward');
                setActiveStepIdx(0);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'forward'
                  ? 'bg-[#2ECC71] text-[#11152F]'
                  : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
              }`}
            >
              Forward Chaining (Timeline)
            </button>
          </div>

          {mode === 'backward' ? (
            <select
              aria-label="Select question trace"
              value={selectedQuestionId || ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                setSelectedQuestionId(nextId);
                setSearchParams({ questionId: String(nextId) });
              }}
              className="max-w-md flex-1 rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              {history.map((q) => (
                <option key={q.id} value={q.id}>
                  [{q.answer_origin.toUpperCase()}] {q.question_text}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Select document for forward chaining"
                value={selectedDocId || ''}
                onChange={(e) => setSelectedDocId(Number(e.target.value))}
                className="rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#2ECC71] focus:outline-none"
              >
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.filename}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={replaying || !selectedDocId}
                onClick={handleReplayForwardChaining}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2ECC71] px-3.5 py-2 text-xs font-semibold text-[#11152F] hover:bg-[#34D399] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {replaying ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                Replay Forward Chaining
              </button>
            </div>
          )}
        </div>

        {/* Stepper Controls */}
        {activeListLength > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#303A70] bg-[#1B2045] px-5 py-3.5">
            <div className="text-xs text-[#AEB4D4] tabular-nums">
              Showing step{' '}
              <span className="font-mono font-semibold text-[#7C83E8]">
                {activeStepIdx + 1}
              </span>{' '}
              of <span className="font-mono text-[#F0F2FF]">{activeListLength}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {focusEntityForGraph && (
                <Link
                  to={`/graph?focus=${encodeURIComponent(focusEntityForGraph)}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#7C83E8]/40 bg-[#7C83E8]/10 px-3 py-1.5 text-xs font-medium text-[#7C83E8] hover:bg-[#7C83E8]/20"
                >
                  <Box className="h-3.5 w-3.5" />
                  Highlight in 3D Graph
                </Link>
              )}
              <button
                type="button"
                onClick={() => setActiveStepIdx(0)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#303038] bg-[#252B5A] px-3 py-1.5 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
              <button
                type="button"
                disabled={activeStepIdx <= 0}
                onClick={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#303038] bg-[#252B5A] px-3 py-1.5 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Step Back
              </button>
              <button
                type="button"
                disabled={activeStepIdx >= activeListLength - 1}
                onClick={() =>
                  setActiveStepIdx((i) => Math.min(activeListLength - 1, i + 1))
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[#7C83E8] px-3 py-1.5 text-xs font-semibold text-[#11152F] hover:bg-[#9DA5FF] disabled:opacity-40"
              >
                Step Forward
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <LoadingSkeleton rows={4} variant="table" />
        ) : mode === 'backward' ? (
          traceSteps.length === 0 ? (
            <EmptyState
              title="No backward-chaining steps for this question"
              description={
                selectedQuestion?.answer_origin === 'extracted'
                  ? 'This question resolved directly from an extracted fact without invoking rule deduction. Select an INFERRED question or switch to Forward Chaining Timeline.'
                  : 'Select an inferred question from QA history or ask a multi-hop question in Ask InfoAI.'
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="space-y-4 lg:col-span-7">
                {selectedQuestion && (
                  <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FactBadge origin={selectedQuestion.answer_origin} />
                      <span className="font-mono text-xs text-[#AEB4D4]">
                        {selectedQuestion.classified_type}
                      </span>
                    </div>
                    <h2 className="mt-3 font-display text-base font-semibold text-[#F0F2FF]">
                      {selectedQuestion.question_text}
                    </h2>
                    <p className="mt-1.5 text-sm text-[#34D399]">
                      {selectedQuestion.answer_text}
                    </p>
                  </div>
                )}

                {proofTree && (
                  <ZoomPanViewport
                    key={treeRenderMode}
                    title="proof tree"
                    testId="proof-tree-viewport"
                    heightClassName="h-[520px]"
                    minZoom={0.35}
                    maxZoom={2.2}
                    initialZoom={treeRenderMode === 'diagram' ? 0.72 : 1}
                    toolbarLeft={
                      <div className="inline-flex items-center gap-1 rounded-lg border border-[#2C2C34] bg-[#141934] p-0.5">
                        <button
                          type="button"
                          onClick={() => setTreeRenderMode('structured')}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            treeRenderMode === 'structured'
                              ? 'bg-[#7C83E8] text-[#11152F]'
                              : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                          }`}
                        >
                          <GitBranch className="h-3 w-3" />
                          Structured Tree
                        </button>
                        <button
                          type="button"
                          onClick={() => setTreeRenderMode('diagram')}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            treeRenderMode === 'diagram'
                              ? 'bg-[#7C83E8] text-[#11152F]'
                              : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                          }`}
                        >
                          <Network className="h-3 w-3" />
                          Visual Diagram
                        </button>
                      </div>
                    }
                    toolbarRight={
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleExpandAll(true)}
                          title="Expand all branches"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2E2E34] bg-[#202024] px-2 py-1 text-[11px] font-medium text-[#E4E4E7] hover:bg-[#28282D]"
                        >
                          <ChevronsUpDown className="h-3 w-3" />
                          Expand
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExpandAll(false)}
                          title="Minimize branches"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2E2E34] bg-[#202024] px-2 py-1 text-[11px] font-medium text-[#E4E4E7] hover:bg-[#28282D]"
                        >
                          <ChevronsDownUp className="h-3 w-3" />
                          Minimize
                        </button>
                      </div>
                    }
                  >
                    {({ zoom, panX, panY }) =>
                      treeRenderMode === 'structured' ? (
                        <div className="h-full w-full overflow-auto p-5">
                          <div
                            style={{
                              transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                              transformOrigin: '0 0',
                            }}
                          >
                            <ProofTreeNode
                              node={proofTree}
                              activeStep={currentStepNumber}
                              expandSignal={expandSignal}
                            />
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                            transformOrigin: '0 0',
                            width: visualTree.width,
                            height: visualTree.height,
                          }}
                        >
                          <svg
                            width={visualTree.width}
                            height={visualTree.height}
                            viewBox={`0 0 ${visualTree.width} ${visualTree.height}`}
                            className="block select-none"
                            data-testid="proof-tree-svg"
                          >
                            <defs>
                              <marker
                                id="proof-arrow"
                                markerWidth="8"
                                markerHeight="6"
                                refX="7"
                                refY="3"
                                orient="auto"
                              >
                                <polygon points="0 0, 8 3, 0 6" fill="#2ECC71" />
                              </marker>
                            </defs>
                            {visualTree.nodes.map((pn) => {
                              if (pn.parentX === null || pn.parentY === null) return null;
                              const isReached = pn.node.step_number <= currentStepNumber;
                              const midY = (pn.parentY + 34 + pn.y - 34) / 2;
                              return (
                                <path
                                  key={`edge-${pn.id}`}
                                  d={`M ${pn.parentX} ${pn.parentY + 34} C ${pn.parentX} ${midY}, ${pn.x} ${midY}, ${pn.x} ${pn.y - 38}`}
                                  fill="none"
                                  stroke={isReached ? '#2ECC71' : '#35353E'}
                                  strokeWidth={isReached ? 2 : 1.4}
                                  strokeDasharray={pn.node.status === 'inferred_by_rule' ? '5 3' : undefined}
                                  markerEnd="url(#proof-arrow)"
                                  opacity={isReached ? 0.9 : 0.4}
                                />
                              );
                            })}

                            {visualTree.nodes.map((pn) => {
                              const isCurrent = pn.node.step_number === currentStepNumber;
                              const isReached = pn.node.step_number <= currentStepNumber;
                              const hasChildren = pn.node.children.length > 0;
                              const isCollapsed = collapsedSvgKeys.has(pn.id);
                              const label = pn.node.fact_triple || pn.node.goal;
                              const shortLabel =
                                label.length > 32 ? `${label.slice(0, 30)}..` : label;

                              return (
                                <g
                                  key={pn.id}
                                  transform={`translate(${pn.x}, ${pn.y})`}
                                  onClick={() => hasChildren && toggleSvgNodeCollapse(pn.id)}
                                  style={{ cursor: hasChildren ? 'pointer' : 'default' }}
                                  opacity={isReached ? 1 : 0.45}
                                >
                                  <rect
                                    x={-114}
                                    y={-34}
                                    width={228}
                                    height={68}
                                    rx={12}
                                    fill={isCurrent ? '#222229' : '#17171C'}
                                    stroke={
                                      isCurrent
                                        ? '#7C83E8'
                                        : pn.node.status === 'inferred_by_rule'
                                          ? '#2ECC71'
                                          : '#7C83E8'
                                    }
                                    strokeOpacity={isCurrent ? 1 : 0.55}
                                    strokeWidth={isCurrent ? 2.2 : 1.4}
                                  />
                                  <text
                                    x={-100}
                                    y={-14}
                                    fill={
                                      pn.node.status === 'inferred_by_rule'
                                        ? '#34D399'
                                        : '#7C83E8'
                                    }
                                    fontSize="10"
                                    fontFamily="JetBrains Mono, monospace"
                                    fontWeight="700"
                                  >
                                    {`STEP ${pn.node.step_number} · ${
                                      pn.node.status === 'base_fact' ? 'EXTRACTED' : 'INFERRED'
                                    }`}
                                  </text>
                                  <text
                                    x={0}
                                    y={6}
                                    textAnchor="middle"
                                    fill="#F0F2FF"
                                    fontSize="11"
                                    fontFamily="JetBrains Mono, monospace"
                                  >
                                    {shortLabel}
                                  </text>
                                  <text
                                    x={0}
                                    y={23}
                                    textAnchor="middle"
                                    fill="#AEB4D4"
                                    fontSize="10"
                                    fontFamily="DM Sans, system-ui, sans-serif"
                                  >
                                    {pn.node.rule_name
                                      ? `rule: ${pn.node.rule_name}${hasChildren ? (isCollapsed ? ' (+)' : ' (-)') : ''}`
                                      : 'Verified Base Fact'}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                      )
                    }
                  </ZoomPanViewport>
                )}
              </section>

              <aside className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 lg:col-span-5">
                <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#F0F2FF]">
                  <GitBranch className="h-4 w-4 text-[#7C83E8]" />
                  Execution Trace Log
                </div>
                <ol className="mt-4 max-h-[560px] space-y-2.5 overflow-y-auto pr-1">
                  {traceSteps.map((step, idx) => {
                    const isCurrent = idx === activeStepIdx;
                    return (
                      <li key={step.id}>
                        <button
                          type="button"
                          onClick={() => setActiveStepIdx(idx)}
                          className={`w-full rounded-xl border p-3 text-left text-xs transition-colors ${
                            isCurrent
                              ? 'border-[#7C83E8] bg-[#252B5A]'
                              : idx < activeStepIdx
                                ? 'border-[#303A70] bg-[#141417]'
                                : 'border-[#222229] bg-[#141934] opacity-55'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#7C83E8] tabular-nums">
                              Step {step.step_number}
                            </span>
                            {step.rule_name && (
                              <span className="font-mono text-[#34D399]">
                                {step.rule_name}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 font-mono text-[#F0F2FF] break-words">
                            {step.step_detail?.message}
                          </p>
                          {step.used_facts.length > 0 && (
                            <div className="mt-2 border-t border-[#24242B] pt-1.5 text-[11px] text-[#AEB4D4]">
                              Evidence: {step.used_facts[0].document_filename}
                              {step.used_facts[0].source_sentence
                                ? ` — "${step.used_facts[0].source_sentence}"`
                                : ''}
                            </div>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </aside>
            </div>
          )
        ) : forwardSteps.length === 0 ? (
          <EmptyState
            title="No forward-chaining derivations logged for this document"
            description="Click 'Replay Forward Chaining' above to run the fixpoint rule engine on this document."
          />
        ) : (
          <div className="space-y-3">
            {forwardSteps.map((step, idx) => {
              const isCurrent = idx === activeStepIdx;
              const isReached = idx <= activeStepIdx;

              return (
                <motion.button
                  key={step.id}
                  type="button"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: isReached ? 1 : 0.45, y: 0 }}
                  transition={{ duration: 0.18 }}
                  onClick={() => setActiveStepIdx(idx)}
                  className={`block w-full rounded-2xl border p-5 text-left transition-colors ${
                    isCurrent
                      ? 'border-[#2ECC71] bg-[#1E1E24]'
                      : isReached
                        ? 'border-[#303A70] bg-[#1B2045]'
                        : 'border-[#222229] bg-[#121215]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs text-[#AEB4D4] tabular-nums">
                        Firing #{step.step_number}
                      </span>
                      <FactBadge origin="inferred" compact />
                    </div>
                    <span className="font-mono text-xs text-[#7C83E8]">
                      rule: {step.rule_name}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg bg-[#141934] p-3 text-xs">
                      <div className="text-[#AEB4D4]">Premises Satisfied</div>
                      <ul className="mt-1.5 space-y-1 font-mono text-[#F0F2FF]">
                        {step.used_triples.map((t, ti) => (
                          <li key={ti}>{t}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-[#141934] p-3 text-xs">
                      <div className="text-[#AEB4D4]">New Fact Asserted</div>
                      <div className="mt-1.5 font-mono font-semibold text-[#34D399]">
                        {step.produced_triple || step.step_detail?.message}
                      </div>
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
