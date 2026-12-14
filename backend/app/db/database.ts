/**
 * Database layer using Node's built-in `node:sqlite` (DatabaseSync) with a thin
 * repository abstraction.
 *
 * Architectural choice (per Section 3): Instead of a heavy ORM or external DB
 * server, we use embedded SQLite (`node:sqlite`) with explicit parameterized SQL
 * statements and strict TypeScript/Zod mapping. This guarantees deterministic,
 * zero-setup local persistence with full relational integrity, foreign keys,
 * and indexes on every lookup column.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';

let singletonDb: DatabaseSync | null = null;

export function createDatabase(dbPath: string = config.dbPath): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  initSchema(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!singletonDb) {
    singletonDb = createDatabase(config.dbPath);
  }
  return singletonDb;
}

export function setDbForTesting(db: DatabaseSync): void {
  singletonDb = db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL CHECK(file_type IN ('pdf', 'docx', 'txt')),
      upload_date TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      raw_text_path TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('processing', 'ready', 'error')),
      error_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS text_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      paragraph_index INTEGER NOT NULL DEFAULT 0,
      sentence_index INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS entities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('person', 'organization', 'location', 'date', 'concept', 'other')),
      first_seen_segment_id INTEGER,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (first_seen_segment_id) REFERENCES text_segments(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      condition_pattern TEXT NOT NULL,
      conclusion_pattern TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 10
    );

    CREATE TABLE IF NOT EXISTS facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      subject_entity_id INTEGER NOT NULL,
      predicate TEXT NOT NULL,
      object_entity_id INTEGER,
      object_literal TEXT,
      source_segment_id INTEGER,
      origin TEXT NOT NULL CHECK(origin IN ('extracted', 'inferred')),
      derived_by_rule_id INTEGER,
      confidence REAL NOT NULL DEFAULT 1.0,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_entity_id) REFERENCES entities(id) ON DELETE CASCADE,
      FOREIGN KEY (object_entity_id) REFERENCES entities(id) ON DELETE SET NULL,
      FOREIGN KEY (source_segment_id) REFERENCES text_segments(id) ON DELETE SET NULL,
      FOREIGN KEY (derived_by_rule_id) REFERENCES rules(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS questions_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER,
      question_text TEXT NOT NULL,
      classified_type TEXT NOT NULL,
      answer_text TEXT NOT NULL,
      answer_origin TEXT NOT NULL CHECK(answer_origin IN ('extracted', 'inferred', 'not_found')),
      resolution_step TEXT,
      evidence_fact_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS inference_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER,
      rule_id INTEGER,
      facts_used TEXT NOT NULL DEFAULT '[]',
      fact_produced_id INTEGER,
      chaining_type TEXT NOT NULL CHECK(chaining_type IN ('forward', 'backward')),
      step_number INTEGER NOT NULL,
      step_detail TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (question_id) REFERENCES questions_log(id) ON DELETE CASCADE,
      FOREIGN KEY (rule_id) REFERENCES rules(id) ON DELETE SET NULL,
      FOREIGN KEY (fact_produced_id) REFERENCES facts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS keyword_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      keyword TEXT NOT NULL,
      fact_id INTEGER,
      segment_id INTEGER,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (fact_id) REFERENCES facts(id) ON DELETE CASCADE,
      FOREIGN KEY (segment_id) REFERENCES text_segments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS suggested_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      question_type TEXT NOT NULL,
      topic_entity TEXT,
      origin TEXT NOT NULL CHECK(origin IN ('extracted', 'inferred')),
      rule_name TEXT,
      source_fact_ids TEXT NOT NULL DEFAULT '[]',
      priority INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingestion_jobs (
      job_id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      stage TEXT NOT NULL,
      progress INTEGER NOT NULL,
      message TEXT NOT NULL,
      completed_stages TEXT NOT NULL DEFAULT '[]',
      document_id INTEGER,
      error_reason TEXT,
      updated_at TEXT NOT NULL
    );

    -- Indexes on all foreign keys and lookup columns (Section 5)
    CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
    CREATE INDEX IF NOT EXISTS idx_segments_doc ON text_segments(document_id);
    CREATE INDEX IF NOT EXISTS idx_segments_page ON text_segments(document_id, page_number);
    CREATE INDEX IF NOT EXISTS idx_entities_doc ON entities(document_id);
    CREATE INDEX IF NOT EXISTS idx_entities_name ON entities(name);
    CREATE INDEX IF NOT EXISTS idx_entities_doc_name ON entities(document_id, name);
    CREATE INDEX IF NOT EXISTS idx_entities_first_seg ON entities(first_seen_segment_id);
    CREATE INDEX IF NOT EXISTS idx_facts_doc ON facts(document_id);
    CREATE INDEX IF NOT EXISTS idx_facts_subject ON facts(subject_entity_id);
    CREATE INDEX IF NOT EXISTS idx_facts_object_entity ON facts(object_entity_id);
    CREATE INDEX IF NOT EXISTS idx_facts_predicate ON facts(predicate);
    CREATE INDEX IF NOT EXISTS idx_facts_origin ON facts(origin);
    CREATE INDEX IF NOT EXISTS idx_facts_doc_pred_origin ON facts(document_id, predicate, origin);
    CREATE INDEX IF NOT EXISTS idx_facts_source_seg ON facts(source_segment_id);
    CREATE INDEX IF NOT EXISTS idx_facts_rule ON facts(derived_by_rule_id);
    CREATE INDEX IF NOT EXISTS idx_rules_priority ON rules(priority);
    CREATE INDEX IF NOT EXISTS idx_inf_log_question ON inference_log(question_id);
    CREATE INDEX IF NOT EXISTS idx_inf_log_rule ON inference_log(rule_id);
    CREATE INDEX IF NOT EXISTS idx_inf_log_fact_prod ON inference_log(fact_produced_id);
    CREATE INDEX IF NOT EXISTS idx_inf_log_type ON inference_log(chaining_type);
    CREATE INDEX IF NOT EXISTS idx_questions_doc ON questions_log(document_id);
    CREATE INDEX IF NOT EXISTS idx_questions_created ON questions_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_keyword_doc ON keyword_index(document_id);
    CREATE INDEX IF NOT EXISTS idx_keyword_term ON keyword_index(keyword);
    CREATE INDEX IF NOT EXISTS idx_keyword_term_doc ON keyword_index(keyword, document_id);
    CREATE INDEX IF NOT EXISTS idx_keyword_fact ON keyword_index(fact_id);
    CREATE INDEX IF NOT EXISTS idx_keyword_seg ON keyword_index(segment_id);
    CREATE INDEX IF NOT EXISTS idx_suggested_doc ON suggested_questions(document_id);
  `);

  // Idempotent migration for existing databases missing resolution_step
  const qCols = db.prepare(`PRAGMA table_info(questions_log)`).all() as { name: string }[];
  if (!qCols.some((c) => c.name === 'resolution_step')) {
    db.exec(`ALTER TABLE questions_log ADD COLUMN resolution_step TEXT;`);
  }
}
