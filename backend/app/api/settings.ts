import express from 'express';
import { getDb } from '../db/database.ts';
import { UpdateSettingsSchema } from '../db/models.ts';
import { KnowledgeBaseStore } from '../knowledge_base/kb_store.ts';

export function createSettingsRouter() {
  const router = express.Router();

  router.get('/', (_req, res) => {
    const store = new KnowledgeBaseStore(getDb());
    res.json({ settings: store.getSettings() });
  });

  router.put('/', (req, res) => {
    const parsed = UpdateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        detail: parsed.error.issues.map((i) => i.message).join(' '),
      });
      return;
    }
    const store = new KnowledgeBaseStore(getDb());
    const updated = store.updateSettings(parsed.data);
    res.json({ settings: updated });
  });

  return router;
}
