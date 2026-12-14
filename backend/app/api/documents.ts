import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { config, ensureRuntimeDirs } from '../config.ts';
import { getDb } from '../db/database.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';
import { InferenceEngine, detectFileType } from '../reasoning/inference_engine.ts';
import { createIngestionJob, getIngestionJob } from '../reasoning/ingestion_jobs.ts';
import { getSuggestedQuestions } from '../qa/question_suggester.ts';

ensureRuntimeDirs();

const IngestTextSchema = z.object({
  title: z.string().trim().min(1, 'Document title is required.').max(120),
  text: z.string().trim().min(5, 'Enter at least one sentence to ingest.').max(500_000),
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureRuntimeDirs();
    cb(null, config.uploadDir);
  },
  filename: (_req, file, cb) => {
    const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!config.allowedExtensions.has(ext)) {
      cb(new Error('Invalid file type. Only PDF, DOCX, and TXT files are accepted.'));
      return;
    }
    cb(null, true);
  },
});

export function createDocumentsRouter() {
  const router = express.Router();

  // POST /api/documents/ingest-text
  router.post('/ingest-text', async (req, res, next) => {
    const parsed = IngestTextSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        detail: parsed.error.issues.map((i) => i.message).join(' '),
      });
      return;
    }

    try {
      ensureRuntimeDirs();
      const rawTitle = parsed.data.title.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filename = rawTitle.toLowerCase().endsWith('.txt') ? rawTitle : `${rawTitle}.txt`;
      const destPath = path.join(config.uploadDir, `${Date.now()}_${filename}`);
      await fs.promises.writeFile(destPath, parsed.data.text, 'utf-8');

      const rawJobId =
        typeof req.query.job_id === 'string'
          ? req.query.job_id
          : typeof req.headers['x-ingestion-job-id'] === 'string'
            ? req.headers['x-ingestion-job-id']
            : undefined;
      if (rawJobId) {
        createIngestionJob(rawJobId, filename);
      }

      const engine = new InferenceEngine(getDb());
      const result = await engine.ingestDocument({
        filePath: destPath,
        originalFilename: filename,
        fileType: 'txt',
        jobId: rawJobId,
      });

      res.status(result.document.status === 'error' ? 422 : 201).json({
        ...(result.document.status === 'error' && result.document.error_reason
          ? { detail: result.document.error_reason }
          : {}),
        document_id: result.document.id,
        status: result.document.status,
        error_reason: result.document.error_reason,
        document: result.document,
        forward_chaining: result.forwardResult,
        suggested_questions: result.suggestedQuestions,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/documents/upload
  router.post('/upload', (req, res, next) => {
    upload.single('file')(req, res, async (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ detail: 'File exceeds the 20 MB maximum upload size.' });
          return;
        }
        const message = err instanceof Error ? err.message : 'File upload rejected.';
        res.status(400).json({ detail: message });
        return;
      }

      if (!req.file) {
        res.status(400).json({ detail: 'No file provided in multipart field "file".' });
        return;
      }

      const fileType = detectFileType(req.file.originalname);
      if (!fileType) {
        res.status(400).json({ detail: 'Unsupported file extension. Allowed: pdf, docx, txt.' });
        return;
      }

      const rawJobId =
        typeof req.query.job_id === 'string'
          ? req.query.job_id
          : typeof req.headers['x-ingestion-job-id'] === 'string'
            ? req.headers['x-ingestion-job-id']
            : undefined;
      if (rawJobId) {
        createIngestionJob(rawJobId, req.file.originalname);
      }

      try {
        const db = getDb();
        const engine = new InferenceEngine(db);
        const result = await engine.ingestDocument({
          filePath: req.file.path,
          originalFilename: req.file.originalname,
          fileType,
          jobId: rawJobId,
        });

        res.status(result.document.status === 'error' ? 422 : 201).json({
          ...(result.document.status === 'error' && result.document.error_reason
            ? { detail: result.document.error_reason }
            : {}),
          document_id: result.document.id,
          status: result.document.status,
          error_reason: result.document.error_reason,
          document: result.document,
          forward_chaining: result.forwardResult,
          suggested_questions: result.suggestedQuestions,
        });
      } catch (innerErr) {
        next(innerErr);
      }
    });
  });

  // GET /api/documents/jobs/:jobId
  router.get('/jobs/:jobId', (req, res) => {
    const job = getIngestionJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ detail: 'Ingestion job not found.' });
      return;
    }
    res.json(job);
  });

  // GET /api/documents
  router.get('/', (_req, res) => {
    const store = new KnowledgeBaseStore(getDb());
    const docs = store.listDocuments();
    res.json({ documents: docs });
  });

  // GET /api/documents/:id/suggestions
  router.get('/:id/suggestions', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ detail: 'Invalid document id.' });
      return;
    }
    const store = new KnowledgeBaseStore(getDb());
    const doc = store.getDocumentById(id);
    if (!doc) {
      res.status(404).json({ detail: `Document ${id} not found.` });
      return;
    }
    const refresh = req.query.refresh === 'true';
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const suggestions = getSuggestedQuestions(getDb(), id, { refresh, limit });
    res.json({ document_id: id, suggestions });
  });

  // GET /api/documents/:id
  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ detail: 'Invalid document id.' });
      return;
    }
    const store = new KnowledgeBaseStore(getDb());
    const doc = store.getDocumentSummaryById(id);
    if (!doc) {
      res.status(404).json({ detail: `Document ${id} not found.` });
      return;
    }
    res.json(doc);
  });

  // GET /api/documents/:id/segments
  router.get('/:id/segments', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ detail: 'Invalid document id.' });
      return;
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

    const store = new KnowledgeBaseStore(getDb());
    const doc = store.getDocumentById(id);
    if (!doc) {
      res.status(404).json({ detail: `Document ${id} not found.` });
      return;
    }

    const segments = store.getSegmentsPaginated(id, page, limit);
    res.json({ document: doc, ...segments });
  });

  // DELETE /api/documents/:id
  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ detail: 'Invalid document id.' });
      return;
    }
    const store = new KnowledgeBaseStore(getDb());
    const doc = store.getDocumentById(id);
    if (!doc) {
      res.status(404).json({ detail: `Document ${id} not found.` });
      return;
    }

    const deleted = store.deleteDocument(id);
    // Clean up stored files safely inside uploadDir
    try {
      const resolvedUploadDir = path.resolve(config.uploadDir);
      const resolvedRawPath = path.resolve(doc.raw_text_path);
      if (resolvedRawPath.startsWith(resolvedUploadDir + path.sep)) {
        if (fs.existsSync(resolvedRawPath)) fs.unlinkSync(resolvedRawPath);
        if (fs.existsSync(`${resolvedRawPath}.raw.txt`)) fs.unlinkSync(`${resolvedRawPath}.raw.txt`);
      }
    } catch {
      // Non-fatal cleanup error
    }

    res.json({ deleted, document_id: id });
  });

  return router;
}
