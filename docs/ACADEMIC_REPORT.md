# KNOWLEDGEVAULT — Academic Technical Report

## (a) Problem Statement

Document Question Answering systems are increasingly built atop opaque generative Large Language Models and Retrieval-Augmented Generation (RAG) pipelines. While fluent, probabilistic text generation introduces unverified hallucinations, blends directly stated facts with statistical extrapolation, and cannot produce an exact, auditable logical proof for how an answer was derived. **KNOWLEDGEVAULT** addresses this problem by implementing an end-to-end, deterministic **symbolic-AI Document Question Answering System** that answers questions over uploaded PDF, DOCX, and TXT documents using structured knowledge representation, rule-based pattern extraction, keyword indexing, and formal forward/backward chaining inference.

---

## (b) Justification for Symbolic AI Over NLP / RAG

1. **Deterministic & Auditable Answers**: Given the same Knowledge Base and production rules, KNOWLEDGEVAULT produces the exact same answer and proof chain on every execution—zero temperature randomness or prompt sensitivity.
2. **Strict Provenance & Zero Hallucination**: Every answer is explicitly badged as either `EXTRACTED` (citing exact document name, page number, paragraph, and sentence), `INFERRED` (providing a numbered deductive proof trace naming every rule fired and base fact used), or `NOT FOUND` (explicitly declining to guess when no proof closes).
3. **Compliance with Project Constraints**: No LLMs, transformer models, word/sentence embeddings, vector databases, or semantic search APIs exist anywhere in the question-answering path.

---

## (c) Knowledge Representation Design

KNOWLEDGEVAULT uses a hybrid symbolic representation backed by 8 relational SQLite tables (`documents`, `text_segments`, `entities`, `facts`, `rules`, `inference_log`, `questions_log`, `keyword_index`):

- **Triple Example**:
  ```
  (subject: "Marie Curie", predicate: "born_in", object: "Warsaw")
  origin = "extracted", source_segment_id = 1
  ```
- **Entity Frame Example** (compiled dynamically for `Marie Curie`):
  ```json
  {
    "born_year": ["1867"],
    "born_in": ["Warsaw"],
    "is_a": ["physicist", "chemist"],
    "has_attribute": ["Polish-French nationality"],
    "studied_at": ["University of Paris"],
    "discovered": ["radium", "polonium"],
    "won_award": ["Nobel Prize in Physics", "Nobel Prize in Chemistry"]
  }
  ```
- **Production Rule Example**:
  ```
  Rule: birthplace_country_inference (priority 4)
  IF   (?x, born_in, ?y) AND (?y, located_in, ?z)
  THEN (?x, birthplace_in, ?z)
  ```

---

## (d) Fact-Extraction Algorithm (Worked Example)

1. **Format Decoding & Sentence Segmentation**: Raw text is extracted per page (`pdfjs-dist` / `jszip` / `fs`) and segmented using a deterministic abbreviation-guarded boundary regex (`Mr.`, `Dr.`, `Corp.`, decimals).
2. **Entity Candidate Detection**: Regex heuristics identify capitalized multi-word phrases and 4-digit dates, typing them as `person`, `organization`, `location`, `date`, `concept`, or `other`.
3. **Template Matching**:
   - **Input Sentence**: `"Marie Curie was born in 1867 in Warsaw."`
   - **Matched Template**: `born_year_and_location` (`/(.+?)\s+was\s+born\s+in\s+(\d{4})\s+in\s+([^.!?]+)/i`)
   - **Output Triples**:
     - `("Marie Curie", "born_year", "1867")` (`origin = "extracted"`)
     - `("Marie Curie", "born_in", "Warsaw")` (`origin = "extracted"`)
4. **Inverted Keyword Indexing**: Stopwords are stripped using a hardcoded `STOPWORDS` set, and content tokens (`marie`, `curie`, `born`, `1867`, `warsaw`) are stored in `keyword_index` referencing `fact_id` and `segment_id`.

---

## (e) Question-Processing Pipeline (Worked Example)

**Query**: `"Is Marie Curie's birthplace in Poland?"`

1. **Question Classification** (`question_classifier.ts`): Leading trigger `"Is ..."` maps to `YES_NO`.
2. **Entity & Keyword Extraction** (`query_builder.ts`): Possessive `'s` is stripped; longest-match entity lookup identifies `["Marie Curie", "Poland"]`; content keywords `["marie", "curie", "birthplace", "poland"]` are extracted.
3. **Query & Goal Construction**: Builds direct predicate filters `["born_in", "birthplace_in"]` and backward-chaining goal `(Marie Curie, birthplace_in, Poland)`.
4. **Resolution Order**:
   - Direct extracted lookup checks whether a single `extracted` fact contains both `Marie Curie` and `Poland` under `born_in`/`birthplace_in` -> none exists (`Marie Curie` is directly linked to `Warsaw`, not `Poland`).
   - Invokes **Backward Chaining** -> proves `(Marie Curie, birthplace_in, Poland)` via rule `birthplace_country_inference`!
5. **Template Answer Generation**: Renders `"Yes, because Marie Curie's birthplace is in Poland."` badged `INFERRED` with full citations.

---

## (f) Worked Chaining Examples on Sample Documents

### 1. Forward Chaining (Ingestion Time — Fixpoint)
On `acme_corp.txt`:
- **Pass 1**:
  - Rule `headquarters_location_inheritance` matches `(Acme Corp, headquartered_in, Austin)` AND `(Austin, located_in, Texas)` -> asserts `(Acme Corp, located_in, Texas)` (`origin = "inferred"`).
  - Rule `located_part_of_transitivity` matches `(Austin, located_in, Texas)` AND `(Texas, part_of, United States)` -> asserts `(Austin, located_in, United States)`.
- **Pass 2**:
  - Rule `headquarters_location_inheritance` matches `(Acme Corp, headquartered_in, Austin)` AND `(Austin, located_in, United States)` -> asserts `(Acme Corp, located_in, United States)`.
  - Rule `subsidiary_location_affiliation` matches `(Acme Robotics, subsidiary_of, Acme Corp)` AND `(Acme Corp, located_in, United States)` -> asserts `(Acme Robotics, affiliated_with_location, United States)`.
- **Pass 3**: 0 new triples added -> **Fixpoint reached**.

### 2. Backward Chaining (Live Q&A — Proof Tree)
**Goal**: `(Marie Curie, birthplace_in, Central Europe)`
1. Check `extracted` facts -> not directly present.
2. Unify goal with `birthplace_country_inference` conclusion `(?x, birthplace_in, ?z)` with `?x = "Marie Curie"`, `?z = "Central Europe"`.
3. Sub-goal 1: `(Marie Curie, born_in, ?y)` -> matches **Extracted Fact #2** `(Marie Curie, born_in, Warsaw)` (`marie_curie.txt, p.1`), binding `?y = "Warsaw"`.
4. Sub-goal 2: `(Warsaw, located_in, Central Europe)` -> unifies with `located_part_of_transitivity` (`(?x2, located_in, ?y2) AND (?y2, part_of, ?z2)`):
   - Sub-goal 2a: `(Warsaw, located_in, ?y2)` -> matches **Extracted Fact #3** `(Warsaw, located_in, Poland)`, binding `?y2 = "Poland"`.
   - Sub-goal 2b: `(Poland, part_of, Central Europe)` -> matches **Extracted Fact #4** `(Poland, part_of, Central Europe)`.
5. Proof closes -> returns `INFERRED` with complete hierarchical `ProofTraceNode` tree.

---

## (g) UI Pages Overview

1. **Dashboard**: KB metrics, Extracted/Inferred split bar, module cards, recent Q&A log.
2. **Upload**: Drag-and-drop PDF/DOCX/TXT ingestion with live 5-stage pipeline tracker.
3. **Document Library**: Card grid with counts, status, and cascade delete confirmation.
4. **Document Viewer**: Page/paragraph text with inline highlighted fact sentences and Entity Frame side panel.
5. **KB Explorer**: Interactive SVG Knowledge Graph, filterable Facts Table, and Rules Table.
6. **QA Chat**: Conversational Q&A with `EXTRACTED` / `INFERRED` / `NOT FOUND` badges and expandable evidence/traces.
7. **Inference Visualizer**: Step-by-step Backward Chaining Proof Tree and Forward Chaining Timeline.
8. **Methodology**: Academic overview and live rule catalog.

---

## (h) Seeded Production Rules (Plain English)

1. **`location_transitivity` (Priority 1)**: If X is located in Y and Y is located in Z, then X is located in Z.
2. **`located_part_of_transitivity` (Priority 2)**: If X is located in Y and Y is part of Z, then X is located in Z.
3. **`part_of_transitivity` (Priority 3)**: If X is part of Y and Y is part of Z, then X is part of Z.
4. **`birthplace_country_inference` (Priority 4)**: If person X was born in Y and Y is located in Z, then X has birthplace in Z.
5. **`headquarters_location_inheritance` (Priority 5)**: If organization X is headquartered in Y and Y is located in Z, then X is located in Z.
6. **`study_location_inheritance` (Priority 6)**: If person X studied at Y and Y is located in Z, then X studied in Z.
7. **`subsidiary_location_affiliation` (Priority 7)**: If X is a subsidiary of Y and Y is located in Z, then X is affiliated with location Z.
8. **`role_affiliation_inference` (Priority 8)**: If person X holds a role of organization Y, then X is affiliated with Y.
9. **`discovery_contribution_inference` (Priority 9)**: If X discovered Y, then X contributed to Y.
10. **`award_recognition_inference` (Priority 10)**: If X won award Y, then X is honored with Y.
11. **`causal_transitivity` (Priority 11)**: If X causes Y and Y causes Z, then X indirectly causes Z.
12. **`temporal_activity_inference` (Priority 12)**: If organization X was founded in year Y and launched Z, then X has been active since Y.

---

## (i) Limitations & Future Extensions

- **Finite Extraction Templates**: By design, regex templates cover structured declarative patterns; arbitrary idioms, coreference resolution across sentences ("She won..."), and complex subordinate clauses require explicit pattern extensions.
- **No Probabilistic Weighting**: Confidence scores are deterministic (`1.0` extracted, `0.95` inferred). Future extensions could incorporate Dempster-Shafer certainty factors, domain-specific synonym canonicalization tables, and user-editable rule authoring.
