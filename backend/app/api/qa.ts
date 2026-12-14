import express from 'express';
import { getDb } from '../db/database.ts';
import { AskQuestionRequestSchema } from '../db/models.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';
import { QAService } from '../qa/qa_service.ts';
import { getSuggestedQuestions } from '../qa/question_suggester.ts';

export function createQaRouter() {
  const router = express.Router();

  // POST /api/qa/ask
  router.post('/ask', (req, res) => {
    const parsed = AskQuestionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join(' ');
      res.status(422).json({ detail: msg || 'Invalid question payload.' });
      return;
    }

    const docId = parsed.data.document_id ?? null;
    if (docId !== null) {
      const store = new KnowledgeBaseStore(getDb());
      const doc = store.getDocumentById(docId);
      if (!doc) {
        res.status(404).json({ detail: `Document ${docId} not found.` });
        return;
      }
    }

    const debug = req.query.debug === 'true' || req.query.debug === '1';
    const qa = new QAService(getDb());
    const response = qa.ask(parsed.data.question_text, docId, { debug });
    res.json(response);
  });

  // GET /api/qa/suggestions?document_id=&refresh=&limit=
  router.get('/suggestions', (req, res) => {
    const rawDocId = req.query.document_id;
    let documentId: number | null = null;
    if (rawDocId !== undefined && rawDocId !== '' && rawDocId !== 'all') {
      documentId = Number(rawDocId);
      if (!Number.isInteger(documentId) || documentId <= 0) {
        res.status(400).json({ detail: 'Invalid document_id parameter.' });
        return;
      }
      const store = new KnowledgeBaseStore(getDb());
      if (!store.getDocumentById(documentId)) {
        res.status(404).json({ detail: `Document ${documentId} not found.` });
        return;
      }
    }

    const refresh = req.query.refresh === 'true';
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const suggestions = getSuggestedQuestions(getDb(), documentId, { refresh, limit });
    res.json({ suggestions });
  });

  // GET /api/qa/history?document_id=
  router.get('/history', (req, res) => {
    const rawDocId = req.query.document_id;
    let documentId: number | null = null;
    if (rawDocId !== undefined && rawDocId !== '' && rawDocId !== 'all') {
      documentId = Number(rawDocId);
      if (!Number.isInteger(documentId) || documentId <= 0) {
        res.status(400).json({ detail: 'Invalid document_id parameter.' });
        return;
      }
    }

    const store = new KnowledgeBaseStore(getDb());
    const history = store.listQuestionHistory(documentId);
    res.json({ history });
  });

  // DELETE /api/qa/history?document_id=
  router.delete('/history', (req, res) => {
    const rawDocId = req.query.document_id;
    let documentId: number | null = null;
    if (rawDocId !== undefined && rawDocId !== '' && rawDocId !== 'all') {
      documentId = Number(rawDocId);
      if (!Number.isInteger(documentId) || documentId <= 0) {
        res.status(400).json({ detail: 'Invalid document_id parameter.' });
        return;
      }
    }
    const store = new KnowledgeBaseStore(getDb());
    const deleted = store.clearQuestionHistory(documentId);
    res.json({ deleted });
  });

  return router;
}
