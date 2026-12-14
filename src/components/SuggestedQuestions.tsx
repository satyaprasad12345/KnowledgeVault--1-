import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, HelpCircle, RefreshCw } from 'lucide-react';
import { documentsApi, qaApi } from '../api/client';
import type { SuggestedQuestionItem } from '../types';

interface SuggestedQuestionsProps {
  documentId?: number | null;
  initialQuestions?: SuggestedQuestionItem[];
  onSelectQuestion: (question: string, item: SuggestedQuestionItem) => void;
  title?: string;
  subtitle?: string;
  limit?: number;
  disabled?: boolean;
  compact?: boolean;
}

export function SuggestedQuestions({
  documentId = null,
  initialQuestions,
  onSelectQuestion,
  title = 'Questions You Can Ask',
  subtitle = 'Rule-grounded questions verified answerable against the current Knowledge Base',
  limit = 10,
  disabled = false,
  compact = false,
}: SuggestedQuestionsProps) {
  const [questions, setQuestions] = useState<SuggestedQuestionItem[]>(initialQuestions || []);
  const [loading, setLoading] = useState(!initialQuestions);
  const [refreshing, setRefreshing] = useState(false);
  const [originFilter, setOriginFilter] = useState<'all' | 'extracted' | 'inferred'>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');

  useEffect(() => {
    if (initialQuestions) {
      setQuestions(initialQuestions);
      setLoading(false);
    }
  }, [initialQuestions]);

  const loadSuggestions = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const items = documentId
          ? await documentsApi.getSuggestions(documentId, refresh)
          : await qaApi.getSuggestions({ documentId: null, refresh, limit });
        setQuestions(items || []);
      } catch {
        // Keep existing state; error interceptor handles toast
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [documentId, limit],
  );

  useEffect(() => {
    if (initialQuestions && initialQuestions.length > 0) return;
    loadSuggestions(false);
  }, [documentId, initialQuestions, loadSuggestions]);

  const topics = useMemo(() => {
    const unique = new Set<string>();
    for (const q of questions) {
      if (q.topic_entity) unique.add(q.topic_entity);
    }
    return Array.from(unique).slice(0, 8);
  }, [questions]);

  const filtered = useMemo(() => {
    return questions.filter((q) => {
      if (originFilter !== 'all' && q.origin !== originFilter) return false;
      if (topicFilter !== 'all' && q.topic_entity !== topicFilter) return false;
      return true;
    });
  }, [questions, originFilter, topicFilter]);

  return (
    <section
      aria-label="Questions You Can Ask"
      className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[#7C83E8]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-[#F0F2FF]">{title}</h2>
            <span className="font-mono text-xs text-[#AEB4D4] tabular-nums">
              {filtered.length}
            </span>
          </div>
          {!compact && <p className="mt-0.5 text-xs text-[#AEB4D4]">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#303A70] bg-[#141934] p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'extracted', label: 'Direct' },
                { id: 'inferred', label: 'Inferred' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOriginFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  originFilter === opt.id
                    ? 'bg-[#7C83E8] text-[#11152F]'
                    : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {topics.length > 1 && (
            <select
              aria-label="Filter suggested questions by topic"
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="rounded-lg border border-[#303A70] bg-[#141934] px-2.5 py-1 text-[11px] text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              <option value="all">All Topics</option>
              {topics.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => loadSuggestions(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#303A70] bg-[#252B5A] px-2.5 py-1 text-[11px] font-medium text-[#F0F2FF] transition-colors hover:bg-[#343C78] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse rounded-xl border border-[#24242B] bg-[#141934]"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="mt-4 text-xs text-[#AEB4D4]">
          No suggested questions match the current filter. Upload or select a document with extracted facts, or click Refresh.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {filtered.map((item) => (
            <button
              key={`${item.id}-${item.question_text}`}
              type="button"
              disabled={disabled}
              onClick={() => onSelectQuestion(item.question_text, item)}
              className="group flex items-start justify-between gap-3 rounded-xl border border-[#282830] bg-[#141934] px-3.5 py-3 text-left transition-colors hover:border-[#7C83E8]/55 hover:bg-[#19191F] disabled:opacity-50"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#F0F2FF] group-hover:text-[#7C83E8]">
                  {item.question_text}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#AEB4D4]">
                  <span
                    className={
                      item.origin === 'inferred' ? 'font-mono text-[#34D399]' : 'font-mono text-[#7C83E8]'
                    }
                  >
                    {item.origin === 'inferred' ? 'Inferred' : 'Direct'}
                  </span>
                  {item.topic_entity && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.topic_entity}</span>
                    </>
                  )}
                  {item.document_filename && !documentId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate text-[#9AA3CA]">{item.document_filename}</span>
                    </>
                  )}
                </div>
              </div>
              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9AA3CA] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#7C83E8]" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
