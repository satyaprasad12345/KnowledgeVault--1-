import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Search } from 'lucide-react';
import { documentsApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import type { DocumentSummary } from '../types';
import { TopBar } from '../components/TopBar';
import { DocumentCard } from '../components/DocumentCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';

type SortOption = 'newest' | 'facts' | 'name';

export default function DocumentLibrary() {
  const navigate = useNavigate();
  const { addToast } = useAppStore();
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [search, setSearch] = useState('');
  const [fileTypeFilter, setFileTypeFilter] = useState<'all' | 'pdf' | 'docx' | 'txt'>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await documentsApi.list();
      setDocuments(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await documentsApi.remove(confirmDelete.id);
      addToast('success', `Deleted "${confirmDelete.filename}" and all associated facts.`);
      setConfirmDelete(null);
      await loadDocuments();
    } catch {
      // Toast handled by interceptor
    } finally {
      setDeleting(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return documents
      .filter((d) => {
        if (fileTypeFilter !== 'all' && d.file_type !== fileTypeFilter) return false;
        if (q && !d.filename.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'facts') return b.fact_count - a.fact_count;
        if (sortBy === 'name') return a.filename.localeCompare(b.filename);
        return b.id - a.id;
      });
  }, [documents, search, fileTypeFilter, sortBy]);

  return (
    <div className="min-h-screen">
      <TopBar
        title="Document Library"
        subtitle="Manage ingested documents, explore 3D graphs per document, or inspect annotated source text"
        primaryCtaLabel="Upload Document"
        primaryCtaTo="/upload"
      />

      <main className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#AEB4D4]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter documents by filename..."
                aria-label="Filter documents"
                className="w-full rounded-xl border border-[#303A70] bg-[#1B2045] py-2 pl-10 pr-4 text-sm text-[#F0F2FF] placeholder-[#AEB4D4] focus:border-[#7C83E8] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by file type"
              value={fileTypeFilter}
              onChange={(e) => setFileTypeFilter(e.target.value as 'all' | 'pdf' | 'docx' | 'txt')}
              className="rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              <option value="all">All Formats</option>
              <option value="pdf">PDF</option>
              <option value="docx">DOCX</option>
              <option value="txt">TXT</option>
            </select>

            <select
              aria-label="Sort documents"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              <option value="newest">Newest First</option>
              <option value="facts">Most Facts</option>
              <option value="name">Filename A–Z</option>
            </select>
          </div>

          <span className="text-xs text-[#AEB4D4] tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'document' : 'documents'}
          </span>
        </div>

        {loading ? (
          <LoadingSkeleton rows={6} variant="cards" />
        ) : error ? (
          <div className="rounded-xl border border-red-500/35 bg-[#202654] p-6 text-sm text-red-400">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadDocuments}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#252B5A] px-3.5 py-2 text-xs font-medium text-[#F0F2FF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No documents match your filter"
            description="Upload a PDF, DOCX, or TXT file or reset filters to view all indexed documents."
            actionLabel="Upload Document"
            onAction={() => navigate('/upload')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((doc) => (
              <DocumentCard
                key={doc.id}
                doc={doc}
                onOpen={(id) => navigate(`/viewer/${id}`)}
                onDelete={(d) => setConfirmDelete(d)}
              />
            ))}
          </div>
        )}
      </main>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#303A70] bg-[#202654] p-6">
            <h2
              id="delete-dialog-title"
              className="font-display text-lg font-semibold text-[#F0F2FF]"
            >
              Delete &ldquo;{confirmDelete.filename}&rdquo;?
            </h2>
            <p className="mt-2 text-sm text-[#AEB4D4]">
              This permanently deletes the document along with its{' '}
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
                {deleting ? 'Deleting...' : 'Delete Document'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
