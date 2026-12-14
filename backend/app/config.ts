import path from 'node:path';
import fs from 'node:fs';

const ROOT_DIR = process.cwd();

export const config = {
  port: Number(process.env.PORT || 3000),
  dbPath: path.resolve(
    ROOT_DIR,
    process.env.KNOWLEDGEVAULT_DB_PATH || './data/knowledgevault.db',
  ),
  uploadDir: path.resolve(
    ROOT_DIR,
    process.env.KNOWLEDGEVAULT_UPLOAD_DIR || './data/uploads',
  ),
  sampleDocsDir: path.resolve(ROOT_DIR, 'backend/sample_documents'),
  maxUploadBytes: 20 * 1024 * 1024, // 20 MB limit per Section 14
  allowedExtensions: new Set(['.pdf', '.docx', '.txt']),
};

export function ensureRuntimeDirs(): void {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  fs.mkdirSync(config.uploadDir, { recursive: true });
  fs.mkdirSync(config.sampleDocsDir, { recursive: true });
}
