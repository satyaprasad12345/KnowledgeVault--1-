import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Send, Trash2 } from 'lucide-react';
import { documentsApi, qaApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import { BrandNavbar } from '../components/BrandNavbar';
import type { AskQuestionResponse, DocumentSummary } from '../types';
import { TopBar } from '../components/TopBar';
import { ChatBubble } from '../components/ChatBubble';
import { SuggestedQuestions } from '../components/SuggestedQuestions';

export default function QAChat() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { addToast } = useAppStore();

  const paramDocId = searchParams.get('docId');
  const paramQuestion = searchParams.get('q');

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [scopeDocId, setScopeDocId] = useState<string>(paramDocId || 'all');
  const [questionInput, setQuestionInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [messages, setMessages] = useState<AskQuestionResponse[]>([]);
  const autoAskedKeyRef = useRef<string | null>(null);

  const loadDocs = useCallback(async () => {
    try {
      const list = await documentsApi.list();
      setDocuments(list);
    } catch {
      // Handled by interceptor
    }
  }, []);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const submitQuestion = useCallback(
    async (text: string, overrideDocId?: string) => {
      const trimmed = text.trim();
      if (trimmed.length < 2) {
        setValidationError('Enter a question (at least 2 characters) before sending.');
        return;
      }
      setValidationError(null);
      setSubmitting(true);

      try {
        const effectiveScope = overrideDocId ?? scopeDocId;
        const docId = effectiveScope === 'all' ? null : Number(effectiveScope);
        const response = await qaApi.ask(trimmed, docId);
        setMessages((prev) => [...prev, response]);
        setQuestionInput('');
      } catch {
        // Interceptor displays toast
      } finally {
        setSubmitting(false);
      }
    },
    [scopeDocId],
  );

  const prevParamDocIdRef = useRef<string | null>(paramDocId);

  // Sync URL docId param only when the query param itself changes, and auto-submit ?q=...
  useEffect(() => {
    if (paramDocId !== prevParamDocIdRef.current) {
      prevParamDocIdRef.current = paramDocId;
      setScopeDocId(paramDocId || 'all');
    }
    if (!paramQuestion) return;
    const key = `${paramDocId || 'all'}::${paramQuestion}`;
    if (autoAskedKeyRef.current === key) return;
    autoAskedKeyRef.current = key;
    submitQuestion(paramQuestion, paramDocId || 'all');
    const next = new URLSearchParams(searchParams);
    next.delete('q');
    setSearchParams(next, { replace: true });
  }, [paramDocId, paramQuestion, searchParams, setSearchParams, submitQuestion]);

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    submitQuestion(questionInput);
  }

  function handleClearConversation() {
    setMessages([]);
    addToast('info', 'Cleared active Q&A conversation.');
  }

  const numericScope = scopeDocId === 'all' ? null : Number(scopeDocId);

  return (
    <div className="flex min-h-screen flex-col">
      <div className="px-6 pt-6">
        <BrandNavbar maxWidthClass="max-w-5xl" />
      </div>
      <TopBar
        title="Ask InfoAI"
        subtitle="Deterministic question answering with extracted citations and backward-chaining proof traces"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Document scope"
              value={scopeDocId}
              onChange={(e) => {
                const nextVal = e.target.value;
                setScopeDocId(nextVal);
                const next = new URLSearchParams(searchParams);
                if (nextVal === 'all') next.delete('docId');
                else next.set('docId', nextVal);
                prevParamDocIdRef.current = nextVal === 'all' ? null : nextVal;
                setSearchParams(next, { replace: true });
              }}
              className="rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs font-medium text-[#F0F2FF] focus:border-[#7C83E8] focus:outline-none"
            >
              <option value="all">All Documents</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.filename}
                </option>
              ))}
            </select>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearConversation}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#303A70] bg-[#1B2045] px-3 py-2 text-xs font-medium text-[#AEB4D4] transition-colors hover:border-[#7C83E8]/60 hover:bg-[#252B5A] hover:text-[#F0F2FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Thread
              </button>
            )}
          </div>
        }
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-between gap-6 p-6 pb-8">
        <div className="space-y-6 pb-4">
          {/* Dynamic Rule-Based Suggested Questions */}
          <SuggestedQuestions
            documentId={numericScope}
            disabled={submitting}
            onSelectQuestion={(q) => submitQuestion(q)}
          />

          {/* Conversation Thread */}
          {messages.length === 0 ? (
            <div className="h-0" aria-hidden="true" />
          ) : (
            <div className="space-y-6 pb-6">
              {messages.map((m) => (
                <ChatBubble
                  key={m.question_id}
                  item={m}
                  onInspectTrace={(qid) => navigate(`/inference?questionId=${qid}`)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Bottom Question Form Dock */}
        <div className="sticky bottom-0 z-10 -mx-2 bg-[#11152F]/95 px-2 pt-2 pb-4 backdrop-blur-sm">
          <form
            onSubmit={handleFormSubmit}
            className="animated-gradient-border rounded-2xl border border-[#303A70] bg-[#1B2045] p-3 transition-colors hover:border-[#7C83E8]/60 focus-within:border-[#7C83E8]/70"
          >
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={questionInput}
                onChange={(e) => {
                  setQuestionInput(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="Ask a question (e.g., Is Eiffel Tower located in Europe?)"
                aria-label="Ask a question"
                className="flex-1 bg-transparent px-3 py-2 text-sm text-[#F0F2FF] placeholder-[#AEB4D4] focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl border border-[#7C83E8] bg-[#7C83E8] px-4 py-2.5 text-xs font-semibold text-[#11152F] transition-colors hover:border-[#C7CCFF] hover:bg-[#9DA5FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C7CCFF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Reasoning...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Ask Question
                  </>
                )}
              </button>
            </div>
            {validationError && (
              <p role="alert" className="mt-2 px-3 text-xs text-red-400">
                {validationError}
              </p>
            )}
          </form>
        </div>
      </main>
    </div>
  );
}
