import express from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.ts';
import type { FactOrigin } from '../db/models.ts';
import { tokenizeKeywords } from '../extraction/patterns.ts';
import { InvertedIndex } from '../knowledge_base/inverted_index.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';
import { InferenceEngine } from '../reasoning/inference_engine.ts';

const TriplePatternSchema = z.object({
  subject: z.string().trim().min(1),
  predicate: z.string().trim().min(1),
  object: z.string().trim().min(1),
});

const CreateRuleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9_]+$/i, 'Rule name must use letters, numbers, or underscores.'),
  description: z.string().trim().min(5).max(300),
  condition_pattern: z.array(TriplePatternSchema).min(1).max(4),
  conclusion_pattern: TriplePatternSchema,
  priority: z.number().int().min(1).max(999).default(50),
});

export function createKnowledgeBaseRouter() {
  const router = express.Router();

  // GET /api/kb/stats
  router.get('/stats', (_req, res) => {
    const store = new KnowledgeBaseStore(getDb());
    res.json(store.getStats());
  });

  // GET /api/kb/search?q=&document_id=
  router.get('/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ query: '', keywords: [], facts: [], entities: [] });
      return;
    }

    const rawDocId = req.query.document_id;
    let documentId: number | null = null;
    if (rawDocId !== undefined && rawDocId !== '' && rawDocId !== 'all') {
      documentId = Number(rawDocId);
      if (!Number.isInteger(documentId) || documentId <= 0) {
        res.status(400).json({ detail: 'Invalid document_id parameter.' });
        return;
      }
    }

    const db = getDb();
    const store = new KnowledgeBaseStore(db);
    const index = new InvertedIndex(db);
    const keywords = tokenizeKeywords(q);
    const qLower = q.toLowerCase();

    const factScores = new Map(
      index.searchFactIds(keywords, documentId).map((m) => [m.fact_id, m.score]),
    );
    const allFacts = store.listEnrichedFacts({ document_id: documentId ?? undefined });
    const matchedFacts = allFacts
      .map((f) => {
        const kwScore = factScores.get(f.id) || 0;
        const textBoost =
          f.subject_name.toLowerCase().includes(qLower) ||
          f.object_name.toLowerCase().includes(qLower) ||
          f.predicate.toLowerCase().includes(qLower)
            ? 3
            : 0;
        return { fact: f, score: kwScore + textBoost };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 60)
      .map((x) => x.fact);

    const entities = store
      .listEntities(documentId)
      .filter((e) => e.name.toLowerCase().includes(qLower) || keywords.some((k) => e.name.toLowerCase().includes(k)))
      .slice(0, 30);

    res.json({
      query: q,
      keywords,
      facts: matchedFacts,
      entities,
    });
  });

  // GET /api/kb/entities?document_id=
  router.get('/entities', (req, res) => {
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
    const entities = store.listEntities(documentId);
    res.json({ entities });
  });

  // GET /api/kb/facts?document_id=&origin=
  router.get('/facts', (req, res) => {
    const rawDocId = req.query.document_id;
    let documentId: number | null = null;
    if (rawDocId !== undefined && rawDocId !== '' && rawDocId !== 'all') {
      documentId = Number(rawDocId);
      if (!Number.isInteger(documentId) || documentId <= 0) {
        res.status(400).json({ detail: 'Invalid document_id parameter.' });
        return;
      }
    }

    const rawOrigin = req.query.origin;
    let origin: FactOrigin | null = null;
    if (rawOrigin !== undefined && rawOrigin !== '' && rawOrigin !== 'all') {
      if (rawOrigin !== 'extracted' && rawOrigin !== 'inferred') {
        res.status(400).json({ detail: 'Invalid origin filter. Must be "extracted" or "inferred".' });
        return;
      }
      origin = rawOrigin;
    }

    const predicate = typeof req.query.predicate === 'string' && req.query.predicate.trim()
      ? req.query.predicate.trim()
      : null;

    const store = new KnowledgeBaseStore(getDb());
    const facts = store.listEnrichedFacts({
      document_id: documentId,
      origin,
      predicate,
    });
    res.json({ facts });
  });

  // GET /api/kb/rules
  router.get('/rules', (_req, res) => {
    const store = new KnowledgeBaseStore(getDb());
    const rules = store.listRules();
    res.json({ rules });
  });

  // POST /api/kb/rules
  router.post('/rules', (req, res) => {
    const parsed = CreateRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        detail: parsed.error.issues.map((i) => i.message).join(' '),
      });
      return;
    }
    const store = new KnowledgeBaseStore(getDb());
    const rule = store.upsertRule({
      name: parsed.data.name,
      description: parsed.data.description,
      condition_pattern: parsed.data.condition_pattern,
      conclusion_pattern: parsed.data.conclusion_pattern,
      priority: parsed.data.priority,
    });
    res.status(201).json({ rule });
  });

  // POST /api/kb/forward-chain/:document_id
  router.post('/forward-chain/:document_id', (req, res) => {
    const docId = Number(req.params.document_id);
    if (!Number.isInteger(docId) || docId <= 0) {
      res.status(400).json({ detail: 'Invalid document_id parameter.' });
      return;
    }
    const engine = new InferenceEngine(getDb());
    const doc = engine.store.getDocumentById(docId);
    if (!doc) {
      res.status(404).json({ detail: `Document ${docId} not found.` });
      return;
    }
    const result = engine.replayForwardChaining(docId);
    res.json(result);
  });

  // GET /api/kb/graph?document_id=&include_extracted=&include_inferred=&predicate=&max_facts=
  router.get('/graph', (req, res) => {
    const rawDocId = req.query.document_id;
    let documentId: number | null = null;
    if (rawDocId !== undefined && rawDocId !== '' && rawDocId !== 'all') {
      documentId = Number(rawDocId);
      if (!Number.isInteger(documentId) || documentId <= 0) {
        res.status(400).json({ detail: 'Invalid document_id parameter.' });
        return;
      }
    }
    const includeExtracted = req.query.include_extracted !== 'false';
    const includeInferred = req.query.include_inferred !== 'false';
    const predicate =
      typeof req.query.predicate === 'string' && req.query.predicate !== 'all' && req.query.predicate.trim()
        ? req.query.predicate.trim()
        : null;
    const store = new KnowledgeBaseStore(getDb());
    const settings = store.getSettings();
    const maxFacts = req.query.max_facts
      ? Math.min(400, Math.max(10, Number(req.query.max_facts)))
      : Math.max(120, settings.max_graph_nodes);

    res.json(
      store.getGraphData({
        document_id: documentId,
        include_extracted: includeExtracted,
        include_inferred: includeInferred,
        predicate,
        max_facts: maxFacts,
      }),
    );
  });

  // GET /api/kb/analytics
  router.get('/analytics', (_req, res) => {
    const store = new KnowledgeBaseStore(getDb());
    res.json(store.getAnalyticsData());
  });

  // GET /api/kb/export
  router.get('/export', (req, res) => {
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
    res.json({
      exported_at: new Date().toISOString(),
      stats: store.getStats(),
      documents: store.listDocuments(),
      entities: store.listEntities(documentId),
      facts: store.listEnrichedFacts({ document_id: documentId }),
      rules: store.listRules(),
    });
  });

  // POST /api/kb/forward-chain-all
  router.post('/forward-chain-all', (_req, res) => {
    const engine = new InferenceEngine(getDb());
    const docs = engine.store.listDocuments().filter((d) => d.status === 'ready');
    let totalInferred = 0;
    let totalPasses = 0;
    for (const doc of docs) {
      const r = engine.replayForwardChaining(doc.id);
      totalInferred += r.inferred_count;
      totalPasses += r.passes;
    }
    res.json({
      documents_processed: docs.length,
      total_inferred: totalInferred,
      total_passes: totalPasses,
    });
  });

  return router;
}
