# KNOWLEDGEVAULT — Intelligent Document Question Answering System

> **Turn Documents Into Discoverable Intelligence.**

KNOWLEDGEVAULT is a deterministic, classical symbolic-AI Document Question Answering and Knowledge Intelligence Platform. Users upload PDF, DOCX, or TXT documents (or paste sentences directly); the backend extracts structured `(subject, predicate, object)` triples and Entity Frames using explicit syntax/regex rules, builds an inverted keyword index in SQLite, materializes multi-hop inferences via fixpoint forward chaining, automatically generates verified answerable **Question Suggestions**, renders a live interactive **3D Knowledge Graph**, and answers natural-language queries with auditable backward-chaining proof traces—with **zero** LLMs, embeddings, vector stores, or RAG anywhere in the pipeline.

## Key Capabilities

1. **Deterministic Knowledge Extraction**: Parses PDF (`pdfjs-dist`), DOCX (`jszip`), and TXT documents into segmented sentences, structured triples, Entity Frames, and inverted keyword index postings.
2. **Intelligent Rule-Based Question Suggestions ("Questions You Can Ask")**: Deterministically analyzes extracted facts, reverse predicates, years/attributes, and inferred conclusions, verifies every candidate through read-only `QAService.dryRunAsk()`, and displays 5–10 guaranteed-answerable questions immediately after upload, inside the Document Viewer, and in Ask KnowledgeVault.
3. **Interactive 3D Knowledge Graph (`/graph`)**: Three.js WebGL spatial graph with composite entity nodes, category colors, extracted (gold) vs. inferred (green) directional arcs, camera focus/zoom/reset, optional node dragging, plus **Hierarchical Tree View** and **Relationship Explorer** modes and a full Node & Rule-Chain Inspector.
4. **Real-Time Ingestion Pipeline Tracking**: Live 8-stage job tracking (`received -> text_extraction -> fact_identification -> entity_identification -> relationship_construction -> kb_storage -> question_suggestion_generation -> ready`).
5. **Reasoning Lab (`/inference`), Analytics (`/analytics`), & Settings (`/settings`)**: Step-through backward proof trees, forward-chaining timelines, real SQLite analytics charts, persistent system configuration, and full Knowledge Base JSON export.

## Technology Stack

- **Backend**: Node.js 22+, TypeScript, Express.js (`server.ts`), Zod validation, Multer file uploads, embedded `node:sqlite` (`DatabaseSync`).
- **Frontend**: React 19, Vite, Tailwind CSS v4, Three.js (`OrbitControls` + `RoomEnvironment`), React Router (`React.lazy` + `ErrorBoundary`), Axios, Motion, Lucide icons.
- **Testing**: `node:test` + `tsx` (backend & 3D graph pure-logic unit tests), Vitest + React Testing Library (frontend component tests).

## Commands

```bash
npm install
npm run dev            # Starts unified Express + Vite app on http://localhost:3000
npm run test:backend   # Runs backend extraction, QA, reasoning, API, and suggester tests
npx tsx --test src/utils/knowledgeGraph3d.test.ts  # Runs 3D graph layout & tree tests
npm run test           # Runs Vitest React component tests
npm run lint           # Runs tsc --noEmit
npm run build          # Builds Vite production bundle
```

## Workspace Pages

1. **Overview (`/`)**: System metrics, provenance split, entity distribution, Suggested Questions quick-launch, and recent activity.
2. **Documents (`/documents`) & Viewer (`/viewer/:id`)**: Format filtering, sorting, annotated document pages, Entity Frame inspector, and document-scoped Question Suggestions.
3. **Upload Document (`/upload`)**: Drag-and-drop PDF/DOCX/TXT upload or direct paste with real 8-stage backend job polling and instant Suggested Questions.
4. **Ask KnowledgeVault (`/qa`)**: Document-scoped or repository-wide Q&A with Suggested Questions, `EXTRACTED` / `INFERRED` / `NOT FOUND` provenance badges, copy answer, proof inspection, and 3D Graph focus links.
5. **Knowledge Graph (`/graph`)**: Interactive 3D Knowledge Graph, Hierarchical Tree View, and Relationship Neighborhood Explorer.
6. **Knowledge Base (`/kb`)**: Facts table (JSON/CSV export), inverted keyword index search, and custom Horn-clause rule builder.
7. **Reasoning Lab (`/inference`)**: Step-by-step backward proof trees, forward-chaining logs, worked deduction walkthrough, and 3D Graph highlighting.
8. **Analytics (`/analytics`)**: Real SQLite charts for predicate distributions, entity types, query history, top connected nodes, and rule firings.
9. **Settings (`/settings`)**: Persistent SQLite configuration, Knowledge Base JSON export, batch forward-chaining replay, and Q&A history management.
