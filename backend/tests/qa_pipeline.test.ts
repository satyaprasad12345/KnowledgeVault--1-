import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createDatabase } from '../app/db/database.ts';
import { InferenceEngine } from '../app/reasoning/inference_engine.ts';
import { QAService } from '../app/qa/qa_service.ts';
import { classifyQuestion } from '../app/qa/question_classifier.ts';
import { SEEDED_TEST_QUESTIONS, ensureSampleDocumentsOnDisk } from '../app/db/seed.ts';
import { config } from '../app/config.ts';

test('question_classifier classifies all 8 question categories', () => {
  assert.equal(classifyQuestion('Who is Marie Curie?'), 'DEFINITION');
  assert.equal(classifyQuestion('What did Marie Curie discover?'), 'ATTRIBUTE');
  assert.equal(classifyQuestion('How are Acme Robotics and Acme Corp related?'), 'RELATIONSHIP');
  assert.equal(classifyQuestion('When was Acme Corp founded?'), 'TEMPORAL');
  assert.equal(classifyQuestion('Where was Marie Curie born?'), 'LOCATION');
  assert.equal(classifyQuestion("Why did Acme Corp's revenue grow?"), 'CAUSAL');
  assert.equal(classifyQuestion("Is Marie Curie's birthplace in Poland?"), 'YES_NO');
  assert.equal(classifyQuestion("List all of Marie Curie's awards."), 'LIST');
});

test('full end-to-end battery of Section 16 questions returns expected origin and evidence', async () => {
  await ensureSampleDocumentsOnDisk();
  const db = createDatabase(':memory:');
  const engine = new InferenceEngine(db);

  await engine.ingestDocument({
    filePath: path.join(config.sampleDocsDir, 'marie_curie.txt'),
    originalFilename: 'marie_curie.txt',
    fileType: 'txt',
  });
  await engine.ingestDocument({
    filePath: path.join(config.sampleDocsDir, 'acme_corp.txt'),
    originalFilename: 'acme_corp.txt',
    fileType: 'txt',
  });

  const qa = new QAService(db);

  for (const item of SEEDED_TEST_QUESTIONS) {
    const res = qa.ask(item.question, null);
    assert.equal(
      res.classified_type,
      item.expectedType,
      `Type mismatch for "${item.question}": got ${res.classified_type}`,
    );
    assert.equal(
      res.answer_origin,
      item.expectedOrigin,
      `Origin mismatch for "${item.question}": got ${res.answer_origin} (answer: ${res.answer_text})`,
    );

    if (item.expectedOrigin === 'not_found') {
      assert.equal(res.evidence.length, 0);
    } else {
      assert.ok(
        res.evidence.length >= 1,
        `Expected evidence citations for "${item.question}"`,
      );
      if (item.expectedOrigin === 'inferred') {
        assert.ok(
          res.proof_trace && res.proof_trace.length >= 1,
          `Expected proof_trace for inferred question "${item.question}"`,
        );
      }
    }
  }
});

test('qa pipeline supports case-insensitive substring matching, whitespace normalization, and debug traces', async () => {
  await ensureSampleDocumentsOnDisk();
  const db = createDatabase(':memory:');
  const engine = new InferenceEngine(db);

  await engine.ingestDocument({
    filePath: path.join(config.sampleDocsDir, 'marie_curie.txt'),
    originalFilename: 'marie_curie.txt',
    fileType: 'txt',
  });
  await engine.ingestDocument({
    filePath: path.join(config.sampleDocsDir, 'acme_corp.txt'),
    originalFilename: 'acme_corp.txt',
    fileType: 'txt',
  });
  await engine.ingestDocument({
    filePath: path.join(config.sampleDocsDir, 'world_landmarks.txt'),
    originalFilename: 'world_landmarks.txt',
    fileType: 'txt',
  });

  const qa = new QAService(db);

  // Case-insensitive + extra whitespace + partial substring entity ("curie")
  const curieSub = qa.ask('   who   is   curie ?  ', null, { debug: true });
  assert.equal(curieSub.classified_type, 'DEFINITION');
  assert.equal(curieSub.answer_origin, 'extracted');
  assert.equal(curieSub.resolution_step, 'EXACT');
  assert.ok(curieSub.debug);
  assert.equal(curieSub.debug.classified_type, 'DEFINITION');
  assert.ok(curieSub.debug.extracted_entities.some((e) => e.name === 'Marie Curie' && e.match_mode === 'entity_substring'));
  assert.ok(curieSub.debug.candidate_facts.some((c) => c.accepted));

  // Synonym phrasing + substring ("Acme" -> "Acme Corp", "situated" -> headquartered_in/located_in)
  const acmeSituated = qa.ask('Where is Acme situated?', null, { debug: true });
  assert.equal(acmeSituated.classified_type, 'LOCATION');
  assert.equal(acmeSituated.answer_origin, 'extracted');
  assert.equal(acmeSituated.resolution_step, 'SYNONYM');
  assert.ok(acmeSituated.answer_text.includes('Austin'));

  // Step 3: INFERRED (backward chaining)
  const birthplaceCheck = qa.ask("Is Marie Curie's birthplace in Poland?", null, { debug: true });
  assert.equal(birthplaceCheck.answer_origin, 'inferred');
  assert.equal(birthplaceCheck.resolution_step, 'INFERRED (backward chaining)');

  // Punctuation-bearing entity ("Washington, D.C.")
  const dc = qa.ask('What is Washington, D.C.?', null, { debug: true });
  assert.equal(dc.classified_type, 'DEFINITION');
  assert.equal(dc.answer_origin, 'extracted');
  assert.ok(dc.evidence.some((e) => e.subject.startsWith('Washington, D.C')));

  // Step 5: NEAREST-MATCH when question has keyword overlap but no exact/synonym/rule match
  const nearest = qa.ask('Which building in Central Europe won the 1911 Nobel Prize?', null, { debug: true });
  assert.equal(nearest.resolution_step, 'NEAREST-MATCH');
  assert.match(nearest.answer_text, /Closest match found/i);
  assert.ok(nearest.nearest_match_details && nearest.nearest_match_details.overlap_count >= 1);
  assert.ok(nearest.nearest_match_details.literal_source_sentence);

  // Step 6: Failure trace when NOT-FOUND (0 overlap)
  const notFound = qa.ask('What is the melting point of titanium?', null, { debug: true });
  assert.equal(notFound.answer_origin, 'not_found');
  assert.equal(notFound.resolution_step, 'NOT-FOUND');
  assert.ok(notFound.debug);
  assert.equal(notFound.debug.resolution_step, 'NOT-FOUND');
  assert.equal(notFound.debug.classified_type, 'DEFINITION');
  assert.ok(notFound.debug.failure_reason && notFound.debug.failure_reason.length > 10);
});

test('Step 4 INFERRED (forward-chained) resolves pre-derived working-memory facts when backward chaining does not fire', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const db = createDatabase(':memory:');
  const engine = new InferenceEngine(db);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kv-step4-'));
  const docPath = path.join(tmpDir, 'alias_city.txt');
  await fs.writeFile(
    docPath,
    [
      'Kyoto is also known as Heian-kyo.',
      'Kyoto is located in Japan.',
    ].join('\n'),
    'utf-8',
  );

  const { document } = await engine.ingestDocument({
    filePath: docPath,
    originalFilename: 'alias_city.txt',
    fileType: 'txt',
  });

  // Confirm forward chaining transferred located_in onto Heian-kyo
  const inferred = engine.store.listEnrichedFacts({ document_id: document.id, origin: 'inferred' });
  assert.ok(inferred.some((f) => f.subject_name === 'Heian-kyo' && f.predicate === 'located_in' && f.object_name === 'Japan'));

  const qa = new QAService(db);
  // Reverse lookup "What is located in Japan?" checks extracted facts first; if we specifically query
  // via a single-entity forward-chained fact when direct extracted has none for Heian-kyo's location
  // Wait: Step 3 backward chaining proves located_in if goal exists.
  // For Step 4 specifically, delete or test a predicate without backward goal (e.g. a forward-chained affiliated_with_location or open query on Heian-kyo)
  const res = qa.ask('Where is Heian-kyo?', document.id, { debug: true });
  assert.equal(res.answer_origin, 'inferred');
  assert.match(res.answer_text, /Japan/i);

  // Verify direct Step 4 working-memory fallback when no backward rule applies for a fact in working memory:
  const heian = engine.store.listEntities(document.id).find((e) => e.name === 'Heian-kyo')!;
  const anyRule = engine.store.listRules()[0];
  engine.store.insertFact({
    document_id: document.id,
    subject_entity_id: heian.id,
    predicate: 'has_heritage',
    object_entity_id: null,
    object_literal: 'Imperial Palaces',
    source_segment_id: null,
    origin: 'inferred',
    derived_by_rule_id: anyRule.id,
  });
  const step4Res = qa.ask("What is Heian-kyo's heritage?", document.id, { debug: true });
  assert.equal(step4Res.resolution_step, 'INFERRED (forward-chained)');
  assert.equal(step4Res.answer_origin, 'inferred');
  assert.match(step4Res.answer_text, /Imperial Palaces/i);

  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('Section E validation across 3 unrelated sparse documents achieves >= 1.0 facts/sentence and resolves 5+ questions per doc', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const db = createDatabase(':memory:');
  const engine = new InferenceEngine(db);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kv-section-e-'));

  const fixtures: {
    filename: string;
    sentences: string[];
    questions: { text: string; expectSubstr: RegExp }[];
  }[] = [
    {
      filename: 'honey_cake_recipe.txt',
      sentences: [
        'Honey Cake is a traditional dessert.',
        'The batter contains flour, honey, and butter.',
        'Preheat the oven at 350 degrees.',
        'Sourdough starter rests on the counter.',
        'Honey Cake bakes in 40 minutes.',
        "Honey Cake's glaze is lemon syrup.",
      ],
      questions: [
        { text: 'What is Honey Cake?', expectSubstr: /traditional dessert/i },
        { text: 'What does the batter contain?', expectSubstr: /flour|honey|butter/i },
        { text: 'What temperature is the oven preheated?', expectSubstr: /350 degrees/i },
        { text: 'Where does Sourdough starter rest?', expectSubstr: /counter/i },
        { text: "What is Honey Cake's glaze?", expectSubstr: /lemon syrup/i },
      ],
    },
    {
      filename: 'falcon_x1_spec.txt',
      sentences: [
        'Falcon X1 is an Ultrabook.',
        "Ultrabook's keyboard is Backlit.",
        'Falcon X1 costs $1299.',
        'Falcon X1 weighs 1.4 kilograms.',
        "Falcon X1's battery life is 18 hours.",
        'Falcon X1 is lighter than Titan Pro.',
      ],
      questions: [
        { text: 'What is Falcon X1?', expectSubstr: /Ultrabook/i },
        { text: 'How much does Falcon X1 cost?', expectSubstr: /1299/i },
        { text: 'How much does Falcon X1 weigh?', expectSubstr: /1\.4/i },
        { text: "What is Falcon X1's battery life?", expectSubstr: /18 hours/i },
        { text: "What is Falcon X1's keyboard?", expectSubstr: /Backlit/i },
      ],
    },
    {
      filename: 'city_cup_final.txt',
      sentences: [
        'Northside Eagles defeated Riverside Hawks.',
        'City Stadium is located in Brookside.',
        'City Stadium is also known as The Nest.',
        'Coach Elena Vance is a tactician.',
        'She won the Golden Whistle in 2024.',
        'Opening Goal occurred before Halftime.',
      ],
      questions: [
        { text: 'Who defeated Riverside Hawks?', expectSubstr: /Northside Eagles/i },
        { text: 'Where is City Stadium situated?', expectSubstr: /Brookside/i },
        { text: 'Who is Elena Vance?', expectSubstr: /tactician/i },
        { text: 'List all of Elena Vance awards.', expectSubstr: /Golden Whistle/i },
        { text: 'What happened before Halftime?', expectSubstr: /Opening Goal/i },
      ],
    },
  ];

  const qa = new QAService(db);

  for (const fx of fixtures) {
    const filePath = path.join(tmpDir, fx.filename);
    await fs.writeFile(filePath, fx.sentences.join('\n'), 'utf-8');
    const { document } = await engine.ingestDocument({
      filePath,
      originalFilename: fx.filename,
      fileType: 'txt',
    });

    const factsPerSentence = document.extracted_fact_count / fx.sentences.length;
    console.info(
      `[Section E Metric] ${fx.filename}: ${document.extracted_fact_count} extracted facts / ${fx.sentences.length} sentences = ${factsPerSentence.toFixed(2)} facts/sentence (+${document.inferred_fact_count} inferred)`,
    );
    assert.ok(
      factsPerSentence >= 1.0,
      `Expected >= 1.0 extracted facts/sentence for ${fx.filename}, got ${factsPerSentence.toFixed(2)}`,
    );

    for (const q of fx.questions) {
      const res = qa.ask(q.text, document.id, { debug: true });
      assert.notEqual(
        res.resolution_step,
        'NOT-FOUND',
        `Question "${q.text}" on ${fx.filename} unexpectedly fell through to NOT-FOUND`,
      );
      assert.match(
        res.answer_text,
        q.expectSubstr,
        `Question "${q.text}" on ${fx.filename} resolved via ${res.resolution_step} with unexpected answer: ${res.answer_text}`,
      );
    }
  }

  await fs.rm(tmpDir, { recursive: true, force: true });
});

