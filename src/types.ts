export type FileType = 'pdf' | 'docx' | 'txt';
export type DocumentStatus = 'processing' | 'ready' | 'error';
export type EntityType = 'person' | 'organization' | 'location' | 'date' | 'concept' | 'other';
export type FactOrigin = 'extracted' | 'inferred';
export type AnswerOrigin = 'extracted' | 'inferred' | 'not_found';
export type ResolutionStepLabel =
  | 'EXACT'
  | 'SYNONYM'
  | 'INFERRED (backward chaining)'
  | 'INFERRED (forward-chained)'
  | 'NEAREST-MATCH'
  | 'NOT-FOUND';
export type ChainingType = 'forward' | 'backward';
export type QuestionType =
  | 'DEFINITION'
  | 'ATTRIBUTE'
  | 'RELATIONSHIP'
  | 'TEMPORAL'
  | 'LOCATION'
  | 'CAUSAL'
  | 'YES_NO'
  | 'LIST';

export interface DocumentSummary {
  id: number;
  filename: string;
  file_type: FileType;
  upload_date: string;
  page_count: number;
  raw_text_path: string;
  status: DocumentStatus;
  error_reason: string | null;
  fact_count: number;
  extracted_fact_count: number;
  inferred_fact_count: number;
  entity_count: number;
  segment_count: number;
}

export interface EnrichedFact {
  id: number;
  document_id: number;
  subject_entity_id: number;
  predicate: string;
  object_entity_id: number | null;
  object_literal: string | null;
  source_segment_id: number | null;
  origin: FactOrigin;
  derived_by_rule_id: number | null;
  confidence: number;
  subject_name: string;
  subject_type: EntityType;
  object_name: string;
  object_type: EntityType | null;
  document_filename: string;
  page_number: number | null;
  paragraph_index: number | null;
  source_sentence: string | null;
  rule_name: string | null;
  rule_description: string | null;
  derived_from_fact_ids: number[];
}

export interface TextSegmentWithFacts {
  id: number;
  document_id: number;
  page_number: number;
  paragraph_index: number;
  sentence_index: number;
  text: string;
  facts: EnrichedFact[];
}

export interface EntityWithFrame {
  id: number;
  document_id: number;
  name: string;
  entity_type: EntityType;
  first_seen_segment_id: number | null;
  document_filename?: string;
  frame: Record<string, string[]>;
  fact_count: number;
}

export interface TriplePattern {
  subject: string;
  predicate: string;
  object: string;
}

export interface ProductionRule {
  id: number;
  name: string;
  description: string;
  condition_pattern: TriplePattern[];
  conclusion_pattern: TriplePattern;
  priority: number;
}

export interface KBStats {
  documents_count: number;
  entities_count: number;
  total_facts: number;
  extracted_facts: number;
  inferred_facts: number;
  rules_count: number;
  rules_fired_count: number;
  questions_count: number;
}

export interface EvidenceItem {
  fact_id: number;
  subject: string;
  predicate: string;
  object: string;
  origin: FactOrigin;
  document_id: number;
  document_filename: string;
  page_number: number | null;
  paragraph_index: number | null;
  source_sentence: string | null;
  rule_name?: string | null;
  rule_description?: string | null;
}

export interface ProofTraceNode {
  step_number: number;
  chaining_type: ChainingType;
  goal: string;
  status: 'base_fact' | 'inferred_by_rule' | 'failed';
  rule_name: string | null;
  rule_description: string | null;
  bindings: Record<string, string>;
  fact_id: number | null;
  fact_triple: string | null;
  source_citation: string | null;
  children: ProofTraceNode[];
}

export interface AskQuestionResponse {
  question_id: number;
  document_id: number | null;
  question_text: string;
  classified_type: QuestionType;
  answer_text: string;
  answer_origin: AnswerOrigin;
  resolution_step?: ResolutionStepLabel;
  nearest_match_details?: {
    overlap_count: number;
    matched_tokens: string[];
    literal_source_sentence: string | null;
  } | null;
  matched_entities: string[];
  keywords_used: string[];
  evidence: EvidenceItem[];
  proof_trace: ProofTraceNode[] | null;
  created_at: string;
}

export interface QuestionHistoryItem {
  id: number;
  document_id: number | null;
  question_text: string;
  classified_type: QuestionType;
  answer_text: string;
  answer_origin: AnswerOrigin;
  resolution_step?: ResolutionStepLabel | null;
  evidence_fact_ids: number[];
  created_at: string;
}

export interface InferenceTraceStep {
  id: number;
  question_id: number | null;
  rule_id: number | null;
  facts_used: number[];
  fact_produced_id: number | null;
  chaining_type: ChainingType;
  step_number: number;
  step_detail: {
    goal?: TriplePattern;
    bindings?: Record<string, string>;
    status?: 'matched_fact' | 'rule_applied' | 'subgoal_failed' | 'derived';
    message: string;
    rule_name?: string | null;
    depth?: number;
  } | null;
  created_at: string;
  rule_name: string | null;
  rule_description: string | null;
  used_facts: EnrichedFact[];
  produced_fact: EnrichedFact | null;
}

export interface ForwardLogStep {
  id: number;
  rule_id: number | null;
  facts_used: number[];
  fact_produced_id: number | null;
  chaining_type: 'forward';
  step_number: number;
  step_detail: {
    goal?: TriplePattern;
    bindings?: Record<string, string>;
    status?: string;
    message: string;
    rule_name?: string | null;
  } | null;
  created_at: string;
  rule_name: string | null;
  rule_description: string | null;
  produced_triple: string | null;
  used_triples: string[];
}

export interface KBSearchResult {
  query: string;
  keywords: string[];
  facts: EnrichedFact[];
  entities: EntityWithFrame[];
}

export interface CreateRulePayload {
  name: string;
  description: string;
  condition_pattern: TriplePattern[];
  conclusion_pattern: TriplePattern;
  priority?: number;
}

export interface SuggestedQuestionItem {
  id: number;
  document_id: number;
  document_filename?: string;
  question_text: string;
  question_type: QuestionType;
  topic_entity: string | null;
  origin: FactOrigin;
  rule_name: string | null;
  source_fact_ids: number[];
  priority: number;
  created_at: string;
}

export type IngestionStageKey =
  | 'received'
  | 'text_extraction'
  | 'fact_identification'
  | 'entity_identification'
  | 'relationship_construction'
  | 'kb_storage'
  | 'question_suggestion_generation'
  | 'ready'
  | 'error';

export interface IngestionJobStatus {
  job_id: string;
  filename: string;
  stage: IngestionStageKey;
  progress: number;
  message: string;
  completed_stages: IngestionStageKey[];
  document_id: number | null;
  error_reason: string | null;
  updated_at: string;
}

export interface AppSettings {
  max_backward_depth: number;
  max_graph_nodes: number;
  show_inferred_by_default: boolean;
  auto_forward_chain: boolean;
  default_graph_mode: '3d' | '2d' | 'tree' | 'explorer';
  suggestions_limit: number;
}

export interface GraphNodePayload {
  id: string;
  label: string;
  kind: 'document' | 'entity' | 'fact' | 'inferred';
  entity_type: EntityType | 'document' | 'fact' | 'inferred';
  document_id: number;
  document_filename: string;
  fact_count: number;
  extracted_count: number;
  inferred_count: number;
  frame: Record<string, string[]>;
  fact?: EnrichedFact | null;
}

export interface GraphEdgePayload {
  id: string;
  fact_id: number;
  source: string;
  target: string;
  predicate: string;
  origin: FactOrigin;
  document_id: number;
  document_filename: string;
  page_number: number | null;
  source_sentence: string | null;
  rule_name: string | null;
  rule_description: string | null;
  derived_from_fact_ids: number[];
}

export interface KnowledgeGraphResponse {
  documents: DocumentSummary[];
  nodes: GraphNodePayload[];
  edges: GraphEdgePayload[];
  facts: EnrichedFact[];
  entities: EntityWithFrame[];
  predicates: string[];
  rules: ProductionRule[];
  counts: {
    documents: number;
    entities: number;
    extracted_edges: number;
    inferred_edges: number;
  };
}

export interface AnalyticsDataResponse {
  summary: KBStats & {
    suggestions_count: number;
    answerable_rate: number;
  };
  documents_by_type: { file_type: string; count: number }[];
  entities_by_type: { entity_type: string; count: number }[];
  predicates_distribution: { predicate: string; extracted: number; inferred: number; total: number }[];
  questions_by_origin: { origin: AnswerOrigin; count: number }[];
  questions_by_type: { classified_type: string; count: number }[];
  questions_over_time: { date: string; count: number; extracted: number; inferred: number; not_found: number }[];
  top_entities: { name: string; entity_type: string; document_filename: string; fact_count: number }[];
  top_rules: { name: string; description: string; firings: number }[];
  recent_activity: {
    id: string;
    kind: 'document' | 'question' | 'inference';
    title: string;
    detail: string;
    origin?: string;
    timestamp: string;
  }[];
}


