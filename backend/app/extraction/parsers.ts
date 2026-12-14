/**
 * Document Parsers (PDF, DOCX, TXT) & Rule-Based Sentence Segmentation.
 *
 * Classical-AI / Algorithmic Implementation:
 * - File decoding uses format readers only (`pdfjs-dist` for PDF, `jszip` XML
 *   extraction for DOCX, `fs.readFile` for TXT).
 * - Sentence boundary detection uses deterministic regex with abbreviation
 *   guards — zero NLP tokenizers or ML sentence splitters.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import type { FileType } from '../db/models.ts';

export interface ParsedSegmentInput {
  page_number: number;
  paragraph_index: number;
  sentence_index: number;
  text: string;
}

export interface ParsedDocumentResult {
  file_type: FileType;
  page_count: number;
  raw_text: string;
  segments: ParsedSegmentInput[];
}

const ABBREVIATIONS = [
  'Mr',
  'Mrs',
  'Ms',
  'Dr',
  'Prof',
  'Sr',
  'Jr',
  'Inc',
  'Corp',
  'Ltd',
  'Co',
  'St',
  'No',
  'Fig',
  'Eq',
  'Vol',
  'vs',
  'etc',
  'al',
  'e.g',
  'i.e',
  'U.S',
  'U.K',
];

const DOT_SENTINEL = '\uE000';

/**
 * Rule-based sentence boundary detector with abbreviation and decimal guards.
 */
export function splitIntoSentences(paragraph: string): string[] {
  const cleaned = paragraph.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  let guarded = cleaned;

  // Guard decimal numbers like 3.14 or 2020.5
  guarded = guarded.replace(/(\d)\.(\d)/g, `$1${DOT_SENTINEL}$2`);

  // Guard multi-dot acronyms like U.S.A. or e.g. or i.e.
  guarded = guarded.replace(/\b([A-Za-z])\.([A-Za-z])\./g, `$1${DOT_SENTINEL}$2${DOT_SENTINEL}`);

  // Guard known abbreviations followed by a period
  for (const abbr of ABBREVIATIONS) {
    const escaped = abbr.replace(/\./g, '\\.');
    const regex = new RegExp(`\\b(${escaped})\\.`, 'g');
    guarded = guarded.replace(regex, (_m, p1: string) => {
      return `${p1.replace(/\./g, DOT_SENTINEL)}${DOT_SENTINEL}`;
    });
  }

  // Split on sentence-ending punctuation followed by whitespace + uppercase/quote/digit or end
  const rawParts = guarded
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“‘(])/)
    .map((part) => part.replace(new RegExp(DOT_SENTINEL, 'g'), '.').trim())
    .filter((part) => part.length > 0);

  return rawParts;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)));
}

function paragraphsToSegments(
  pages: { page_number: number; paragraphs: string[] }[],
): ParsedSegmentInput[] {
  const segments: ParsedSegmentInput[] = [];
  for (const page of pages) {
    page.paragraphs.forEach((para, pIdx) => {
      const sentences = splitIntoSentences(para);
      sentences.forEach((sentence, sIdx) => {
        segments.push({
          page_number: page.page_number,
          paragraph_index: pIdx,
          sentence_index: sIdx,
          text: sentence,
        });
      });
    });
  }
  return segments;
}

export async function parseTxtBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  const text = buffer.toString('utf-8').replace(/\r\n/g, '\n').trim();
  if (!text) {
    throw new Error('TXT document is empty or contains no readable text.');
  }

  const rawPages = text.includes('\f') ? text.split('\f') : [text];
  const pages = rawPages.map((pageText, index) => ({
    page_number: index + 1,
    paragraphs: pageText
      .split(/\n{2,}|\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0),
  }));

  const segments = paragraphsToSegments(pages);
  if (segments.length === 0) {
    throw new Error('No readable sentences found in TXT document.');
  }

  return {
    file_type: 'txt',
    page_count: pages.length,
    raw_text: text,
    segments,
  };
}

export async function parseDocxBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Corrupt or invalid DOCX archive.');
  }

  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Invalid DOCX structure: missing word/document.xml.');
  }

  const xml = await docXmlFile.async('string');
  const pages: { page_number: number; paragraphs: string[] }[] = [
    { page_number: 1, paragraphs: [] },
  ];

  // Match paragraph elements in document.xml
  const pMatches = xml.match(/<w:p[\s\S]*?<\/w:p>/g) || [];
  let currentPage = 1;

  for (const pXml of pMatches) {
    if (pXml.includes('w:type="page"')) {
      currentPage += 1;
      if (!pages.find((p) => p.page_number === currentPage)) {
        pages.push({ page_number: currentPage, paragraphs: [] });
      }
    }

    const textMatches = pXml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    const joined = textMatches
      .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')))
      .join('')
      .trim();

    if (joined) {
      let targetPage = pages.find((p) => p.page_number === currentPage);
      if (!targetPage) {
        targetPage = { page_number: currentPage, paragraphs: [] };
        pages.push(targetPage);
      }
      targetPage.paragraphs.push(joined);
    }
  }

  const nonEmptyPages = pages.filter((p) => p.paragraphs.length > 0);
  if (nonEmptyPages.length === 0) {
    throw new Error('DOCX file contains no extractable paragraph text.');
  }

  const segments = paragraphsToSegments(nonEmptyPages);
  const raw_text = nonEmptyPages
    .map((p) => p.paragraphs.join('\n'))
    .join('\n\f\n');

  return {
    file_type: 'docx',
    page_count: nonEmptyPages.length,
    raw_text,
    segments,
  };
}

export async function parsePdfBuffer(buffer: Buffer): Promise<ParsedDocumentResult> {
  let pdfjsLib: typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  try {
    pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  } catch (err) {
    throw new Error(
      `PDF parser initialization failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let doc;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    doc = await loadingTask.promise;
  } catch {
    throw new Error('Corrupt or unreadable PDF file.');
  }

  const numPages = doc.numPages;
  if (!numPages || numPages < 1) {
    throw new Error('PDF contains zero pages.');
  }

  const pages: { page_number: number; paragraphs: string[] }[] = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const textItem = item as { str: string; transform?: number[]; hasEOL?: boolean };
      const y = textItem.transform ? Math.round(textItem.transform[5]) : null;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
        }
        currentLine = textItem.str;
      } else {
        currentLine += (currentLine && !currentLine.endsWith(' ') && !textItem.str.startsWith(' ') ? ' ' : '') + textItem.str;
      }
      lastY = y;
      if (textItem.hasEOL) {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
        }
        currentLine = '';
        lastY = null;
      }
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }

    // Group contiguous lines into paragraphs; keep line breaks that look like paragraphs
    const pageText = lines.join(' ').replace(/\s+/g, ' ').trim();
    const paragraphs = pageText
      ? pageText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
      : [];

    pages.push({
      page_number: pageNum,
      paragraphs,
    });
  }

  const segments = paragraphsToSegments(pages);
  if (segments.length === 0) {
    throw new Error('PDF contains no extractable text (possibly scanned image-only PDF).');
  }

  const raw_text = pages
    .map((p) => p.paragraphs.join('\n'))
    .join('\n\f\n');

  return {
    file_type: 'pdf',
    page_count: numPages,
    raw_text,
    segments,
  };
}

export async function parseDocumentFile(filePath: string, originalFilename: string): Promise<ParsedDocumentResult> {
  const ext = path.extname(originalFilename).toLowerCase();
  const buffer = await fs.readFile(filePath);

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty (0 bytes).');
  }

  if (ext === '.txt') return parseTxtBuffer(buffer);
  if (ext === '.docx') return parseDocxBuffer(buffer);
  if (ext === '.pdf') return parsePdfBuffer(buffer);

  throw new Error(`Unsupported file extension: ${ext}. Only PDF, DOCX, and TXT are supported.`);
}
