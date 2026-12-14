/**
 * SQLite-backed ingestion job tracker.
 *
 * Tracks genuine backend ingestion stage transitions (`received`,
 * `text_extraction`, `fact_identification`, `entity_identification`,
 * `relationship_construction`, `kb_storage`, `question_suggestion_generation`,
 * `ready`, `error`) so the UI reports actual pipeline status rather than
 * simulated client timers.
 */
import type { IngestionJobStatus, IngestionStageKey } from '../db/models.ts';
import { getDb } from '../db/database.ts';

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
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO ingestion_jobs
        (job_id, filename, stage, progress, message, completed_stages, document_id, error_reason, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      status.job_id,
      status.filename,
      status.stage,
      status.progress,
      status.message,
      JSON.stringify(status.completed_stages),
      status.document_id,
      status.error_reason,
      status.updated_at,
    );
  pruneOldJobs();
  return status;
}

export function updateIngestionJob(
  jobId: string | undefined,
  stage: IngestionStageKey,
  options?: { message?: string; documentId?: number | null; errorReason?: string | null },
): void {
  if (!jobId) return;
  const existing = getIngestionJob(jobId);
  if (!existing) return;

  const completed = new Set<IngestionStageKey>(existing.completed_stages);
  if (existing.stage !== stage && existing.stage !== 'error') {
    completed.add(existing.stage);
  }
  if (stage === 'ready') {
    completed.add('ready');
  }

  const meta = STAGE_PROGRESS[stage];
  const updated: IngestionJobStatus = {
    ...existing,
    stage,
    progress: meta.progress,
    message: options?.message || meta.defaultMessage,
    completed_stages: Array.from(completed),
    document_id: options?.documentId !== undefined ? options.documentId : existing.document_id,
    error_reason: options?.errorReason !== undefined ? options.errorReason : existing.error_reason,
    updated_at: new Date().toISOString(),
  };
  getDb()
    .prepare(
      `UPDATE ingestion_jobs
       SET stage = ?, progress = ?, message = ?, completed_stages = ?, document_id = ?,
           error_reason = ?, updated_at = ?
       WHERE job_id = ?`,
    )
    .run(
      updated.stage,
      updated.progress,
      updated.message,
      JSON.stringify(updated.completed_stages),
      updated.document_id,
      updated.error_reason,
      updated.updated_at,
      updated.job_id,
    );
}

export function getIngestionJob(jobId: string): IngestionJobStatus | null {
  const row = getDb()
    .prepare(
      `SELECT job_id, filename, stage, progress, message, completed_stages, document_id, error_reason, updated_at
       FROM ingestion_jobs WHERE job_id = ?`,
    )
    .get(jobId) as
    | {
        job_id: string;
        filename: string;
        stage: IngestionStageKey;
        progress: number;
        message: string;
        completed_stages: string;
        document_id: number | null;
        error_reason: string | null;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    ...row,
    completed_stages: JSON.parse(row.completed_stages) as IngestionStageKey[],
  };
}

function pruneOldJobs(): void {
  getDb().exec(`
    DELETE FROM ingestion_jobs
    WHERE job_id NOT IN (
      SELECT job_id FROM ingestion_jobs
      ORDER BY updated_at DESC
      LIMIT 100
    )
  `);
}
