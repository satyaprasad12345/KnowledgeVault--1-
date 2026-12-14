import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Box,
  Database,
  Files,
  GitBranch,
  MessageSquare,
  RefreshCw,
  Search,
  UploadCloud,
} from 'lucide-react';
import { kbApi, qaApi } from '../api/client';
import type { AnalyticsDataResponse, KBStats, QuestionHistoryItem } from '../types';
import { TopBar } from '../components/TopBar';
import { StatTile } from '../components/StatTile';
import { FactBadge } from '../components/FactBadge';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';
import { SymbolicPipelineGraphic } from '../components/SymbolicPipelineGraphic';
import { SuggestedQuestions } from '../components/SuggestedQuestions';

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<KBStats | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsDataResponse | null>(null);
  const [recentQuestions, setRecentQuestions] = useState<QuestionHistoryItem[]>([]);
  const [quickQuery, setQuickQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [kbStats, history, analyticsRes] = await Promise.all([
        kbApi.getStats(),
        qaApi.history(),
        kbApi.getAnalytics().catch(() => null),
      ]);
      setStats(kbStats);
      setRecentQuestions(history.slice(0, 6));
      setAnalytics(analyticsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function handleQuickSearch(e: FormEvent) {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    navigate(`/kb?tab=search&q=${encodeURIComponent(q)}`);
  }

  const extractedPct =
    stats && stats.total_facts > 0
      ? Math.round((stats.extracted_facts / stats.total_facts) * 100)
      : 0;
  const inferredPct = stats && stats.total_facts > 0 ? 100 - extractedPct : 0;

  return (
    <div className="min-h-screen">
      <TopBar
        title="Overview"
        subtitle="Turn Documents Into Discoverable Intelligence — deterministic symbolic extraction, 3D graph, and verified Q&A"
        action={
          <form onSubmit={handleQuickSearch} className="relative hidden sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#AEB4D4]" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Search KB keywords..."
              aria-label="Quick search knowledge base"
              className="w-52 rounded-xl border border-[#303A70] bg-[#1B2045] py-1.5 pl-8 pr-3 text-xs text-[#F0F2FF] placeholder-[#AEB4D4] transition-all focus:w-64 focus:border-[#7C83E8] focus:outline-none"
            />
          </form>
        }
        primaryCtaLabel="Ask InfoAI"
        primaryCtaTo="/qa"
      />

      <main className="mx-auto max-w-6xl space-y-8 p-6">
        {loading ? (
          <LoadingSkeleton variant="stats" />
        ) : error ? (
          <div className="rounded-2xl border border-red-500/35 bg-[#1B2045] p-6 text-sm text-red-400">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#252B5A] px-3.5 py-2 text-xs font-medium text-[#F0F2FF] hover:bg-[#343C78]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : stats ? (
          <>
            <SymbolicPipelineGraphic
              documentsCount={stats.documents_count}
              factsCount={stats.total_facts}
              rulesCount={stats.rules_count}
              inferredCount={stats.inferred_facts}
            />

            {/* KPI Stats Grid */}
            <section aria-label="Knowledge Base metrics">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatTile
                  index={0}
                  label="Documents Indexed"
                  value={stats.documents_count}
                  detail={`${stats.entities_count} unique entities`}
                  icon={<Files className="h-4 w-4" />}
                />
                <StatTile
                  index={1}
                  label="Total Knowledge Facts"
                  value={stats.total_facts}
                  detail={`${extractedPct}% extracted · ${inferredPct}% inferred`}
                  accent="yellow"
                  icon={<Database className="h-4 w-4" />}
                />
                <StatTile
                  index={2}
                  label="Inferred Facts"
                  value={stats.inferred_facts}
                  detail={`${stats.extracted_facts} directly extracted`}
                  accent="green"
                  icon={<GitBranch className="h-4 w-4" />}
                />
                <StatTile
                  index={3}
                  label="Rule Firings Logged"
                  value={stats.rules_fired_count}
                  detail={`${stats.rules_count} active production rules`}
                  icon={<MessageSquare className="h-4 w-4" />}
                />
              </div>
            </section>

            {/* Provenance + Entity Distribution Row */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <motion.section
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.12 }}
                className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 lg:col-span-7"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                      Fact Provenance Split
                    </h2>
                    <p className="mt-0.5 text-xs text-[#AEB4D4]">
                      Direct rule-template extraction versus forward-chained deductions
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span className="text-[#7C83E8]">
                      Extracted: {stats.extracted_facts} ({extractedPct}%)
                    </span>
                    <span className="text-[#34D399]">
                      Inferred: {stats.inferred_facts} ({inferredPct}%)
                    </span>
                  </div>
                </div>
                <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-[#303A70]">
                  {stats.total_facts > 0 && (
                    <>
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.65, ease: 'easeOut' }}
                        style={{ width: `${extractedPct}%`, transformOrigin: 'left' }}
                        className="bg-[#7C83E8]"
                        title={`Extracted: ${stats.extracted_facts}`}
                      />
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.65, delay: 0.1, ease: 'easeOut' }}
                        style={{ width: `${inferredPct}%`, transformOrigin: 'left' }}
                        className="bg-[#2ECC71]"
                        title={`Inferred: ${stats.inferred_facts}`}
                      />
                    </>
                  )}
                </div>

                {analytics && analytics.top_entities.length > 0 && (
                  <div className="mt-5 border-t border-[#303A70] pt-4">
                    <div className="text-xs font-medium text-[#AEB4D4]">
                      Most Connected Entities in Knowledge Graph
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {analytics.top_entities.slice(0, 6).map((ent) => (
                        <Link
                          key={`${ent.name}-${ent.document_filename}`}
                          to={`/graph?focus=${encodeURIComponent(ent.name)}`}
                          className="inline-flex items-center gap-2 rounded-lg border border-[#303A70] bg-[#141934] px-2.5 py-1.5 text-xs text-[#F0F2FF] hover:border-[#7C83E8]/50 hover:text-[#7C83E8]"
                        >
                          <span>{ent.name}</span>
                          <span className="font-mono text-[11px] text-[#AEB4D4] tabular-nums">
                            {ent.fact_count}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </motion.section>

              <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                    Entity Categories
                  </h2>
                  <Link to="/analytics" className="text-xs font-medium text-[#7C83E8] hover:underline">
                    Full Analytics -&gt;
                  </Link>
                </div>
                <div className="mt-4 space-y-2.5">
                  {(analytics?.entities_by_type || []).slice(0, 5).map((item) => {
                    const max = Math.max(
                      1,
                      ...(analytics?.entities_by_type || []).map((x) => x.count),
                    );
                    const pct = Math.round((item.count / max) * 100);
                    return (
                      <div key={item.entity_type} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="capitalize text-[#CDD2F0]">{item.entity_type}</span>
                          <span className="font-mono text-[#F0F2FF] tabular-nums">{item.count}</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#303A70]">
                          <div
                            style={{ width: `${pct}%` }}
                            className="h-full rounded-full bg-[#7C83E8]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Questions You Can Ask Quick-Launch */}
            <SuggestedQuestions
              limit={6}
              title="Questions You Can Ask"
              subtitle="Verified questions generated across your indexed documents — click any card to inspect the answer"
              onSelectQuestion={(q, item) =>
                navigate(`/qa?docId=${item.document_id}&q=${encodeURIComponent(q)}`)
              }
            />

            {/* Quick Navigation Modules */}
            <section aria-label="Workspace modules">
              <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                Intelligence Workspaces
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    to: '/graph',
                    title: '3D Knowledge Graph',
                    desc: 'Interactive Three.js entity & rule graph with tree and neighborhood explorers.',
                    icon: Box,
                    color: '#7C83E8',
                  },
                  {
                    to: '/upload',
                    title: 'Upload Document',
                    desc: 'Ingest PDF, DOCX, TXT, or pasted prose with live pipeline tracking.',
                    icon: UploadCloud,
                    color: '#60A5FA',
                  },
                  {
                    to: '/inference',
                    title: 'Reasoning Lab',
                    desc: 'Inspect forward chaining, backward proof trees, and worked rule deductions.',
                    icon: GitBranch,
                    color: '#2ECC71',
                  },
                  {
                    to: '/analytics',
                    title: 'Analytics',
                    desc: 'Inspect real Knowledge Base growth, rule firings, and question coverage.',
                    icon: BarChart3,
                    color: '#FB923C',
                  },
                ].map((mod, idx) => {
                  const Icon = mod.icon;
                  return (
                    <motion.div
                      key={mod.to}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.28, delay: 0.12 + idx * 0.05 }}
                      whileHover={{ y: -2 }}
                    >
                      <Link
                        to={mod.to}
                        className="group flex h-full flex-col justify-between rounded-2xl border border-[#303A70] bg-[#1B2045] p-4 transition-colors hover:border-[#7C83E8]/50 hover:bg-[#1B1B20]"
                      >
                        <div>
                          <span
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#303A70] bg-[#1E1E24]"
                            style={{ color: mod.color }}
                          >
                            <Icon className="h-4.5 w-4.5" />
                          </span>
                          <h3 className="mt-3 font-display text-sm font-semibold text-[#F0F2FF]">
                            {mod.title}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#AEB4D4]">
                            {mod.desc}
                          </p>
                        </div>
                        <div className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[#7C83E8] opacity-85 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100">
                          Open <ArrowRight className="h-3.5 w-3.5" />
                        </div>
                      </Link>
                    </motion.div>
                  );
                })}
              </div>
            </section>

            {/* Recent Questions */}
            <section>
              <div className="flex items-center justify-between gap-4">
                <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                  Recent Questions
                </h2>
                <Link
                  to="/qa"
                  className="text-xs font-medium text-[#7C83E8] hover:underline"
                >
                  Open Ask InfoAI
                </Link>
              </div>

              <div className="mt-3">
                {recentQuestions.length === 0 ? (
                  <EmptyState
                    title="No questions asked yet"
                    description="Ask a natural-language question to verify extracted facts and multi-hop rule deductions."
                    actionLabel="Ask InfoAI"
                    onAction={() => navigate('/qa')}
                  />
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-[#303A70] bg-[#1B2045]">
                    {recentQuestions.map((q) => (
                      <div
                        key={q.id}
                        className="flex flex-wrap items-center justify-between gap-4 border-b border-[#222229] px-5 py-4 last:border-b-0 transition-colors hover:bg-[#1C1C21]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <FactBadge origin={q.answer_origin} compact />
                            <span className="font-mono text-xs text-[#AEB4D4]">
                              {q.classified_type}
                            </span>
                            <span className="text-sm font-medium text-[#F0F2FF]">
                              {q.question_text}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#AEB4D4] truncate">
                            {q.answer_text}
                          </p>
                        </div>

                        {q.answer_origin === 'inferred' ? (
                          <Link
                            to={`/inference?questionId=${q.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2ECC71]/35 bg-[#2ECC71]/10 px-3 py-1.5 text-xs font-medium text-[#34D399] hover:bg-[#2ECC71]/20 whitespace-nowrap shrink-0"
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            View Proof
                          </Link>
                        ) : (
                          <Link
                            to="/qa"
                            className="text-xs font-medium text-[#AEB4D4] hover:text-[#F0F2FF] whitespace-nowrap shrink-0"
                          >
                            Inspect in Q&amp;A
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
