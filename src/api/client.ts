import axios, { AxiosError } from 'axios';
import type {
  AnalyticsDataResponse,
  AppSettings,
  AskQuestionResponse,
  CreateRulePayload,
  DocumentSummary,
  EnrichedFact,
  EntityWithFrame,
  FactOrigin,
  ForwardLogStep,
  InferenceTraceStep,
  IngestionJobStatus,
  KBSearchResult,
  KBStats,
  KnowledgeGraphResponse,
  ProductionRule,
  QuestionHistoryItem,
  SuggestedQuestionItem,
  TextSegmentWithFacts,
} from '../types';

type ErrorListener = (message: string) => void;
let errorListener: ErrorListener | null = null;

export function registerApiErrorHandler(listener: ErrorListener | null): void {
  errorListener = listener;
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 30000,
});

// Single Axios response interceptor surfacing API errors as toasts (Section 14)
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ detail?: string; error_reason?: string }>) => {
    const detail =
      error.response?.data?.detail ||
      error.response?.data?.error_reason ||
      error.message ||
      'Request failed. Please try again.';
    if (errorListener) {
      errorListener(detail);
    }
    return Promise.reject(new Error(detail));
  },
);

export const documentsApi = {
  async list(): Promise<DocumentSummary[]> {
    const res = await apiClient.get<{ documents: DocumentSummary[] }>('/documents');
    return res.data.documents;
  },
  async get(id: number): Promise<DocumentSummary> {
    const res = await apiClient.get<DocumentSummary>(`/documents/${id}`);
    return res.data;
  },
  async getSegments(id: number, page = 1, limit = 60): Promise<{
    document: DocumentSummary;
    items: TextSegmentWithFacts[];
    total: number;
    page: number;
    limit: number;
    total_pages: number;
  }> {
    const res = await apiClient.get(`/documents/${id}/segments`, {
      params: { page, limit },
    });
    return res.data;
  },
  async getJobStatus(jobId: string): Promise<IngestionJobStatus | null> {
    const res = await apiClient.get<IngestionJobStatus>(`/documents/jobs/${jobId}`, {
      validateStatus: (status) => (status >= 200 && status < 300) || status === 404,
    });
    return res.status === 404 ? null : res.data;
  },
  async getSuggestions(id: number, refresh = false): Promise<SuggestedQuestionItem[]> {
    const res = await apiClient.get<{ suggestions: SuggestedQuestionItem[] }>(
      `/documents/${id}/suggestions`,
      { params: refresh ? { refresh: 'true' } : undefined },
    );
    return res.data.suggestions;
  },
  async upload(
    file: File,
    onProgress?: (percent: number) => void,
    jobId?: string,
  ): Promise<{
    document_id: number;
    status: string;
    error_reason: string | null;
    document: DocumentSummary;
    forward_chaining: {
      passes: number;
      inferred_count: number;
      steps_logged: number;
      fixpoint_reached: boolean;
    } | null;
    suggested_questions?: SuggestedQuestionItem[];
  }> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post('/documents/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      params: jobId ? { job_id: jobId } : undefined,
      onUploadProgress: (evt) => {
        if (onProgress && evt.total) {
          onProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
    return res.data;
  },
  async ingestText(
    payload: { title: string; text: string },
    jobId?: string,
  ): Promise<{
    document_id: number;
    status: string;
    error_reason: string | null;
    document: DocumentSummary;
    forward_chaining: {
      passes: number;
      inferred_count: number;
      steps_logged: number;
      fixpoint_reached: boolean;
    } | null;
    suggested_questions?: SuggestedQuestionItem[];
  }> {
    const res = await apiClient.post('/documents/ingest-text', payload, {
      params: jobId ? { job_id: jobId } : undefined,
    });
    return res.data;
  },
  async remove(id: number): Promise<void> {
    await apiClient.delete(`/documents/${id}`);
  },
};

export const kbApi = {
  async getStats(): Promise<KBStats> {
    const res = await apiClient.get<KBStats>('/kb/stats');
    return res.data;
  },
  async getGraph(params?: {
    document_id?: number | null;
    include_extracted?: boolean;
    include_inferred?: boolean;
    predicate?: string | null;
    max_facts?: number;
  }): Promise<KnowledgeGraphResponse> {
    const query: Record<string, string | number | boolean> = {};
    if (params?.document_id) query.document_id = params.document_id;
    if (params?.include_extracted !== undefined) query.include_extracted = params.include_extracted;
    if (params?.include_inferred !== undefined) query.include_inferred = params.include_inferred;
    if (params?.predicate) query.predicate = params.predicate;
    if (params?.max_facts) query.max_facts = params.max_facts;
    const res = await apiClient.get<KnowledgeGraphResponse>('/kb/graph', { params: query });
    return res.data;
  },
  async getAnalytics(): Promise<AnalyticsDataResponse> {
    const res = await apiClient.get<AnalyticsDataResponse>('/kb/analytics');
    return res.data;
  },
  async exportSnapshot(documentId?: number | null): Promise<Record<string, unknown>> {
    const res = await apiClient.get('/kb/export', {
      params: documentId ? { document_id: documentId } : undefined,
    });
    return res.data;
  },
  async search(q: string, documentId?: number | null): Promise<KBSearchResult> {
    const res = await apiClient.get<KBSearchResult>('/kb/search', {
      params: { q, ...(documentId ? { document_id: documentId } : {}) },
    });
    return res.data;
  },
  async listEntities(documentId?: number | null): Promise<EntityWithFrame[]> {
    const res = await apiClient.get<{ entities: EntityWithFrame[] }>('/kb/entities', {
      params: documentId ? { document_id: documentId } : undefined,
    });
    return res.data.entities;
  },
  async listFacts(params?: {
    document_id?: number | null;
    origin?: FactOrigin | null;
    predicate?: string | null;
  }): Promise<EnrichedFact[]> {
    const query: Record<string, string | number> = {};
    if (params?.document_id) query.document_id = params.document_id;
    if (params?.origin) query.origin = params.origin;
    if (params?.predicate) query.predicate = params.predicate;
    const res = await apiClient.get<{ facts: EnrichedFact[] }>('/kb/facts', {
      params: query,
    });
    return res.data.facts;
  },
  async listRules(): Promise<ProductionRule[]> {
    const res = await apiClient.get<{ rules: ProductionRule[] }>('/kb/rules');
    return res.data.rules;
  },
  async createRule(payload: CreateRulePayload): Promise<ProductionRule> {
    const res = await apiClient.post<{ rule: ProductionRule }>('/kb/rules', payload);
    return res.data.rule;
  },
  async replayForwardChain(documentId: number): Promise<{
    document_id: number;
    passes: number;
    inferred_count: number;
    steps_logged: number;
    fixpoint_reached: boolean;
  }> {
    const res = await apiClient.post(`/kb/forward-chain/${documentId}`);
    return res.data;
  },
  async replayForwardChainAll(): Promise<{
    documents_processed: number;
    total_inferred: number;
    total_passes: number;
  }> {
    const res = await apiClient.post('/kb/forward-chain-all');
    return res.data;
  },
};

export const qaApi = {
  async ask(questionText: string, documentId: number | null): Promise<AskQuestionResponse> {
    const res = await apiClient.post<AskQuestionResponse>('/qa/ask', {
      document_id: documentId,
      question_text: questionText,
    });
    return res.data;
  },
  async getSuggestions(params?: {
    documentId?: number | null;
    refresh?: boolean;
    limit?: number;
  }): Promise<SuggestedQuestionItem[]> {
    const query: Record<string, string | number> = {};
    if (params?.documentId) query.document_id = params.documentId;
    if (params?.refresh) query.refresh = 'true';
    if (params?.limit) query.limit = params.limit;
    const res = await apiClient.get<{ suggestions: SuggestedQuestionItem[] }>('/qa/suggestions', {
      params: query,
    });
    return res.data.suggestions;
  },
  async history(documentId?: number | null): Promise<QuestionHistoryItem[]> {
    const res = await apiClient.get<{ history: QuestionHistoryItem[] }>('/qa/history', {
      params: documentId ? { document_id: documentId } : undefined,
    });
    return res.data.history;
  },
  async clearHistory(documentId?: number | null): Promise<{ deleted: number }> {
    const res = await apiClient.delete<{ deleted: number }>('/qa/history', {
      params: documentId ? { document_id: documentId } : undefined,
    });
    return res.data;
  },
};

export const inferenceApi = {
  async getTrace(questionId: number): Promise<{
    question: QuestionHistoryItem;
    steps: InferenceTraceStep[];
    evidence_facts: EnrichedFact[];
  }> {
    const res = await apiClient.get(`/inference/trace/${questionId}`);
    return res.data;
  },
  async getForwardLog(documentId?: number | null): Promise<ForwardLogStep[]> {
    const res = await apiClient.get<{ steps: ForwardLogStep[] }>('/inference/forward-log', {
      params: documentId ? { document_id: documentId } : undefined,
    });
    return res.data.steps;
  },
};

export const settingsApi = {
  async get(): Promise<AppSettings> {
    const res = await apiClient.get<{ settings: AppSettings }>('/settings');
    return res.data.settings;
  },
  async update(payload: Partial<AppSettings>): Promise<AppSettings> {
    const res = await apiClient.put<{ settings: AppSettings }>('/settings', payload);
    return res.data.settings;
  },
};
