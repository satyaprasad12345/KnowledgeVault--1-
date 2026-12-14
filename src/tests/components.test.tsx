import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppProvider } from '../store/AppContext';
import Upload from '../pages/Upload';
import QAChat from '../pages/QAChat';
import InferenceVisualizer from '../pages/InferenceVisualizer';
import History from '../pages/History';
import { documentsApi, inferenceApi, qaApi } from '../api/client';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    documentsApi: {
      list: vi.fn(),
      get: vi.fn(),
      getSegments: vi.fn(),
      getJobStatus: vi.fn(),
      getSuggestions: vi.fn(),
      upload: vi.fn(),
      ingestText: vi.fn(),
      remove: vi.fn(),
    },
    qaApi: {
      ask: vi.fn(),
      getSuggestions: vi.fn(),
      history: vi.fn(),
      clearHistory: vi.fn(),
    },
    inferenceApi: {
      getTrace: vi.fn(),
      getForwardLog: vi.fn(),
    },
    kbApi: {
      getStats: vi.fn(),
      getGraph: vi.fn(),
      getAnalytics: vi.fn(),
      exportSnapshot: vi.fn(),
      search: vi.fn(),
      listEntities: vi.fn(),
      listFacts: vi.fn(),
      listRules: vi.fn(),
      createRule: vi.fn(),
      replayForwardChain: vi.fn(),
      replayForwardChainAll: vi.fn(),
    },
    settingsApi: {
      get: vi.fn(),
      update: vi.fn(),
    },
  };
});

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <AppProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppProvider>,
  );
}

describe('KNOWLEDGEVAULT Frontend Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(documentsApi.getJobStatus).mockRejectedValue(new Error('not found'));
    vi.mocked(documentsApi.getSuggestions).mockResolvedValue([]);
    vi.mocked(qaApi.getSuggestions).mockResolvedValue([]);
  });

  it('Upload page validates empty file submission before API call, accepts valid TXT upload, and shows Suggested Questions', async () => {
    renderWithProviders(<Upload />);

    const submitBtn = screen.getByRole('button', { name: /Ingest & Extract Facts/i });
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/select a PDF, DOCX, or TXT file/i);
    expect(documentsApi.upload).not.toHaveBeenCalled();

    const fileInput = screen.getByLabelText(/Choose document file/i);
    const sampleFile = new File(['Marie Curie is a physicist.'], 'bio.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [sampleFile] } });

    vi.mocked(documentsApi.upload).mockResolvedValueOnce({
      document_id: 1,
      status: 'ready',
      error_reason: null,
      document: {
        id: 1,
        filename: 'bio.txt',
        file_type: 'txt',
        upload_date: new Date().toISOString(),
        page_count: 1,
        raw_text_path: '/tmp/bio.txt',
        status: 'ready',
        error_reason: null,
        fact_count: 2,
        extracted_fact_count: 1,
        inferred_fact_count: 1,
        entity_count: 2,
        segment_count: 1,
      },
      forward_chaining: { passes: 2, inferred_count: 1, steps_logged: 1, fixpoint_reached: true },
      suggested_questions: [
        {
          id: 1,
          document_id: 1,
          question_text: 'Who is Marie Curie?',
          question_type: 'DEFINITION',
          topic_entity: 'Marie Curie',
          origin: 'extracted',
          rule_name: null,
          source_fact_ids: [1],
          priority: 1,
          created_at: new Date().toISOString(),
        },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: /Ingest & Extract Facts/i }));
    await waitFor(() => expect(documentsApi.upload).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Ingestion Complete: bio.txt/i)).toBeInTheDocument();
    expect(await screen.findByText(/Questions You Can Ask/i)).toBeInTheDocument();
    expect(screen.getByText('Who is Marie Curie?')).toBeInTheDocument();
  });

  it('QA Chat validates empty input and renders INFERRED badge with expandable evidence', async () => {
    vi.mocked(documentsApi.list).mockResolvedValueOnce([
      {
        id: 1,
        filename: 'marie_curie.txt',
        file_type: 'txt',
        upload_date: new Date().toISOString(),
        page_count: 1,
        raw_text_path: '/tmp/marie.txt',
        status: 'ready',
        error_reason: null,
        fact_count: 10,
        extracted_fact_count: 7,
        inferred_fact_count: 3,
        entity_count: 6,
        segment_count: 10,
      },
    ]);

    renderWithProviders(<QAChat />);

    const askBtn = screen.getByRole('button', { name: /Ask Question/i });
    fireEvent.click(askBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Enter a question/i);
    expect(qaApi.ask).not.toHaveBeenCalled();

    vi.mocked(qaApi.ask).mockResolvedValueOnce({
      question_id: 42,
      document_id: null,
      question_text: "Is Marie Curie's birthplace in Poland?",
      classified_type: 'YES_NO',
      answer_text: "Yes, because Marie Curie's birthplace is in Poland.",
      answer_origin: 'inferred',
      resolution_step: 'INFERRED (backward chaining)',
      matched_entities: ['Marie Curie', 'Poland'],
      keywords_used: ['marie', 'curie', 'birthplace', 'poland'],
      evidence: [
        {
          fact_id: 1,
          subject: 'Marie Curie',
          predicate: 'born_in',
          object: 'Warsaw',
          origin: 'extracted',
          document_id: 1,
          document_filename: 'marie_curie.txt',
          page_number: 1,
          paragraph_index: 0,
          source_sentence: 'Marie Curie was born in 1867 in Warsaw.',
        },
      ],
      proof_trace: [
        {
          step_number: 3,
          chaining_type: 'backward',
          goal: '(Marie Curie, birthplace_in, Poland)',
          status: 'inferred_by_rule',
          rule_name: 'birthplace_country_inference',
          rule_description: 'If person X was born in city Y and Y is located in Z, then X has birthplace in Z.',
          bindings: { '?x': 'Marie Curie', '?z': 'Poland' },
          fact_id: 15,
          fact_triple: '(Marie Curie, birthplace_in, Poland)',
          source_citation: null,
          children: [],
        },
      ],
      created_at: new Date().toISOString(),
    });

    const input = screen.getByLabelText(/Ask a question/i);
    fireEvent.change(input, { target: { value: "Is Marie Curie's birthplace in Poland?" } });
    fireEvent.click(askBtn);

    expect(await screen.findByText(/Yes, because Marie Curie's birthplace is in Poland\./i)).toBeInTheDocument();
    expect(screen.getByText('INFERRED (backward chaining)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inspect Proof Tree/i })).toBeInTheDocument();

    vi.mocked(qaApi.ask).mockResolvedValueOnce({
      question_id: 43,
      document_id: null,
      question_text: 'Which shelf holds the gold trophy?',
      classified_type: 'DEFINITION',
      answer_text: 'Closest match found (matched keywords: trophy, shelf): "The trophy rests on the oak shelf."',
      answer_origin: 'extracted',
      resolution_step: 'NEAREST-MATCH',
      nearest_match_details: {
        overlap_count: 2,
        matched_tokens: ['trophy', 'shelf'],
        literal_source_sentence: 'The trophy rests on the oak shelf.',
      },
      matched_entities: [],
      keywords_used: ['shelf', 'holds', 'gold', 'trophy'],
      evidence: [
        {
          fact_id: 99,
          subject: 'trophy',
          predicate: 'prep_on',
          object: 'oak shelf',
          origin: 'extracted',
          document_id: 1,
          document_filename: 'trophy.txt',
          page_number: 1,
          paragraph_index: 0,
          source_sentence: 'The trophy rests on the oak shelf.',
        },
      ],
      proof_trace: null,
      created_at: new Date().toISOString(),
    });

    fireEvent.change(input, { target: { value: 'Which shelf holds the gold trophy?' } });
    fireEvent.click(askBtn);

    expect(await screen.findByText('NEAREST-MATCH')).toBeInTheDocument();
    expect(screen.getAllByText(/Closest match found/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/The trophy rests on the oak shelf\./i).length).toBeGreaterThanOrEqual(2);
  });

  it('Inference Visualizer renders backward-chaining steps and steps forward/back', async () => {
    vi.mocked(qaApi.history).mockResolvedValueOnce([
      {
        id: 7,
        document_id: null,
        question_text: "Is Marie Curie's birthplace in Poland?",
        classified_type: 'YES_NO',
        answer_text: "Yes, because Marie Curie's birthplace is in Poland.",
        answer_origin: 'inferred',
        evidence_fact_ids: [1, 2],
        created_at: new Date().toISOString(),
      },
    ]);
    vi.mocked(documentsApi.list).mockResolvedValueOnce([]);
    vi.mocked(inferenceApi.getTrace).mockResolvedValueOnce({
      question: {
        id: 7,
        document_id: null,
        question_text: "Is Marie Curie's birthplace in Poland?",
        classified_type: 'YES_NO',
        answer_text: "Yes, because Marie Curie's birthplace is in Poland.",
        answer_origin: 'inferred',
        evidence_fact_ids: [1, 2],
        created_at: new Date().toISOString(),
      },
      evidence_facts: [],
      steps: [
        {
          id: 1,
          question_id: 7,
          rule_id: 4,
          facts_used: [],
          fact_produced_id: null,
          chaining_type: 'backward',
          step_number: 1,
          step_detail: { message: 'Trying rule "birthplace_country_inference"', status: 'rule_applied' },
          created_at: new Date().toISOString(),
          rule_name: 'birthplace_country_inference',
          rule_description: 'Birthplace containment rule',
          used_facts: [],
          produced_fact: null,
        },
        {
          id: 2,
          question_id: 7,
          rule_id: 4,
          facts_used: [1, 2],
          fact_produced_id: 10,
          chaining_type: 'backward',
          step_number: 2,
          step_detail: {
            goal: { subject: 'Marie Curie', predicate: 'birthplace_in', object: 'Poland' },
            message: 'Proved (Marie Curie, birthplace_in, Poland)',
            status: 'derived',
          },
          created_at: new Date().toISOString(),
          rule_name: 'birthplace_country_inference',
          rule_description: 'Birthplace containment rule',
          used_facts: [],
          produced_fact: null,
        },
      ],
    });

    renderWithProviders(<InferenceVisualizer />);

    expect(await screen.findByText(/Execution Trace Log/i)).toBeInTheDocument();
    expect(screen.getByText(/Showing step/i)).toHaveTextContent('Showing step 2 of 2');

    fireEvent.click(screen.getByRole('button', { name: /Step Back/i }));
    expect(screen.getByText(/Showing step/i)).toHaveTextContent('Showing step 1 of 2');

    fireEvent.click(screen.getByRole('button', { name: /Step Forward/i }));
    expect(screen.getByText(/Showing step/i)).toHaveTextContent('Showing step 2 of 2');
  });

  it('History page displays uploaded documents with upload timestamps and deletes on confirmation', async () => {
    const uploadedIso = '2026-04-10T14:30:00.000Z';
    vi.mocked(documentsApi.list)
      .mockResolvedValueOnce([
        {
          id: 9,
          filename: 'student_profile.txt',
          file_type: 'txt',
          upload_date: uploadedIso,
          page_count: 1,
          raw_text_path: '/data/uploads/177000_student_profile.txt',
          status: 'ready',
          error_reason: null,
          fact_count: 5,
          extracted_fact_count: 4,
          inferred_fact_count: 1,
          entity_count: 4,
          segment_count: 4,
        },
      ])
      .mockResolvedValueOnce([]);
    vi.mocked(qaApi.history).mockResolvedValue([]);
    vi.mocked(documentsApi.remove).mockResolvedValueOnce(undefined);

    renderWithProviders(<History />);

    expect(await screen.findByText('student_profile.txt')).toBeInTheDocument();
    expect(screen.getByText('Uploaded Document')).toBeInTheDocument();
    expect(screen.getByText(/Uploaded: Apr 10, 2026/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Document/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Delete student_profile\.txt/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Delete/i }));
    await waitFor(() => expect(documentsApi.remove).toHaveBeenCalledWith(9));
    expect(await screen.findByText(/No documents in this history view/i)).toBeInTheDocument();
  });
});

