/**
 * Inverted Keyword Index (Symbolic Keyword Search).
 *
 * Classical-AI Technique: Deterministic inverted index mapping normalized,
 * lowercased, stopword-filtered tokens to `segment_id` and `fact_id` rows in
 * SQLite. Explicitly NOT a semantic or vector/embedding index.
 */
import type { DatabaseSync } from 'node:sqlite';
import { tokenizeKeywords } from '../extraction/patterns.ts';

export class InvertedIndex {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  indexSegment(documentId: number, segmentId: number, text: string): number {
    const keywords = tokenizeKeywords(text);
    const stmt = this.db.prepare(
      `INSERT INTO keyword_index (document_id, keyword, fact_id, segment_id)
       VALUES (?, ?, NULL, ?)`,
    );
    let count = 0;
    for (const kw of keywords) {
      stmt.run(documentId, kw, segmentId);
      count += 1;
    }
    return count;
  }

  indexFact(
    documentId: number,
    factId: number,
    subject: string,
    predicate: string,
    object: string,
  ): number {
    const combined = `${subject} ${predicate.replace(/_/g, ' ')} ${object}`;
    const keywords = tokenizeKeywords(combined);
    const stmt = this.db.prepare(
      `INSERT INTO keyword_index (document_id, keyword, fact_id, segment_id)
       VALUES (?, ?, ?, NULL)`,
    );
    let count = 0;
    for (const kw of keywords) {
      stmt.run(documentId, kw, factId);
      count += 1;
    }
    return count;
  }

  /**
   * Search fact IDs matching the highest number of query keywords.
   */
  searchFactIds(keywords: string[], documentId: number | null = null): { fact_id: number; score: number }[] {
    if (keywords.length === 0) return [];
    const normalized = Array.from(new Set(keywords.map((k) => k.toLowerCase().trim()).filter(Boolean)));
    if (normalized.length === 0) return [];

    const placeholders = normalized.map(() => '?').join(', ');
    const params: (string | number)[] = [...normalized];
    let docClause = '';
    if (documentId !== null) {
      docClause = 'AND document_id = ?';
      params.push(documentId);
    }

    const sql = `
      SELECT fact_id, COUNT(DISTINCT keyword) as score
      FROM keyword_index
      WHERE fact_id IS NOT NULL
        AND keyword IN (${placeholders})
        ${docClause}
      GROUP BY fact_id
      ORDER BY score DESC, fact_id ASC
    `;
    const rows = this.db.prepare(sql).all(...params) as { fact_id: number; score: number }[];
    return rows;
  }

  searchSegmentIds(keywords: string[], documentId: number | null = null): { segment_id: number; score: number }[] {
    if (keywords.length === 0) return [];
    const normalized = Array.from(new Set(keywords.map((k) => k.toLowerCase().trim()).filter(Boolean)));
    if (normalized.length === 0) return [];

    const placeholders = normalized.map(() => '?').join(', ');
    const params: (string | number)[] = [...normalized];
    let docClause = '';
    if (documentId !== null) {
      docClause = 'AND document_id = ?';
      params.push(documentId);
    }

    const sql = `
      SELECT segment_id, COUNT(DISTINCT keyword) as score
      FROM keyword_index
      WHERE segment_id IS NOT NULL
        AND keyword IN (${placeholders})
        ${docClause}
      GROUP BY segment_id
      ORDER BY score DESC, segment_id ASC
    `;
    return this.db.prepare(sql).all(...params) as { segment_id: number; score: number }[];
  }
}
