import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDatabase, setDbForTesting } from '../app/db/database.ts';
import { InferenceEngine } from '../app/reasoning/inference_engine.ts';
import { QAService } from '../app/qa/qa_service.ts';
import { generateSuggestedQuestionsForDocument, getSuggestedQuestions } from '../app/qa/question_suggester.ts';
import { createIngestionJob, getIngestionJob } from '../app/reasoning/ingestion_jobs.ts';

describe('Rule-Based Question Suggester & Backend Enhancements', () => {
  it('generates 5-10 verified answerable questions for the student/university/location scenario', async () => {
    const db = createDatabase(':memory:');
    setDbForTesting(db);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kv-suggester-'));
    const txtPath = path.join(tmpDir, 'ravi.txt');
    await fs.writeFile(
      txtPath,
      [
        'Ravi studies Artificial Intelligence.',
        'Ravi attends ABC University.',
        'ABC University is located in Bangalore.',
        'Bangalore is located in India.',
        'Ravi is in his second year.',
      ].join('\n'),
      'utf-8',
    );

    const jobId = 'test_job_ravi';
    createIngestionJob(jobId, 'ravi.txt');

    const engine = new InferenceEngine(db);
    const { document, suggestedQuestions } = await engine.ingestDocument({
      filePath: txtPath,
      originalFilename: 'ravi.txt',
      fileType: 'txt',
      jobId,
    });

    assert.equal(document.status, 'ready');
    assert.ok(suggestedQuestions.length >= 5 && suggestedQuestions.length <= 10);

    const jobStatus = getIngestionJob(jobId);
    assert.equal(jobStatus?.stage, 'ready');
    assert.equal(jobStatus?.progress, 100);
    assert.ok(jobStatus?.completed_stages.includes('question_suggestion_generation'));

    // Every suggested question MUST be answerable by QAService (never not_found)
    const qa = new QAService(db);
    for (const s of suggestedQuestions) {
      const check = qa.dryRunAsk(s.question_text, document.id);
      assert.notEqual(
        check.answer_origin,
        'not_found',
        `Suggested question "${s.question_text}" returned not_found!`,
      );
    }

    const texts = suggestedQuestions.map((s) => s.question_text.toLowerCase());
    assert.ok(texts.some((t) => t.includes('who studies artificial intelligence')));
    assert.ok(texts.some((t) => t.includes('which university does ravi attend')));
    assert.ok(texts.some((t) => t.includes('where is abc university located')));
    assert.ok(texts.some((t) => t.includes('which year is ravi studying in')));
    assert.ok(texts.some((t) => t.includes('ravi')));

    // Verify reverse query actually answers Ravi
    const reverseRes = qa.ask('Who studies Artificial Intelligence?', document.id);
    assert.equal(reverseRes.answer_origin, 'extracted');
    assert.match(reverseRes.answer_text, /Ravi/i);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('produces verified inferred + extracted suggestions and returns valid graph, analytics, and settings', async () => {
    const db = createDatabase(':memory:');
    setDbForTesting(db);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kv-graph-'));
    const txtPath = path.join(tmpDir, 'curie.txt');
    await fs.writeFile(
      txtPath,
      [
        'Marie Curie was born in 1867 in Warsaw.',
        'Warsaw is located in Poland.',
        'Marie Curie is a physicist.',
        'Marie Curie discovered radium.',
        'Marie Curie won the Nobel Prize in Physics in 1903.',
      ].join('\n'),
      'utf-8',
    );

    const engine = new InferenceEngine(db);
    const { document } = await engine.ingestDocument({
      filePath: txtPath,
      originalFilename: 'curie.txt',
      fileType: 'txt',
    });

    const suggestions = generateSuggestedQuestionsForDocument(db, document.id, { limit: 8 });
    assert.ok(suggestions.some((s) => s.origin === 'inferred'));
    assert.ok(suggestions.some((s) => s.origin === 'extracted'));

    const allSuggestions = getSuggestedQuestions(db, null, { limit: 8 });
    assert.ok(allSuggestions.length >= 5);

    const graph = engine.store.getGraphData({ document_id: document.id });
    assert.ok(graph.nodes.length >= 4);
    assert.ok(graph.edges.some((e) => e.origin === 'inferred'));
    assert.ok(graph.edges.some((e) => e.origin === 'extracted'));

    const analytics = engine.store.getAnalyticsData();
    assert.equal(analytics.summary.documents_count, 1);
    assert.ok(analytics.entities_by_type.length > 0);
    assert.ok(analytics.predicates_distribution.length > 0);

    const updatedSettings = engine.store.updateSettings({ max_backward_depth: 5, default_graph_mode: 'tree' });
    assert.equal(updatedSettings.max_backward_depth, 5);
    assert.equal(updatedSettings.default_graph_mode, 'tree');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});
