import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  parseDocumentFile,
  splitIntoSentences,
} from '../app/extraction/parsers.ts';
import { extractFromSentence } from '../app/extraction/fact_extractor.ts';
import { ensureSampleDocumentsOnDisk } from '../app/db/seed.ts';
import { config } from '../app/config.ts';

test('splitIntoSentences respects abbreviation and decimal guards', () => {
  const input = 'Dr. Marie Curie won in 1903. Acme Corp. grew by 2.5 percent! Did she win?';
  const result = splitIntoSentences(input);
  assert.equal(result.length, 3);
  assert.equal(result[0], 'Dr. Marie Curie won in 1903.');
  assert.equal(result[1], 'Acme Corp. grew by 2.5 percent!');
  assert.equal(result[2], 'Did she win?');
});

test('parsers decode TXT, PDF, and DOCX sample documents with page numbers', async () => {
  await ensureSampleDocumentsOnDisk();

  const txtParsed = await parseDocumentFile(
    path.join(config.sampleDocsDir, 'marie_curie.txt'),
    'marie_curie.txt',
  );
  assert.equal(txtParsed.file_type, 'txt');
  assert.ok(txtParsed.segments.length >= 14);
  assert.equal(txtParsed.segments[0].page_number, 1);

  const pdfParsed = await parseDocumentFile(
    path.join(config.sampleDocsDir, 'marie_curie.pdf'),
    'marie_curie.pdf',
  );
  assert.equal(pdfParsed.file_type, 'pdf');
  assert.equal(pdfParsed.page_count, 2);
  assert.ok(pdfParsed.segments.some((s) => s.page_number === 1));
  assert.ok(pdfParsed.segments.some((s) => s.page_number === 2));

  const docxParsed = await parseDocumentFile(
    path.join(config.sampleDocsDir, 'acme_corp.docx'),
    'acme_corp.docx',
  );
  assert.equal(docxParsed.file_type, 'docx');
  assert.ok(docxParsed.segments.length >= 10);
  assert.ok(docxParsed.segments.some((s) => s.text.includes('Acme Corp')));
});

test('fact_extractor extracts expected triples across all templates', () => {
  const cases: {
    sentence: string;
    expected: { subject: string; predicate: string; object: string }[];
  }[] = [
    {
      sentence: 'Marie Curie was born in 1867 in Warsaw.',
      expected: [
        { subject: 'Marie Curie', predicate: 'born_year', object: '1867' },
        { subject: 'Marie Curie', predicate: 'born_in', object: 'Warsaw' },
      ],
    },
    {
      sentence: 'Warsaw is located in Poland.',
      expected: [{ subject: 'Warsaw', predicate: 'located_in', object: 'Poland' }],
    },
    {
      sentence: 'Poland is part of Central Europe.',
      expected: [{ subject: 'Poland', predicate: 'part_of', object: 'Central Europe' }],
    },
    {
      sentence: 'Marie Curie is a physicist.',
      expected: [{ subject: 'Marie Curie', predicate: 'is_a', object: 'physicist' }],
    },
    {
      sentence: 'Marie Curie has Polish-French nationality.',
      expected: [{ subject: 'Marie Curie', predicate: 'has_attribute', object: 'Polish-French nationality' }],
    },
    {
      sentence: 'Marie Curie is the founder of the Curie Institute.',
      expected: [
        { subject: 'Marie Curie', predicate: 'has_role', object: 'founder' },
        { subject: 'Marie Curie', predicate: 'role_of', object: 'Curie Institute' },
      ],
    },
    {
      sentence: 'Marie Curie discovered radium.',
      expected: [{ subject: 'Marie Curie', predicate: 'discovered', object: 'radium' }],
    },
    {
      sentence: 'Marie Curie won the Nobel Prize in Physics in 1903.',
      expected: [
        { subject: 'Marie Curie', predicate: 'won_award', object: 'Nobel Prize in Physics' },
        { subject: 'Nobel Prize in Physics', predicate: 'awarded_in', object: '1903' },
      ],
    },
    {
      sentence: "Acme Corp's revenue grew because Acme Corp launched a new product line in 2020.",
      expected: [
        {
          subject: "Acme Corp's revenue grew",
          predicate: 'caused_by',
          object: 'Acme Corp launched a new product line in 2020',
        },
        {
          subject: 'Acme Corp launched a new product line in 2020',
          predicate: 'causes',
          object: "Acme Corp's revenue grew",
        },
      ],
    },
    {
      sentence: 'Supply chain automation caused faster delivery times.',
      expected: [
        {
          subject: 'Supply chain automation',
          predicate: 'causes',
          object: 'faster delivery times',
        },
      ],
    },
  ];

  for (const c of cases) {
    const out = extractFromSentence(c.sentence);
    assert.equal(out.triples.length, c.expected.length, `Sentence: ${c.sentence}`);
    c.expected.forEach((exp, i) => {
      assert.equal(out.triples[i].subject, exp.subject);
      assert.equal(out.triples[i].predicate, exp.predicate);
      assert.equal(out.triples[i].object, exp.object);
    });
  }
});

test('fact_extractor handles broadened predicate synonyms and A is/was B fallback', () => {
  const situated = extractFromSentence('Curie Lab is situated in Paris.');
  assert.equal(situated.triples[0]?.predicate, 'located_in');
  assert.equal(situated.triples[0]?.object, 'Paris');

  const foundIn = extractFromSentence('Quantum Lab is found in Austin.');
  assert.equal(foundIn.triples[0]?.predicate, 'located_in');
  assert.equal(foundIn.triples[0]?.object, 'Austin');

  const belongsTo = extractFromSentence('Bavaria belongs to Germany.');
  assert.equal(belongsTo.triples[0]?.predicate, 'part_of');
  assert.equal(belongsTo.triples[0]?.object, 'Germany');

  const received = extractFromSentence('Marie Curie received the Davy Medal in 1903.');
  assert.equal(received.triples[0]?.predicate, 'won_award');
  assert.equal(received.triples[0]?.object, 'Davy Medal');
  assert.equal(received.triples[1]?.predicate, 'awarded_in');
  assert.equal(received.triples[1]?.object, '1903');

  const fallback = extractFromSentence('Titanium is corrosion-resistant.');
  assert.equal(fallback.triples.length, 1);
  assert.equal(fallback.triples[0].templateName, 'generic_copula_fallback');
  assert.equal(fallback.triples[0].subject, 'Titanium');
  assert.equal(fallback.triples[0].predicate, 'is');
  assert.equal(fallback.triples[0].object, 'corrosion-resistant');

  const negated = extractFromSentence('Titanium is not radioactive.');
  assert.equal(negated.triples.length, 0);
});

test('fact_extractor handles Section A general templates and Section B coreference/title folding', async () => {
  const { extractFromSegments } = await import('../app/extraction/fact_extractor.ts');

  // 1. Generic preposition fallback
  const prep = extractFromSentence('The trophy rests on the oak shelf.');
  assert.equal(prep.triples[0]?.predicate, 'prep_on');
  assert.equal(prep.triples[0]?.object, 'oak shelf');

  // 2. Possessive attribute
  const poss = extractFromSentence("Falcon X1's battery life is 18 hours.");
  assert.equal(poss.triples[0]?.subject, 'Falcon X1');
  assert.equal(poss.triples[0]?.predicate, 'has_battery_life');
  assert.equal(poss.triples[0]?.object, '18 hours');

  // 3. Numeric currency & quantity
  const price = extractFromSentence('Falcon X1 costs $1299.');
  assert.equal(price.triples[0]?.predicate, 'has_value_dollars');
  assert.equal(price.triples[0]?.object, '1299');

  const weight = extractFromSentence('Falcon X1 weighs 1.4 kilograms.');
  assert.equal(weight.triples[0]?.predicate, 'has_value_kilograms');
  assert.equal(weight.triples[0]?.object, '1.4');

  // 4. Superlative & comparative
  const sup = extractFromSentence('Mount Everest is the tallest mountain in the world.');
  assert.ok(sup.triples.some((t) => t.predicate === 'is_superlative_mountain' && t.object === 'true'));

  const comp = extractFromSentence('Falcon X1 is lighter than Titan Pro.');
  assert.equal(comp.triples[0]?.predicate, 'comparative_than');
  assert.equal(comp.triples[0]?.object, 'Titan Pro');

  // 5. Expanded date/time & relative ordering
  const century = extractFromSentence('The Renaissance emerged in the 14th century.');
  assert.equal(century.triples[0]?.predicate, 'occurred_in');
  assert.equal(century.triples[0]?.object, '14th century');

  const ordering = extractFromSentence('Preheating occurred before baking.');
  assert.equal(ordering.triples[0]?.subject, 'Preheating');
  assert.equal(ordering.triples[0]?.predicate, 'occurred_before');
  assert.equal(ordering.triples[0]?.object, 'baking');

  // 6. Expanded causal connectives
  const dueTo = extractFromSentence('Flight delays happened due to heavy fog.');
  assert.equal(dueTo.triples[0]?.predicate, 'caused_by');
  assert.equal(dueTo.triples[0]?.object, 'heavy fog');

  const ledTo = extractFromSentence('Heavy fog led to flight delays.');
  assert.equal(ledTo.triples[0]?.predicate, 'causes');
  assert.equal(ledTo.triples[0]?.object, 'flight delays');

  // 7. List/enumeration splitting
  const listCopula = extractFromSentence('Lizards, snakes, and turtles are reptiles.');
  assert.equal(listCopula.triples.length, 3);
  assert.deepEqual(
    listCopula.triples.map((t) => t.subject),
    ['Lizards', 'snakes', 'turtles'],
  );

  // 8. Coreference resolution + title folding across ordered segments
  const segRes = extractFromSegments([
    { id: 1, document_id: 1, page_number: 1, paragraph_index: 0, sentence_index: 0, text: 'Dr. Marie Curie is a physicist.' },
    { id: 2, document_id: 1, page_number: 1, paragraph_index: 0, sentence_index: 1, text: 'She discovered polonium and radium.' },
  ]);
  assert.equal(segRes[0].triples[0].subject, 'Marie Curie');
  assert.equal(segRes[1].triples.length, 2);
  assert.equal(segRes[1].triples[0].subject, 'Marie Curie');
  assert.equal(segRes[1].triples[0].object, 'polonium');
  assert.equal(segRes[1].triples[1].object, 'radium');
});

