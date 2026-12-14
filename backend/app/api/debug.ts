import express from 'express';
import {
  getExtractionTemplatesMetadata,
  PREDICATE_SYNONYMS,
  STOPWORDS,
} from '../extraction/patterns.ts';
import { getQuestionClassificationPatternsMetadata } from '../qa/question_classifier.ts';

export function createDebugRouter() {
  const router = express.Router();

  // GET /api/debug/patterns — exposes active fact-extraction templates, predicate synonyms, and classification patterns
  router.get('/patterns', (_req, res) => {
    const extraction_templates = getExtractionTemplatesMetadata();
    const question_classification_patterns = getQuestionClassificationPatternsMetadata();
    res.json({
      extraction_templates,
      question_classification_patterns,
      predicate_synonyms: PREDICATE_SYNONYMS,
      stopwords_count: STOPWORDS.size,
      total_extraction_templates: extraction_templates.length,
      total_classification_patterns: question_classification_patterns.length,
    });
  });

  return router;
}
