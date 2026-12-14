import express from 'express';
import { getDb } from '../db/database.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';

export function createInferenceRouter() {
  const router = express.Router();

  // GET /api/inference/trace/:question_id
  router.get('/trace/:question_id', (req, res) => {
    const questionId = Number(req.params.question_id);
    if (!Number.isInteger(questionId) || questionId <= 0) {
      res.status(400).json({ detail: 'Invalid question_id parameter.' });
      return;
    }

    const store = new KnowledgeBaseStore(getDb());
    const question = store.getQuestionById(questionId);
    if (!question) {
      res.status(404).json({ detail: `Question ${questionId} not found.` });
      return;
    }

    const steps = store.getInferenceTraceByQuestionId(questionId);
    const allFacts = store.listEnrichedFacts({});
    const factMap = new Map(allFacts.map((f) => [f.id, f]));
    const rules = store.listRules();
    const ruleMap = new Map(rules.map((r) => [r.id, r]));

    const enrichedSteps = steps.map((s) => {
      const rule = s.rule_id ? ruleMap.get(s.rule_id) : null;
      const usedFacts = s.facts_used
        .map((fid) => factMap.get(fid))
        .filter((f): f is NonNullable<typeof f> => Boolean(f));
      const producedFact = s.fact_produced_id ? factMap.get(s.fact_produced_id) || null : null;

      return {
        ...s,
        rule_name: rule?.name || s.step_detail?.rule_name || null,
        rule_description: rule?.description || null,
        used_facts: usedFacts,
        produced_fact: producedFact,
      };
    });

    const evidenceFacts = question.evidence_fact_ids
      .map((fid) => factMap.get(fid))
      .filter((f): f is NonNullable<typeof f> => Boolean(f));

    res.json({
      question,
      steps: enrichedSteps,
      evidence_facts: evidenceFacts,
    });
  });

  // GET /api/inference/forward-log?document_id=
  router.get('/forward-log', (req, res) => {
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
    const steps = store.getForwardInferenceLogs(documentId);
    res.json({ steps });
  });

  return router;
}
