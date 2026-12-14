/**
 * Real-time In-Memory Ingestion Job Tracker.
 *
 * Tracks genuine backend ingestion stage transitions (`received`,
 * `text_extraction`, `fact_identification`, `entity_identification`,
 * `relationship_construction`, `kb_storage`, `question_suggestion_generation`,
 * `ready`, `error`) so the UI reports actual pipeline status rather than
 * simulated client timers.
 */
import type { IngestionJobStatus, IngestionStageKey } from '../db/models.ts';

const STAGE_PROGRESS: Record<IngestionStageKey, { progress: number; defaultMessage: string }> = {
  received: { progress: 10, defaultMessage: 'Document received and validated' },
  text_extraction: { progress: 24, defaultMessage: 'Extracting text and sentence segments' },
  fact_identification: { progress: 42, defaultMessage: 'Applying symbolic fact extraction templates' },
  entity_identification: { progress: 58, defaultMessage: 'Identifying entities and building frames' },
  relationship_construction: { progress: 74, defaultMessage: 'Constructing relationships and forward chaining' },
  kb_storage: { progress: 86, defaultMessage: 'Persisting triples and inverted index' },
  question_suggestion_generation: { progress: 94, defaultMessage: 'Generating verified answerable questions' },
  ready: { progress: 100, defaultMessage: 'Knowledge extraction complete' },
  error: { progress: 100, defaultMessage: 'Ingestion failed' },
};

const jobs = new Map<string, IngestionJobStatus>();

export function createIngestionJob(jobId: string, filename: string): IngestionJobStatus {
  const now = new Date().toISOString();
  const status: IngestionJobStatus = {
    job_id: jobId,
    filename,
    stage: 'received',
    progress: STAGE_PROGRESS.received.progress,
    message: STAGE_PROGRESS.received.defaultMessage,
    completed_stages: [],
    document_id: null,
    error_reason: null,
    updated_at: now,
  };
  jobs.set(jobId, status);
  pruneOldJobs();
  return status;
}

export function updateIngestionJob(
  jobId: string | undefined,
  stage: IngestionStageKey,
  options?: { message?: string; documentId?: number | null; errorReason?: string | null },
): void {
  if (!jobId) return;
  const existing = jobs.get(jobId);
  if (!existing) return;

  const completed = new Set<IngestionStageKey>(existing.completed_stages);
  if (existing.stage !== stage && existing.stage !== 'error') {
    completed.add(existing.stage);
  }
  if (stage === 'ready') {
    completed.add('ready');
  }

  const meta = STAGE_PROGRESS[stage];
  jobs.set(jobId, {
    ...existing,
    stage,
    progress: meta.progress,
    message: options?.message || meta.defaultMessage,
    completed_stages: Array.from(completed),
    document_id: options?.documentId !== undefined ? options.documentId : existing.document_id,
    error_reason: options?.errorReason !== undefined ? options.errorReason : existing.error_reason,
    updated_at: new Date().toISOString(),
  });
}

export function getIngestionJob(jobId: string): IngestionJobStatus | null {
  return jobs.get(jobId) || null;
}

function pruneOldJobs(): void {
  if (jobs.size <= 100) return;
  const keys = Array.from(jobs.keys());
  for (let i = 0; i < keys.length - 100; i++) {
    jobs.delete(keys[i]);
  }
}
