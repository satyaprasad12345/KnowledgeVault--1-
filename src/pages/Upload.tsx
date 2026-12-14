import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Box,
  CheckCircle2,
  FileText,
  FolderOpen,
  Loader2,
  Type,
  UploadCloud,
  Zap,
} from 'lucide-react';
import { documentsApi } from '../api/client';
import { useAppStore } from '../store/AppContext';
import { BrandNavbar } from '../components/BrandNavbar';
import type {
  DocumentSummary,
  IngestionStageKey,
  SuggestedQuestionItem,
} from '../types';
import { SuggestedQuestions } from '../components/SuggestedQuestions';

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt'];
const MAX_BYTES = 20 * 1024 * 1024;

type IngestionMode = 'file' | 'paste';

const PIPELINE_STEPS: { key: IngestionStageKey; label: string }[] = [
  { key: 'received', label: 'Document Received' },
  { key: 'text_extraction', label: 'Text Extraction' },
  { key: 'fact_identification', label: 'Fact Identification' },
  { key: 'entity_identification', label: 'Entity Identification' },
  { key: 'relationship_construction', label: 'Relationship Graph' },
  { key: 'kb_storage', label: 'KB Storage' },
  { key: 'question_suggestion_generation', label: 'Question Suggestions' },
  { key: 'ready', label: 'Ready' },
];

const QUICK_SAMPLE_STUDENT = `Ravi is a student.
Ravi studies Artificial Intelligence.
Ravi attends ABC University.
ABC University is located in Bangalore.
Ravi is in his second year.`;

const QUICK_SAMPLE_ADA = `Ada Lovelace is a mathematician.
Ada Lovelace was born in 1815 in London.
London is the capital of the United Kingdom.
The United Kingdom is located in Europe.
Ada Lovelace invented the first computer algorithm.`;

function makeJobId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kv_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export default function Upload() {
  const navigate = useNavigate();
  const { addToast } = useAppStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<IngestionMode>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<'idle' | IngestionStageKey>('idle');
  const [stageMessage, setStageMessage] = useState('');
  const [completedStages, setCompletedStages] = useState<IngestionStageKey[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [resultDoc, setResultDoc] = useState<DocumentSummary | null>(null);
  const [suggestedQuestions, setSuggestedQuestions] = useState<SuggestedQuestionItem[]>([]);
  const [forwardStats, setForwardStats] = useState<{
    passes: number;
    inferred_count: number;
    fixpoint_reached: boolean;
  } | null>(null);

  function stopPolling() {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }

  useEffect(() => stopPolling, []);

  function startJobPolling(jobId: string) {
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const status = await documentsApi.getJobStatus(jobId);
        if (!status) return;
        setStage(status.stage);
        setProgress((prev) => Math.max(prev, status.progress));
        setStageMessage(status.message);
        setCompletedStages(status.completed_stages || []);
        if (status.stage === 'ready' || status.stage === 'error') {
          stopPolling();
        }
      } catch {
        // The upload request may still be reaching the server.
      }
    }, 180);
  }

  function validateAndSelectFile(file: File | null) {
    setValidationError(null);
    setResultDoc(null);
    setSuggestedQuestions([]);
    setForwardStats(null);
    setStage('idle');
    setCompletedStages([]);
    setStageMessage('');

    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lower = file.name.toLowerCase();
    const validExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!validExt) {
      setValidationError('Unsupported file format. Select a PDF, DOCX, or TXT file.');
      setSelectedFile(null);
      return;
    }

    if (file.size > MAX_BYTES) {
      setValidationError('File exceeds the 20 MB maximum size limit.');
      setSelectedFile(null);
      return;
    }

    if (file.size === 0) {
      setValidationError('File is empty (0 bytes).');
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  }

  async function handleUpload() {
    if (!selectedFile) {
      setValidationError('Please select a PDF, DOCX, or TXT file before uploading.');
      return;
    }

    const jobId = makeJobId();
    setValidationError(null);
    setResultDoc(null);
    setSuggestedQuestions([]);
    setProgress(5);
    setStage('received');
    setStageMessage('Uploading document to InfoAI...');
    setCompletedStages([]);
    startJobPolling(jobId);

    try {
      const response = await documentsApi.upload(
        selectedFile,
        (pct) => setProgress((prev) => Math.max(prev, Math.min(20, Math.round(pct * 0.2)))),
        jobId,
      );
      stopPolling();
      setProgress(100);
      setStage('ready');
      setCompletedStages(PIPELINE_STEPS.map((s) => s.key));
      setStageMessage('Document indexed and verified question suggestions ready.');
      setResultDoc(response.document);
      setForwardStats(response.forward_chaining);
      setSuggestedQuestions(response.suggested_questions || []);
      addToast(
        'success',
        `Ingested ${response.document.filename}: ${response.document.extracted_fact_count} extracted, ${response.document.inferred_fact_count} inferred facts.`,
      );
    } catch (err) {
      stopPolling();
      setStage('error');
      setValidationError(err instanceof Error ? err.message : 'Document ingestion failed.');
    }
  }

  async function handlePasteIngest() {
    const cleanTitle = pasteTitle.trim();
    const cleanText = pasteText.trim();

    if (!cleanTitle) {
      setValidationError('Enter a document title before ingesting text.');
      return;
    }
    if (cleanText.length < 5) {
      setValidationError('Enter at least one declarative sentence to extract facts.');
      return;
    }

    const jobId = makeJobId();
    setValidationError(null);
    setResultDoc(null);
    setSuggestedQuestions([]);
    setProgress(8);
    setStage('received');
    setStageMessage('Submitting declarative sentences to pipeline...');
    setCompletedStages([]);
    startJobPolling(jobId);

    try {
      const response = await documentsApi.ingestText(
        { title: cleanTitle, text: cleanText },
        jobId,
      );
      stopPolling();
      setProgress(100);
      setStage('ready');
      setCompletedStages(PIPELINE_STEPS.map((s) => s.key));
      setStageMessage('Document indexed and verified question suggestions ready.');
      setResultDoc(response.document);
      setForwardStats(response.forward_chaining);
      setSuggestedQuestions(response.suggested_questions || []);
      addToast(
        'success',
        `Ingested ${response.document.filename}: ${response.document.extracted_fact_count} extracted, ${response.document.inferred_fact_count} inferred facts.`,
      );
    } catch (err) {
      stopPolling();
      setStage('error');
      setValidationError(err instanceof Error ? err.message : 'Text ingestion failed.');
    }
  }

  const activeStageIdx = PIPELINE_STEPS.findIndex((s) => s.key === stage);
  const busy = stage !== 'idle' && stage !== 'ready' && stage !== 'error';

  return (
    <div className="min-h-screen px-6 py-6 text-[#F0F2FF] sm:px-10 lg:px-14">
      <BrandNavbar />
      <main className="mx-auto w-full max-w-[1440px]">
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[22px] border border-[#39458A] bg-gradient-to-r from-[#252C62] via-[#343B72] to-[#242B5C] px-9 py-9 shadow-[0_16px_40px_rgba(5,8,30,0.12)]"
        >
          <h1 className="mx-auto max-w-3xl text-center font-display text-3xl font-bold leading-tight tracking-tight text-[#ECEEFF] sm:text-[32px]">
            Your documents. Your questions. Instant insights.
          </h1>
          <p className="mt-5 text-center text-[15px] text-[#C4C8EA]">
            Upload a PDF, Word document, or image, ask questions, summarize, and extract key information.
          </p>
          <button
            type="button"
            onClick={() => navigate('/qa')}
            className="mx-auto mt-7 flex w-fit items-center gap-2 rounded-full border border-[#7883D7]/70 bg-[#6E78C4]/20 px-4 py-2 text-sm font-semibold text-[#C7CCFF] transition-colors hover:border-[#AAB1FF] hover:bg-[#6E78C4]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF]"
          >
            <Zap className="h-4 w-4 fill-current" />
            AI Analysis
          </button>
        </motion.section>

        <div className="mt-12 w-full">
          <section>
            <h2 className="flex items-center justify-center gap-3 text-center font-display text-2xl font-bold">
              <FolderOpen className="h-7 w-7 text-[#E5C24A]" />
              Upload your document
            </h2>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                validateAndSelectFile(event.dataTransfer.files?.[0] || null);
              }}
              className={`animated-gradient-border mt-6 flex min-h-[164px] flex-col items-center justify-center rounded-[14px] border border-dashed px-5 py-5 text-center transition-colors ${
                dragging
                  ? 'border-[#AAB1FF] bg-[#303967]'
                  : 'border-[#3E4A86] bg-[#171A3A]/35 hover:border-[#7883D7] hover:bg-[#202650]/60'
              }`}
            >
              <p className="text-sm font-semibold text-[#DDE0F7]">Drag your file here or browse</p>
              <div className="mt-5 flex max-w-full flex-wrap items-center justify-center gap-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={(event) => validateAndSelectFile(event.target.files?.[0] || null)}
                  aria-label="Choose document file"
                  className="sr-only"
                  id="document-upload-input"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="animated-gradient-border inline-flex items-center gap-2 rounded-lg border border-[#3B416B] bg-[#3B416B] px-4 py-2.5 text-sm font-semibold text-[#F1F3FF] transition-colors hover:border-[#AAB1FF] hover:bg-[#4A548F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF]"
                >
                  <UploadCloud className="h-4 w-4" />
                  Upload
                </button>
                <span className="max-w-full break-all text-sm text-[#AEB4D4]">
                  {selectedFile ? selectedFile.name : '200MB per file · PDF, DOCX, PNG, JPG'}
                </span>
              </div>
            </div>

            <p className="mt-10 text-center text-sm text-[#CDD2F0]">
              Supported formats: PDF, DOCX, PNG, JPG, JPEG, WEBP
            </p>

            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={handleUpload}
                disabled={busy}
                className="animated-gradient-border inline-flex items-center gap-2 rounded-xl border border-[#7C83E8] bg-[#7C83E8] px-5 py-3 text-sm font-semibold text-[#11152F] transition-colors hover:border-[#C7CCFF] hover:bg-[#9DA5FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C7CCFF] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                Ingest &amp; Extract Facts
              </button>
            </div>

            {validationError && (
              <p role="alert" className="mt-3 text-center text-sm font-medium text-red-400">
                {validationError}
              </p>
            )}
          </section>
        </div>

        <p className="mt-16 text-center text-sm text-[#8E95C3]">
          <span className="mr-1.5 text-[#9DA5FF]">✦</span>
          Knowledge at your fingertips
          <span className="ml-1.5 text-[#FF6B61]">♥</span>
        </p>

        {/* Real-Time Backend Processing Pipeline Status */}
        {stage !== 'idle' && (
          <section className="rounded-2xl border border-[#303A70] bg-[#1B2045] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#AEB4D4] tabular-nums">
              <div>
                <span className="font-semibold text-[#F0F2FF]">Ingestion Pipeline</span>
                {stageMessage && (
                  <span className="ml-2 text-[#AEB4D4]">· {stageMessage}</span>
                )}
              </div>
              <span className="font-mono text-[#7C83E8]">Progress {progress}%</span>
            </div>

            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#303A70]">
              <div
                style={{ width: `${progress}%` }}
                className="h-full bg-[#7C83E8] transition-all duration-200"
              />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {PIPELINE_STEPS.map((step, idx) => {
                const completed =
                  stage === 'ready' ||
                  completedStages.includes(step.key) ||
                  (activeStageIdx > idx && stage !== 'error');
                const active = stage === step.key && stage !== 'ready';
                return (
                  <div
                    key={step.key}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                      completed
                        ? 'border-[#2ECC71]/40 bg-[#2ECC71]/10 text-[#34D399]'
                        : active
                          ? 'border-[#7C83E8]/50 bg-[#7C83E8]/10 text-[#7C83E8]'
                          : 'border-[#303A70] bg-[#141934] text-[#AEB4D4]'
                    }`}
                  >
                    {completed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : active ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#404048]" />
                    )}
                    <span className="truncate">{step.label}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Result Summary */}
        {resultDoc && (
          <>
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-[#2ECC71]/35 bg-[#1B2045] p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#F0F2FF]">
                    Ingestion Complete: {resultDoc.filename}
                  </h2>
                  <p className="mt-1 text-xs text-[#AEB4D4] tabular-nums">
                    {resultDoc.page_count} pages · {resultDoc.segment_count} segments ·{' '}
                    {resultDoc.entity_count} entities · {resultDoc.extracted_fact_count} extracted facts ·{' '}
                    {resultDoc.inferred_fact_count} inferred facts
                    {forwardStats
                      ? ` (Forward chaining reached fixpoint in ${forwardStats.passes} passes)`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate(`/viewer/${resultDoc.id}`)}
                    className="rounded-xl border border-[#35353E] bg-[#252B5A] px-4 py-2 text-xs font-semibold text-[#F0F2FF] transition-colors hover:bg-[#343C78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF] whitespace-nowrap"
                  >
                    Open Document Viewer
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/graph?doc=${resultDoc.id}`)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#7C83E8]/40 bg-[#7C83E8]/10 px-4 py-2 text-xs font-semibold text-[#7C83E8] transition-colors hover:bg-[#7C83E8]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#AAB1FF] whitespace-nowrap"
                  >
                    <Box className="h-3.5 w-3.5" />
                    Explore in 3D Graph
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/qa?docId=${resultDoc.id}`)}
                    className="rounded-xl bg-[#7C83E8] px-4 py-2 text-xs font-semibold text-[#11152F] transition-colors hover:bg-[#9DA5FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C7CCFF] whitespace-nowrap"
                  >
                    Ask Questions
                  </button>
                </div>
              </div>
            </motion.section>

            <SuggestedQuestions
              documentId={resultDoc.id}
              initialQuestions={suggestedQuestions.length > 0 ? suggestedQuestions : undefined}
              title="Questions You Can Ask"
              subtitle={`Verified questions grounded in ${resultDoc.filename} — click any question to ask immediately`}
              onSelectQuestion={(q) =>
                navigate(`/qa?docId=${resultDoc.id}&q=${encodeURIComponent(q)}`)
              }
            />
          </>
        )}
      </main>
    </div>
  );
}
