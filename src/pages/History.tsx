import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Box,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  History as HistoryIcon,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { documentsApi, qaApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import type { DocumentSummary, QuestionHistoryItem } from '../types';
import { TopBar } from '../components/TopBar';
import { FactBadge } from '../components/FactBadge';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

type HistoryTab = 'documents' | 'questions';
type SourceScope = 'all' | 'uploaded' | 'sample';

function isSeededSample(doc: DocumentSummary): boolean {
  return /(?:^|[\\/])seed_/.test(doc.raw_text_path || '');
}

function formatUploadTimestamp(iso: string): { dateLabel: string; timeLabel: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { dateLabel: iso, timeLabel: '' };
  }
  return {
    dateLabel: parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    timeLabel: parsed.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export default function History() {
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const [activeTab, setActiveTab] = useState<HistoryTab>('documents');
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [qaHistory, setQaHistory] = useState<QuestionHistoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | 'pdf' | 'docx' | 'txt'>('all');
  const [sourceScope, setSourceScope] = useState<SourceScope>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [docs, qas] = await Promise.all([documentsApi.list(), qaApi.history()]);
      setDocuments(docs);
      setQaHistory(qas);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load upload history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await documentsApi.remove(confirmDelete.id);
      addToast('success', `Deleted "${confirmDelete.filename}" from InfoAI history.`);
      setConfirmDelete(null);
      await loadHistory();
    } catch {
      // Toast handled by API interceptor
    } finally {
      setDeleting(false);
    }
  }

  const filteredDocuments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents
      .filter((doc) => {
        if (formatFilter !== 'all' && doc.file_type !== formatFilter) return false;
        if (sourceScope === 'uploaded' && isSeededSample(doc)) return false;
        if (sourceScope === 'sample' && !isSeededSample(doc)) return false;
        if (q && !doc.filename.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.upload_date).getTime() - new Date(a.upload_date).getTime());
  }, [documents, search, formatFilter, sourceScope]);

  const userUploadedCount = useMemo(
    () => documents.filter((d) => !isSeededSample(d)).length,
    [documents],
  );

  const filteredQuestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return qaHistory;
    return qaHistory.filter(
      (item) =>
        item.question_text.toLowerCase().includes(q) ||
        item.answer_text.toLowerCase().includes(q),
    );
  }, [qaHistory, search]);

  return (
    <div className="min-h-screen">
      <TopBar
        title="Upload & Activity History"
        subtitle="Persistent archive of every uploaded document with original upload timestamps, full inspection, and deletion controls"
        primaryCtaLabel="Upload Document"
        primaryCtaTo="/upload"
      />

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        {/* Top Summary Strip */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
            <div className="text-xs text-[#AEB4D4]">Total Stored Documents</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#F0F2FF] tabular-nums">
              {documents.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#7A7A86] tabular-nums">
              {userUploadedCount} user-uploaded · {documents.length - userUploadedCount} sample fixtures
            </div>
          </div>

          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
            <div className="text-xs text-[#AEB4D4]">Indexed Knowledge Preserved</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#7C83E8] tabular-nums">
              {documents.reduce((acc, d) => acc + d.fact_count, 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-[#7A7A86] tabular-nums">
              Stored permanently in SQLite until deleted
            </div>
          </div>

          <div className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
            <div className="text-xs text-[#AEB4D4]">Questions Logged</div>
            <div className="mt-1 font-display text-2xl font-bold text-[#34D399] tabular-nums">
              {qaHistory.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#7A7A86]">
              Traceable Q&amp;A audit records
            </div>
          </div>
        </section>

        {/* Tabs & Filter Toolbar */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#303A70] bg-[#1B2045] p-4">
          <div
            role="tablist"
            aria-label="History view sections"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#303A70] bg-[#141934] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'documents'}
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'documents'
                  ? 'bg-[#7C83E8] text-[#11152F]'
                  : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
              }`}
            >
              <HistoryIcon className="h-3.5 w-3.5" />
              Uploaded Documents ({documents.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'questions'}
              onClick={() => setActiveTab('questions')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'questions'
                  ? 'bg-[#7C83E8] text-[#11152F]'
                  : 'text-[#AEB4D4] hover:text-[#F0F2FF]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Question History ({qaHistory.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#AEB4D4]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeTab === 'documents'
                    ? 'Search document history...'
                    : 'Search question history...'
                }
                aria-label="Search history"
                className="w-56 rounded-xl border border-[#303A70] bg-[#141934] py-1.5 pl-8 pr-3 text-xs text-[#F0F2FF] placeholder-[#9AA3CA] focus:border-[#7C83E8] focus:outline-none"
              />
            </div>

            {activeTab === 'documents' && (
              <>
                <select
                  aria-label="Filter history by source"
                  value={sourceScope}
                  onChange={(e) => setSourceScope(e.target.value as SourceScope)}
                  className="rounded-xl border border-[#303A70] bg-[#141934] px-3 py-1.5 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                >
                  <option value="all">All Stored Docs</option>
                  <option value="uploaded">My Uploads Only</option>
                  <option value="sample">Sample Fixtures</option>
                </select>

                <select
                  aria-label="Filter history by format"
                  value={formatFilter}
                  onChange={(e) =>
                    setFormatFilter(e.target.value as 'all' | 'pdf' | 'docx' | 'txt')
                  }
                  className="rounded-xl border border-[#303A70] bg-[#141934] px-3 py-1.5 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
                >
                  <option value="all">All Formats</option>
                  <option value="pdf">PDF</option>
                  <option value="docx">DOCX</option>
                  <option value="txt">TXT</option>
                </select>
              </>
            )}
          </div>
        </section>

        {loading ? (
          <LoadingSkeleton rows={5} variant="table" />
        ) : error ? (
          <div className="rounded-2xl border border-red-500/35 bg-[#1B2045] p-6 text-sm text-red-400">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadHistory}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#252B5A] px-3.5 py-2 text-xs font-medium text-[#F0F2FF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : activeTab === 'documents' ? (
          filteredDocuments.length === 0 ? (
            <EmptyState
              title="No documents in this history view"
              description="Upload a PDF, DOCX, or TXT document or switch your filter to see previously stored documents."
              actionLabel="Upload Document"
              onAction={() => navigate('/upload')}
            />
          ) : (
            <div className="space-y-3" data-testid="document-history-list">
              {filteredDocuments.map((doc) => {
                const { dateLabel, timeLabel } = formatUploadTimestamp(doc.upload_date);
                const seeded = isSeededSample(doc);

                return (
                  <article
                    key={doc.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 transition-colors hover:border-[#46518A] md:flex-row md:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-[#7C83E8]" />
                        <h2 className="font-display text-base font-semibold text-[#F0F2FF] break-all">
                          {doc.filename}
                        </h2>
                        <span className="rounded-md border border-[#303A70] bg-[#141934] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#7C83E8]">
                          {doc.file_type}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                            seeded
                              ? 'bg-[#252B5A] text-[#AEB4D4]'
                              : 'bg-[#2ECC71]/15 text-[#34D399]'
                          }`}
                        >
                          {seeded ? 'Sample Fixture' : 'Uploaded Document'}
                        </span>
                        {doc.status === 'ready' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#34D399]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Ready
                          </span>
                        ) : doc.status === 'processing' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#7C83E8]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Processing
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-red-400">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Error
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#AEB4D4] tabular-nums">
                        <span className="inline-flex items-center gap-1.5 text-[#CDD2F0]">
                          <Calendar className="h-3.5 w-3.5 text-[#7C83E8]" />
                          Uploaded: {dateLabel}
                          {timeLabel ? ` at ${timeLabel}` : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {doc.page_count} {doc.page_count === 1 ? 'page' : 'pages'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{doc.entity_count} entities</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#7C83E8]">{doc.extracted_fact_count} extracted</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#34D399]">{doc.inferred_fact_count} inferred</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/viewer/${doc.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C83E8] px-3.5 py-2 text-xs font-semibold text-[#11152F] transition-colors hover:bg-[#9DA5FF] whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View Document
                      </button>

                      <Link
                        to={`/graph?doc=${doc.id}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 text-xs font-medium text-[#F0F2FF] hover:border-[#7C83E8]/50 hover:text-[#7C83E8] whitespace-nowrap"
                      >
                        <Box className="h-3.5 w-3.5" />
                        Graph
                      </Link>

                      <Link
                        to={`/qa?docId=${doc.id}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 text-xs font-medium text-[#F0F2FF] hover:border-[#2ECC71]/50 hover:text-[#34D399] whitespace-nowrap"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Ask
                      </Link>

                      <button
                        type="button"
                        onClick={() => setConfirmDelete(doc)}
                        aria-label={`Delete ${doc.filename}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-400 transition-colors hover:bg-red-500/20 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Document
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : filteredQuestions.length === 0 ? (
          <EmptyState
            title="No questions recorded yet"
            description="Ask a question against any stored document to log an auditable answer and proof trace."
            actionLabel="Ask InfoAI"
            onAction={() => navigate('/qa')}
          />
        ) : (
          <div className="space-y-3" data-testid="question-history-list">
            {filteredQuestions.map((item) => {
              const { dateLabel, timeLabel } = formatUploadTimestamp(item.created_at);
              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#303A70] bg-[#1B2045] p-5 md:flex-row md:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <FactBadge
                        origin={item.answer_origin}
                        resolutionStep={item.resolution_step}
                        compact
                      />
                      <span className="font-mono text-[11px] uppercase text-[#AEB4D4]">
                        {item.classified_type}
                      </span>
                      <span aria-hidden="true" className="text-[#52525B]">·</span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#AEB4D4] tabular-nums">
                        <Clock className="h-3 w-3" />
                        {dateLabel}
                        {timeLabel ? ` at ${timeLabel}` : ''}
                      </span>
                    </div>
                    <h2 className="text-sm font-semibold text-[#F0F2FF]">{item.question_text}</h2>
                    <p className="text-xs text-[#CDD2F0] line-clamp-2">{item.answer_text}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={`/qa?q=${encodeURIComponent(item.question_text)}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#141934] px-3 py-2 text-xs font-medium text-[#F0F2FF] hover:border-[#7C83E8]/50 hover:text-[#7C83E8] whitespace-nowrap"
                    >
                      <UploadCloud className="h-3.5 w-3.5" />
                      Ask Again
                    </Link>
                    {item.answer_origin === 'inferred' && (
                      <Link
                        to={`/inference?questionId=${item.id}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#252B5A] px-3 py-2 text-xs font-medium text-[#34D399] hover:bg-[#343C78] whitespace-nowrap"
                      >
                        Inspect Proof
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Delete Confirmation Dialog */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#303A70] bg-[#202654] p-6">
            <h2
              id="history-delete-title"
              className="font-display text-lg font-semibold text-[#F0F2FF]"
            >
              Delete &ldquo;{confirmDelete.filename}&rdquo;?
            </h2>
            <p className="mt-2 text-sm text-[#AEB4D4]">
              This will permanently remove this document from History along with its{' '}
              <span className="font-mono text-[#F0F2FF]">{confirmDelete.fact_count}</span>{' '}
              extracted and inferred facts, entities, and keyword index entries.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
                className="rounded-xl border border-[#303A70] bg-[#252B5A] px-4 py-2 text-xs font-semibold text-[#F0F2FF] hover:bg-[#2C2C2C]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="rounded-xl bg-red-500 px-4 py-2 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
