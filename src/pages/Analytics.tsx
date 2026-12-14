import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Box,
  CheckCircle2,
  Database,
  Files,
  GitBranch,
  HelpCircle,
  RefreshCw,
} from 'lucide-react';
import { kbApi } from '../api/client';
import type { AnalyticsDataResponse } from '../types';
import { TopBar } from '../components/TopBar';
import { StatTile } from '../components/StatTile';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

export default function Analytics() {
  const [data, setData] = useState<AnalyticsDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await kbApi.getAnalytics();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const maxPredicateTotal = data
    ? Math.max(1, ...data.predicates_distribution.map((p) => p.total))
    : 1;
  const maxEntityCount = data
    ? Math.max(1, ...data.entities_by_type.map((e) => e.count))
    : 1;
  const maxQuestionDay = data
    ? Math.max(1, ...data.questions_over_time.map((q) => q.count))
    : 1;

  return (
    <div className="min-h-screen">
      <TopBar
        title="Knowledge Analytics"
        subtitle="Real-time metrics computed directly from SQLite documents, facts, rules, and Q&A logs"
        primaryCtaLabel="Explore 3D Graph"
        primaryCtaTo="/graph"
      />

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        {loading ? (
          <LoadingSkeleton rows={5} variant="stats" />
        ) : error ? (
          <div className="rounded-2xl border border-red-500/35 bg-[#1B2045] p-6 text-sm text-red-400">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadAnalytics}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#252B5A] px-3.5 py-2 text-xs font-medium text-[#F0F2FF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : !data ? (
          <EmptyState
            title="No analytics available"
            description="Upload at least one document to generate Knowledge Base analytics."
          />
        ) : (
          <>
            {/* Summary KPI Grid */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile
                index={0}
                label="Indexed Documents"
                value={data.summary.documents_count}
                detail={`${data.summary.entities_count} extracted entities`}
                icon={<Files className="h-4 w-4" />}
              />
              <StatTile
                index={1}
                label="Total Stored Facts"
                value={data.summary.total_facts}
                detail={`${data.summary.extracted_facts} extracted · ${data.summary.inferred_facts} inferred`}
                accent="yellow"
                icon={<Database className="h-4 w-4" />}
              />
              <StatTile
                index={2}
                label="Suggested Questions"
                value={data.summary.suggestions_count}
                detail="Verified deterministic prompts"
                accent="green"
                icon={<HelpCircle className="h-4 w-4" />}
              />
              <StatTile
                index={3}
                label="Answerable Rate"
                value={data.summary.answerable_rate}
                detail={`${data.summary.questions_count} total queries logged (%)`}
                icon={<CheckCircle2 className="h-4 w-4" />}
              />
            </section>

            {/* Predicate Distribution + Entity Breakdown */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 lg:col-span-7">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                      Relationship Predicate Distribution
                    </h2>
                    <p className="mt-0.5 text-xs text-[#AEB4D4]">
                      Extracted assertions (gold) vs forward-chained deductions (green)
                    </p>
                  </div>
                  <BarChart3 className="h-4 w-4 text-[#7C83E8]" />
                </div>

                {data.predicates_distribution.length === 0 ? (
                  <p className="mt-4 text-xs text-[#AEB4D4]">No facts stored yet.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {data.predicates_distribution.map((row) => {
                      const extW = Math.round((row.extracted / maxPredicateTotal) * 100);
                      const infW = Math.round((row.inferred / maxPredicateTotal) * 100);
                      return (
                        <div key={row.predicate} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#F0F2FF]">{row.predicate}</span>
                            <span className="font-mono text-[#AEB4D4] tabular-nums">
                              {row.extracted} ext · {row.inferred} inf ({row.total})
                            </span>
                          </div>
                          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#303A70]">
                            {extW > 0 && (
                              <div style={{ width: `${extW}%` }} className="bg-[#7C83E8]" />
                            )}
                            {infW > 0 && (
                              <div style={{ width: `${infW}%` }} className="bg-[#2ECC71]" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-5 lg:col-span-5">
                <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
                  <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                    Entity Types &amp; Formats
                  </h2>
                  <div className="mt-4 space-y-2.5">
                    {data.entities_by_type.map((ent) => {
                      const pct = Math.round((ent.count / maxEntityCount) * 100);
                      return (
                        <div key={ent.entity_type} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="capitalize text-[#CDD2F0]">{ent.entity_type}</span>
                            <span className="font-mono text-[#F0F2FF] tabular-nums">
                              {ent.count}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#303A70]">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-[#60A5FA]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {data.documents_by_type.length > 0 && (
                    <div className="mt-5 border-t border-[#303A70] pt-4">
                      <div className="text-xs font-medium text-[#AEB4D4]">Documents by Format</div>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs font-mono tabular-nums">
                        {data.documents_by_type.map((d) => (
                          <span key={d.file_type} className="text-[#7C83E8] uppercase">
                            {d.file_type}: <span className="text-[#F0F2FF]">{d.count}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
                  <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                    Questions Over Time
                  </h2>
                  {data.questions_over_time.length === 0 ? (
                    <p className="mt-3 text-xs text-[#AEB4D4]">No questions logged yet.</p>
                  ) : (
                    <div className="mt-4 flex items-end gap-2 h-28">
                      {data.questions_over_time.map((day) => {
                        const hPct = Math.max(12, Math.round((day.count / maxQuestionDay) * 100));
                        return (
                          <div
                            key={day.date}
                            className="flex flex-1 flex-col items-center justify-end gap-1 h-full"
                            title={`${day.date}: ${day.count} questions (${day.extracted} extracted, ${day.inferred} inferred)`}
                          >
                            <span className="font-mono text-[10px] text-[#AEB4D4] tabular-nums">
                              {day.count}
                            </span>
                            <div
                              style={{ height: `${hPct}%` }}
                              className="w-full max-w-[32px] rounded-t-md bg-[#7C83E8]"
                            />
                            <span className="font-mono text-[10px] text-[#7A7A86]">
                              {day.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Most Connected Entities + Top Firing Rules */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                    Top Connected Entities
                  </h2>
                  <Box className="h-4 w-4 text-[#7C83E8]" />
                </div>
                <div className="mt-4 space-y-2">
                  {data.top_entities.map((ent, idx) => (
                    <Link
                      key={`${ent.name}-${idx}`}
                      to={`/graph?focus=${encodeURIComponent(ent.name)}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#24242B] bg-[#141934] px-3.5 py-2.5 text-xs transition-colors hover:border-[#7C83E8]/50"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[#F0F2FF]">{ent.name}</span>
                        <span className="ml-2 font-mono uppercase text-[#AEB4D4]">
                          {ent.entity_type}
                        </span>
                      </div>
                      <span className="font-mono text-[#7C83E8] tabular-nums shrink-0">
                        {ent.fact_count} facts
                      </span>
                    </Link>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                    Production Rule Activity
                  </h2>
                  <GitBranch className="h-4 w-4 text-[#2ECC71]" />
                </div>
                <div className="mt-4 space-y-2">
                  {data.top_rules.map((rule) => (
                    <div
                      key={rule.name}
                      className="rounded-xl border border-[#24242B] bg-[#141934] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#34D399]">
                          {rule.name}
                        </span>
                        <span className="font-mono text-[#F0F2FF] tabular-nums">
                          {rule.firings} firings
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#AEB4D4]">{rule.description}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Recent Activity Timeline */}
            <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#7C83E8]" />
                <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                  Recent System Activity
                </h2>
              </div>
              <div className="mt-4 divide-y divide-[#222229]">
                {data.recent_activity.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[#F0F2FF]">{item.title}</span>
                      <span className="ml-2 text-[#AEB4D4]">· {item.detail}</span>
                    </div>
                    <span className="font-mono text-[11px] text-[#9AA3CA] tabular-nums">
                      {new Date(item.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
