import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createDatabase, setDbForTesting } from '../app/db/database.ts';
import { createApiApp } from '../../server.ts';
import { ensureSampleDocumentsOnDisk } from '../app/db/seed.ts';
import { config } from '../app/config.ts';

async function startTestServer() {
  const db = createDatabase(':memory:');
  setDbForTesting(db);
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
}

test('API endpoints support upload -> list -> get -> segments -> forward-chain -> qa/ask -> trace -> delete', async () => {
  await ensureSampleDocumentsOnDisk();
  const { server, baseUrl } = await startTestServer();

  try {
    // 1. Upload marie_curie.pdf
    const pdfBytes = await fs.readFile(path.join(config.sampleDocsDir, 'marie_curie.pdf'));
    const form = new FormData();
    form.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'marie_curie.pdf');

    const jobId = 'api_test_ingestion_job';
    const uploadRes = await fetch(`${baseUrl}/api/documents/upload?job_id=${jobId}`, {
      method: 'POST',
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const uploadJson = (await uploadRes.json()) as {
      document_id: number;
      status: string;
      forward_chaining: { inferred_count: number };
    };
    assert.equal(uploadJson.status, 'ready');
    assert.ok(uploadJson.forward_chaining.inferred_count >= 1);
    const docId = uploadJson.document_id;

    const jobRes = await fetch(`${baseUrl}/api/documents/jobs/${jobId}`);
    assert.equal(jobRes.status, 200);
    const jobJson = (await jobRes.json()) as { stage: string; document_id: number };
    assert.equal(jobJson.stage, 'ready');
    assert.equal(jobJson.document_id, docId);

    // 2. List documents
    const listRes = await fetch(`${baseUrl}/api/documents`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { documents: { id: number }[] };
    assert.equal(listJson.documents.length, 1);

    // 3. Get single document & segments
    const getRes = await fetch(`${baseUrl}/api/documents/${docId}`);
    assert.equal(getRes.status, 200);

    const segRes = await fetch(`${baseUrl}/api/documents/${docId}/segments?page=1&limit=50`);
    assert.equal(segRes.status, 200);
    const segJson = (await segRes.json()) as { items: { page_number: number }[] };
    assert.ok(segJson.items.length >= 10);

    // 4. Ask direct question & inferred question
    const directRes = await fetch(`${baseUrl}/api/qa/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document_id: docId, question_text: 'Who is Marie Curie?' }),
    });
    assert.equal(directRes.status, 200);
    const directJson = (await directRes.json()) as {
      answer_origin: string;
      resolution_step: string;
    };
    assert.equal(directJson.answer_origin, 'extracted');
    assert.equal(directJson.resolution_step, 'EXACT');

    const inferredRes = await fetch(`${baseUrl}/api/qa/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        document_id: docId,
        question_text: "Is Marie Curie's birthplace in Poland?",
      }),
    });
    assert.equal(inferredRes.status, 200);
    const inferredJson = (await inferredRes.json()) as {
      question_id: number;
      answer_origin: string;
      resolution_step: string;
      proof_trace: unknown[];
    };
    assert.equal(inferredJson.answer_origin, 'inferred');
    assert.equal(inferredJson.resolution_step, 'INFERRED (backward chaining)');
    assert.ok(Array.isArray(inferredJson.proof_trace) && inferredJson.proof_trace.length >= 1);

    // 5. Fetch inference trace
    const traceRes = await fetch(`${baseUrl}/api/inference/trace/${inferredJson.question_id}`);
    assert.equal(traceRes.status, 200);
    const traceJson = (await traceRes.json()) as { steps: unknown[] };
    assert.ok(traceJson.steps.length >= 1);

    // 6. Verify /api/debug/patterns and /api/qa/ask?debug=true
    const patternsRes = await fetch(`${baseUrl}/api/debug/patterns`);
    assert.equal(patternsRes.status, 200);
    const patternsJson = (await patternsRes.json()) as {
      extraction_templates: { name: string; is_fallback: boolean }[];
      question_classification_patterns: { name: string; question_type: string }[];
      predicate_synonyms: Record<string, string[]>;
    };
    assert.ok(patternsJson.extraction_templates.some((t) => t.name === 'generic_copula_fallback' && t.is_fallback));
    assert.ok(patternsJson.question_classification_patterns.length >= 8);
    assert.ok(Array.isArray(patternsJson.predicate_synonyms.located_in));

    const debugMissRes = await fetch(`${baseUrl}/api/qa/ask?debug=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        document_id: docId,
        question_text: 'What is the melting point of titanium?',
      }),
    });
    assert.equal(debugMissRes.status, 200);
    const debugMissJson = (await debugMissRes.json()) as {
      answer_origin: string;
      resolution_step: string;
      debug?: {
        resolution_step: string;
        classified_type: string;
        failure_reason: string | null;
        candidate_facts: unknown[];
      };
    };
    assert.equal(debugMissJson.answer_origin, 'not_found');
    assert.equal(debugMissJson.resolution_step, 'NOT-FOUND');
    assert.ok(debugMissJson.debug);
    assert.equal(debugMissJson.debug.resolution_step, 'NOT-FOUND');
    assert.equal(debugMissJson.debug.classified_type, 'DEFINITION');
    assert.ok(debugMissJson.debug.failure_reason && debugMissJson.debug.failure_reason.length > 0);
    assert.ok(Array.isArray(debugMissJson.debug.candidate_facts));

    // 7. Reject empty question with 422
    const badQa = await fetch(`${baseUrl}/api/qa/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document_id: null, question_text: '' }),
    });
    assert.equal(badQa.status, 422);

    // 8. Reject invalid extension with 400
    const badForm = new FormData();
    badForm.append('file', new Blob(['hello'], { type: 'text/plain' }), 'bad.exe');
    const badUpload = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      body: badForm,
    });
    assert.equal(badUpload.status, 400);

    // 9. Delete document
    const delRes = await fetch(`${baseUrl}/api/documents/${docId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const afterDel = await fetch(`${baseUrl}/api/documents/${docId}`);
    assert.equal(afterDel.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

