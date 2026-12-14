/**
 * Sample Document Fixture Generator & Initial Knowledge Base Seeder (Section 16).
 *
 * Generates real TXT, PDF (valid multi-page PDF 1.4), and DOCX (valid OpenXML
 * ZIP with word/document.xml) files for both `marie_curie` and `acme_corp`,
 * ingests the primary TXT documents if the Knowledge Base is empty, runs
 * forward chaining, and seeds initial questions covering every classified type.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { config, ensureRuntimeDirs } from '../config.ts';
import { getDb } from './database.ts';
import { InferenceEngine } from '../reasoning/inference_engine.ts';
import { QAService } from '../qa/qa_service.ts';
import { ensureSeededRules } from '../reasoning/rules.ts';

export const MARIE_CURIE_TEXT = `Marie Curie was born in 1867 in Warsaw.
Warsaw is located in Poland.
Poland is part of Central Europe.
Marie Curie is a physicist.
Marie Curie is a chemist.
Marie Curie has Polish-French nationality.
Marie Curie studied at the University of Paris.
University of Paris is located in Paris.
Paris is located in France.
Marie Curie is the founder of the Curie Institute.
Marie Curie discovered radium.
Marie Curie discovered polonium.
Marie Curie won the Nobel Prize in Physics in 1903.
Marie Curie won the Nobel Prize in Chemistry in 1911.
Radioactivity research caused major advances in medical imaging.`;

export const ACME_CORP_TEXT = `Acme Corp is a technology corporation.
Acme Corp was founded in 2012 in Austin.
Austin is located in Texas.
Texas is part of the United States.
Elena Vance is the CEO of Acme Corp.
Acme Robotics is a subsidiary of Acme Corp.
Acme Corp produces Quantum Sensors.
Acme Corp launched the Horizon Platform in 2020.
Acme Corp's revenue grew because Acme Corp launched a new product line in 2020.
Supply chain automation caused faster delivery times.
Faster delivery times caused higher customer retention.`;

export const ALAN_TURING_TEXT = `Alan Turing was born in 1912 in London.
London is located in England.
England is part of United Kingdom.
United Kingdom is located in Europe.
Alan Turing is a mathematician.
Alan Turing is a computer scientist.
Alan Turing studied at University of Cambridge.
University of Cambridge is located in Cambridge.
Cambridge is located in England.
Alan Turing works at Bletchley Park.
Bletchley Park is located in England.
Alan Turing developed the Turing machine.
Alan Turing discovered the Entscheidungsproblem limits.
Alan Turing won the Smith Prize in 1936.
Codebreaking research caused faster Allied victory.`;

export const WORLD_LANDMARKS_TEXT = `Washington, D.C. is the capital of the United States.
Paris is the capital of France.
Tokyo is the capital of Japan.
The United States is located in North America.
France is located in Europe.
Japan is located in Asia.
The Eiffel Tower is located in Paris.
Mount Everest is located in Nepal.
Nepal is located in Asia.
Mount Everest is the tallest mountain in the world.
Albert Einstein is a physicist.
Albert Einstein was born in 1879 in Ulm.
Ulm is located in Germany.
Germany is located in Europe.
Albert Einstein developed the theory of relativity.
Thomas Edison is an inventor.
Thomas Edison invented the light bulb.
The Amazon River is located in South America.`;

export const SEEDED_TEST_QUESTIONS: {
  question: string;
  expectedType: string;
  expectedOrigin: 'extracted' | 'inferred' | 'not_found';
}[] = [
  { question: 'Who is Marie Curie?', expectedType: 'DEFINITION', expectedOrigin: 'extracted' },
  { question: 'Where was Marie Curie born?', expectedType: 'LOCATION', expectedOrigin: 'extracted' },
  { question: "Is Marie Curie's birthplace in Poland?", expectedType: 'YES_NO', expectedOrigin: 'inferred' },
  { question: 'What did Marie Curie discover?', expectedType: 'ATTRIBUTE', expectedOrigin: 'extracted' },
  { question: "List all of Marie Curie's awards.", expectedType: 'LIST', expectedOrigin: 'extracted' },
  { question: 'When was Marie Curie born?', expectedType: 'TEMPORAL', expectedOrigin: 'extracted' },
  { question: 'Is Warsaw located in Central Europe?', expectedType: 'YES_NO', expectedOrigin: 'inferred' },
  { question: 'Did Marie Curie study in France?', expectedType: 'YES_NO', expectedOrigin: 'inferred' },
  { question: 'Is Marie Curie affiliated with Curie Institute?', expectedType: 'YES_NO', expectedOrigin: 'inferred' },
  { question: 'What is Acme Corp?', expectedType: 'DEFINITION', expectedOrigin: 'extracted' },
  { question: 'When was Acme Corp founded?', expectedType: 'TEMPORAL', expectedOrigin: 'extracted' },
  { question: "Why did Acme Corp's revenue grow?", expectedType: 'CAUSAL', expectedOrigin: 'extracted' },
  { question: 'Where is Acme Corp headquartered?', expectedType: 'LOCATION', expectedOrigin: 'extracted' },
  { question: 'Where is Acme Robotics affiliated?', expectedType: 'LOCATION', expectedOrigin: 'inferred' },
  { question: 'Is Acme Robotics affiliated with United States?', expectedType: 'YES_NO', expectedOrigin: 'inferred' },
  { question: 'What did Supply chain automation cause?', expectedType: 'CAUSAL', expectedOrigin: 'extracted' },
  { question: 'What is the melting point of titanium?', expectedType: 'DEFINITION', expectedOrigin: 'not_found' },
];

function escapePdfText(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Build a minimal, standards-compliant multi-page PDF 1.4 buffer so `pdfjs-dist`
 * parses real pages, lines, and coordinates.
 */
export function buildPdfBuffer(pagesLines: string[][]): Buffer {
  const objects: string[] = [];

  // 1: Catalog, 2: Pages, 3: Font (Helvetica)
  const pageObjStart = 4;
  const kidsRefs: string[] = [];

  pagesLines.forEach((_, idx) => {
    const pageObjNum = pageObjStart + idx * 2;
    kidsRefs.push(`${pageObjNum} 0 R`);
  });

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs.join(' ')}] /Count ${pagesLines.length} >>\nendobj\n`);
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  pagesLines.forEach((lines, idx) => {
    const pageObjNum = pageObjStart + idx * 2;
    const contentObjNum = pageObjNum + 1;

    let stream = 'BT\n/F1 11 Tf\n';
    let y = 740;
    for (const line of lines) {
      stream += `1 0 0 1 54 ${y} Tm (${escapePdfText(line)}) Tj\n`;
      y -= 18;
    }
    stream += 'ET';

    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf-8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf-8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf-8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf-8');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function buildDocxBuffer(paragraphs: string[]): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );

  const pXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${escapeXml(p)}</w:t></w:r></w:p>`)
    .join('\n');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${pXml}
  </w:body>
</w:document>`,
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}

async function writeAtomic(targetPath: string, data: string | Buffer): Promise<void> {
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  if (typeof data === 'string') {
    await fs.writeFile(tmpPath, data, 'utf-8');
  } else {
    await fs.writeFile(tmpPath, data);
  }
  await fs.rename(tmpPath, targetPath);
}

export async function ensureSampleDocumentsOnDisk(): Promise<void> {
  ensureRuntimeDirs();

  const marieLines = MARIE_CURIE_TEXT.split('\n');
  const acmeLines = ACME_CORP_TEXT.split('\n');

  await writeAtomic(path.join(config.sampleDocsDir, 'marie_curie.txt'), MARIE_CURIE_TEXT);
  await writeAtomic(path.join(config.sampleDocsDir, 'acme_corp.txt'), ACME_CORP_TEXT);
  await writeAtomic(path.join(config.sampleDocsDir, 'alan_turing.txt'), ALAN_TURING_TEXT);
  await writeAtomic(path.join(config.sampleDocsDir, 'world_landmarks.txt'), WORLD_LANDMARKS_TEXT);

  // Split into 2 pages for PDF fixtures to test multi-page citation & viewer
  const mariePdf = buildPdfBuffer([marieLines.slice(0, 8), marieLines.slice(8)]);
  const acmePdf = buildPdfBuffer([acmeLines.slice(0, 6), acmeLines.slice(6)]);
  await writeAtomic(path.join(config.sampleDocsDir, 'marie_curie.pdf'), mariePdf);
  await writeAtomic(path.join(config.sampleDocsDir, 'acme_corp.pdf'), acmePdf);

  const marieDocx = await buildDocxBuffer(marieLines);
  const acmeDocx = await buildDocxBuffer(acmeLines);
  await writeAtomic(path.join(config.sampleDocsDir, 'marie_curie.docx'), marieDocx);
  await writeAtomic(path.join(config.sampleDocsDir, 'acme_corp.docx'), acmeDocx);
}

export async function seedInitialKnowledgeBase(): Promise<void> {
  await ensureSampleDocumentsOnDisk();

  const db = getDb();
  const engine = new InferenceEngine(db);
  ensureSeededRules(engine.store);

  const existingDocs = engine.store.listDocuments();
  if (existingDocs.length > 0) {
    return;
  }

  // Copy TXT fixtures into uploadDir and ingest them so DB has rich initial records
  const seedFiles = ['marie_curie.txt', 'acme_corp.txt', 'alan_turing.txt', 'world_landmarks.txt'];
  for (const fname of seedFiles) {
    const dest = path.join(config.uploadDir, `seed_${fname}`);
    await fs.copyFile(path.join(config.sampleDocsDir, fname), dest);
    await engine.ingestDocument({
      filePath: dest,
      originalFilename: fname,
      fileType: 'txt',
    });
  }

  // Seed initial questions so Dashboard, QA History, and Inference Visualizer
  // immediately showcase real extracted, inferred, and multi-hop proof traces.
  const qa = new QAService(db);
  qa.ask('Who is Marie Curie?', null);
  qa.ask("Is Marie Curie's birthplace in Poland?", null);
  qa.ask("Why did Acme Corp's revenue grow?", null);
  qa.ask('Is Acme Robotics affiliated with United States?', null);
  qa.ask('Is Eiffel Tower located in Europe?', null);
  qa.ask("Is Alan Turing's birthplace in Europe?", null);
}

// Allow running directly via `npx tsx backend/app/db/seed.ts`
if (import.meta.url === `file://${process.argv[1]}`) {
  seedInitialKnowledgeBase()
    .then(() => {
      console.log('KNOWLEDGEVAULT sample documents and knowledge base seeded.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
