/**
 * Symbolic Question Answering Service (Sections 8, 9, 10 + Section C 6-Step Resolution Ladder).
 *
 * Strictly deterministic classical symbolic pipeline (zero LLM, zero NLP, zero embeddings):
 * 1. Classify question via regex/keyword triggers (`question_classifier.ts`)
 * 2. Match title-folded, punctuation-stripped entities & build query + goals (`query_builder.ts`)
 * 3. Ordered 6-step Resolution Ladder (stops at first usable answer and labels it):
 *    Step 1: EXACT                     - Direct extracted triple matching exact predicate
 *    Step 2: SYNONYM                   - Extracted triple after predicate-synonym / relaxed matching
 *    Step 3: INFERRED (backward chaining) - Multi-hop backward-chaining proof over rules + base facts
 *    Step 4: INFERRED (forward-chained)   - Already-derived inferred fact in working memory
 *    Step 5: NEAREST-MATCH             - Plain non-stopword token-overlap ranking across stored facts + source sentences
 *    Step 6: NOT-FOUND                 - Only when Step 5 finds 0 token overlap with the KB
 * 4. Persist `questions_log` (including `resolution_step`) and `inference_log`.
 */
import type { DatabaseSync } from 'node:sqlite';
import type {
  AnswerOrigin,
  AskQuestionResponse,
  EnrichedFact,
  ProofTraceNode,
  QADebugCandidateFact,
  QADebugTrace,
  QuestionType,
  ResolutionStepLabel,
} from '../db/models.ts';
import { InferenceEngine } from '../reasoning/inference_engine.ts';
import { classifyQuestionWithDetail } from './question_classifier.ts';
import {
  buildStructuredQuery,
  queryPredicateMatchesAny,
  type StructuredKBQuery,
} from './query_builder.ts';
import {
  factsToEvidence,
  renderNearestMatchAnswer,
  renderTemplateAnswer,
} from './answer_templates.ts';
import {
  foldEntityTitle,
  normalizeEntityMatchText,
  normalizeText,
  tokenizeKeywords,
} from '../extraction/patterns.ts';

function entityTextMatches(factValue: string, queryEntity: string): 'exact' | 'substring' | null {
  const fNorm = normalizeEntityMatchText(foldEntityTitle(factValue));
  const qNorm = normalizeEntityMatchText(foldEntityTitle(queryEntity));
  if (!fNorm || !qNorm) return null;
  if (fNorm === qNorm) return 'exact';
  if (qNorm.length >= 3 && (fNorm.includes(qNorm) || qNorm.includes(fNorm))) {
    return 'substring';
  }
  return null;
}

function isIncompleteFact(fact: EnrichedFact): boolean {
  const object = fact.object_name.trim();
  const source = fact.source_sentence?.trim() || '';
  if (/(?:^|\s)(?:by|with|for|in|on|at|from|to|of|as|under|over)$/i.test(object)) {
    return true;
  }
  if (/(?:^|\s)(?:by|with|for|in|on|at|from|to|of|as|under|over)[.!?]?$/i.test(source)) {
    return true;
  }
  return false;
}

function isSummaryRequest(questionText: string): boolean {
  return /^(?:summar(?:y|ize|ise)\b|give (?:me )?a (?:brief )?summary\b|provide (?:a )?(?:brief )?summary\b|brief (?:me|summary)\b)/i.test(
    questionText.trim(),
  );
}

function buildDocumentSummary(facts: EnrichedFact[]): {
  answerText: string;
  evidenceFacts: EnrichedFact[];
} {
  const seenSentences = new Set<string>();
  const sentences: string[] = [];
  const evidenceFacts: EnrichedFact[] = [];

  for (const fact of facts) {
    if (isIncompleteFact(fact)) continue;
    const sentence = fact.source_sentence?.trim();
    if (!sentence) continue;
    const key = sentence.toLowerCase().replace(/\s+/g, ' ');
    if (seenSentences.has(key)) continue;
    seenSentences.add(key);
    sentences.push(sentence);
    evidenceFacts.push(fact);
    if (sentences.length >= 5) break;
  }

  if (sentences.length === 0) {
    return {
      answerText: 'Not found in the knowledge base. The document does not contain enough complete information to summarize.',
      evidenceFacts: [],
    };
  }

  return {
    answerText: `Document summary:\n${sentences.map((sentence) => `- ${sentence}`).join('\n')}`,
    evidenceFacts,
  };
}

function scoreFactMatch(
  fact: EnrichedFact,
  query: StructuredKBQuery,
  keywordScores: Map<number, number>,
): { score: number; matchedVia: ('entity' | 'inverted_index')[] } {
  let score = 0;
  const matchedVia = new Set<'entity' | 'inverted_index'>();

  if (query.directSubject) {
    const subjRel = entityTextMatches(fact.subject_name, query.directSubject);
    if (subjRel === 'exact') {
      score += 12;
      matchedVia.add('entity');
    } else if (subjRel === 'substring') {
      score += 8;
      matchedVia.add('entity');
    } else {
      const objRel = entityTextMatches(fact.object_name, query.directSubject);
      if (objRel === 'exact') {
        score += 6;
        matchedVia.add('entity');
      } else if (objRel === 'substring') {
        score += 4;
        matchedVia.add('entity');
      }
    }
  }

  if (query.directObject) {
    const objRel = entityTextMatches(fact.object_name, query.directObject);
    const subjRel = entityTextMatches(fact.subject_name, query.directObject);
    if (objRel === 'exact' || subjRel === 'exact') {
      score += 12;
      matchedVia.add('entity');
    } else if (objRel === 'substring' || subjRel === 'substring') {
      score += 8;
      matchedVia.add('entity');
    }
  }

  const exactIdx = queryPredicateMatchesAny(fact.predicate, query.exactPredicates);
  if (exactIdx !== -1) {
    score += 10 - Math.min(exactIdx, 5);
  } else {
    const synIdx = queryPredicateMatchesAny(fact.predicate, query.synonymPredicates);
    if (synIdx !== -1) {
      score += 6 - Math.min(synIdx, 4);
    }
  }

  const kwScore = keywordScores.get(fact.id) || 0;
  if (kwScore > 0) {
    score += kwScore * 2;
    matchedVia.add('inverted_index');
  }

  return { score, matchedVia: Array.from(matchedVia) };
}

interface FactTierSearchResult {
  matchedFacts: EnrichedFact[];
  stepLabel: 'EXACT' | 'SYNONYM' | null;
  failureReason: string | null;
}

function selectChosenFacts(
  classifiedType: QuestionType,
  pool: { fact: EnrichedFact; score: number; matchedVia: ('entity' | 'inverted_index')[] }[],
): EnrichedFact[] {
  if (pool.length === 0) return [];
  if (
    classifiedType === 'LIST' ||
    classifiedType === 'DEFINITION' ||
    classifiedType === 'ATTRIBUTE'
  ) {
    if (classifiedType === 'DEFINITION') {
      return pool.slice(0, 3).map((c) => c.fact);
    }
    const topPred = normalizeText(pool[0].fact.predicate);
    return pool
      .filter((c) => normalizeText(c.fact.predicate) === topPred)
      .map((c) => c.fact);
  }
  return [pool[0].fact];
}

function searchFactsByTier(
  targetFacts: EnrichedFact[],
  query: StructuredKBQuery,
  kwScoreMap: Map<number, number>,
  tier: 'exact' | 'synonym',
  recordCandidate: (
    fact: EnrichedFact,
    score: number,
    matchedVia: ('entity' | 'inverted_index' | 'backward_chaining')[],
    accepted: boolean,
    rejectionReason: string | null,
  ) => void,
): FactTierSearchResult {
  if (targetFacts.length === 0) {
    return { matchedFacts: [], stepLabel: null, failureReason: 'No candidate facts in target pool.' };
  }

  // Exact tier cannot succeed when the question explicitly relies on a non-exact synonym phrasing
  if (tier === 'exact' && query.usedSynonymPhrasing) {
    return {
      matchedFacts: [],
      stepLabel: null,
      failureReason: 'Question uses synonym phrasing; proceeding to Step 2 (SYNONYM).',
    };
  }

  const allowedPredicates =
    tier === 'exact' ? query.exactPredicates : query.preferredPredicates;
  const minKwRequired = query.keywords.length <= 2 ? Math.max(1, query.keywords.length) : 2;

  if (query.matchedEntities.length === 0) {
    const strongKeywordMatches = targetFacts.filter(
      (f) => (kwScoreMap.get(f.id) || 0) >= minKwRequired,
    );
    if (strongKeywordMatches.length === 0) {
      return {
        matchedFacts: [],
        stepLabel: null,
        failureReason: `No KB entities matched and no fact reached required keyword overlap (${minKwRequired}).`,
      };
    }
  }

  // Two-entity YES_NO / RELATIONSHIP: require BOTH entities in a single fact
  if (
    (query.classifiedType === 'YES_NO' || query.classifiedType === 'RELATIONSHIP') &&
    query.directSubject &&
    query.directObject
  ) {
    const directPairFacts: EnrichedFact[] = [];
    for (const f of targetFacts) {
      const sMatchesSubj = entityTextMatches(f.subject_name, query.directSubject);
      const oMatchesObj = entityTextMatches(f.object_name, query.directObject);
      const sMatchesObj = entityTextMatches(f.subject_name, query.directObject);
      const oMatchesSubj = entityTextMatches(f.object_name, query.directSubject);
      const matchesBoth = (sMatchesSubj && oMatchesObj) || (sMatchesObj && oMatchesSubj);
      const matchesSingle = Boolean(sMatchesSubj || oMatchesSubj || sMatchesObj || oMatchesObj);

      if (matchesBoth) {
        const predOk =
          allowedPredicates.length === 0 ||
          queryPredicateMatchesAny(f.predicate, allowedPredicates) !== -1;
        const { score, matchedVia } = scoreFactMatch(f, query, kwScoreMap);
        if (predOk) {
          directPairFacts.push(f);
          recordCandidate(f, score, matchedVia, true, null);
        } else {
          recordCandidate(
            f,
            score,
            matchedVia,
            false,
            `[${tier.toUpperCase()}] Predicate "${f.predicate}" not in [${allowedPredicates.join(', ')}].`,
          );
        }
      } else if (matchesSingle) {
        const { score, matchedVia } = scoreFactMatch(f, query, kwScoreMap);
        recordCandidate(
          f,
          score,
          matchedVia,
          false,
          `Only one of (${query.directSubject}, ${query.directObject}) present in this single fact.`,
        );
      }
    }

    if (directPairFacts.length > 0) {
      return {
        matchedFacts: directPairFacts,
        stepLabel: tier === 'exact' ? 'EXACT' : 'SYNONYM',
        failureReason: null,
      };
    }

    return {
      matchedFacts: [],
      stepLabel: null,
      failureReason: `No single fact connects both "${query.directSubject}" and "${query.directObject}" under ${tier.toUpperCase()} predicates.`,
    };
  }

  // Reverse entity lookup
  if (query.reverseLookup && query.directSubject) {
    const reverseMatches: EnrichedFact[] = [];
    for (const f of targetFacts) {
      const objRel = entityTextMatches(f.object_name, query.directSubject);
      if (!objRel) continue;
      const { score, matchedVia } = scoreFactMatch(f, query, kwScoreMap);
      if (
        allowedPredicates.length === 0 ||
        queryPredicateMatchesAny(f.predicate, allowedPredicates) !== -1
      ) {
        reverseMatches.push(f);
        recordCandidate(f, score, matchedVia, true, null);
      } else {
        recordCandidate(
          f,
          score,
          matchedVia,
          false,
          `[${tier.toUpperCase()}] Object matched "${query.directSubject}", but predicate "${f.predicate}" not in [${allowedPredicates.join(', ')}].`,
        );
      }
    }
    if (reverseMatches.length > 0) {
      return {
        matchedFacts: reverseMatches,
        stepLabel: tier === 'exact' ? 'EXACT' : 'SYNONYM',
        failureReason: null,
      };
    }
  }

  // "What facts are known about X?"
  if (query.allEntityFacts && query.directSubject) {
    const allForSubj = targetFacts.filter(
      (f) => entityTextMatches(f.subject_name, query.directSubject!) !== null,
    );
    if (allForSubj.length > 0) {
      const chosen = allForSubj.slice(0, 6);
      for (const f of chosen) {
        const { score, matchedVia } = scoreFactMatch(f, query, kwScoreMap);
        recordCandidate(f, score, matchedVia, true, null);
      }
      return {
        matchedFacts: chosen,
        stepLabel: tier === 'exact' ? 'EXACT' : 'SYNONYM',
        failureReason: null,
      };
    }
  }

  // Count queries
  if (query.countQuery && query.keywords.length > 0) {
    const matchingPredicateFacts = targetFacts.filter((f) =>
      query.keywords.some(
        (kw) =>
          normalizeText(f.predicate).includes(kw) ||
          normalizeText(f.object_name).includes(kw) ||
          normalizeText(f.subject_name).includes(kw),
      ),
    );
    if (matchingPredicateFacts.length > 0) {
      const chosen = matchingPredicateFacts.slice(0, 5);
      for (const f of chosen) {
        const { score, matchedVia } = scoreFactMatch(f, query, kwScoreMap);
        recordCandidate(f, score, matchedVia, true, null);
      }
      return {
        matchedFacts: chosen,
        stepLabel: tier === 'exact' ? 'EXACT' : 'SYNONYM',
        failureReason: null,
      };
    }
  }

  // General single-entity & keyword scoring
  const scoredAll = targetFacts.map((f) => ({
    fact: f,
    ...scoreFactMatch(f, query, kwScoreMap),
  }));

  const entityMatchedFacts: typeof scoredAll = [];
  const strictCandidates: typeof scoredAll = [];

  for (const item of scoredAll) {
    const { fact, score, matchedVia } = item;

    if (query.directSubject) {
      const subjRel = entityTextMatches(fact.subject_name, query.directSubject);
      const objRel = entityTextMatches(fact.object_name, query.directSubject);
      const subjMatches =
        subjRel !== null ||
        (query.classifiedType === 'CAUSAL' && objRel !== null) ||
        (query.classifiedType === 'RELATIONSHIP' && objRel !== null);

      if (!subjMatches) {
        if (query.classifiedType === 'CAUSAL' && score >= 10) {
          strictCandidates.push(item);
        } else if (objRel !== null || (kwScoreMap.get(fact.id) || 0) > 0) {
          recordCandidate(
            fact,
            score,
            matchedVia,
            false,
            `Fact subject "${fact.subject_name}" did not match primary entity "${query.directSubject}".`,
          );
        }
        continue;
      }

      entityMatchedFacts.push(item);

      if (allowedPredicates.length > 0) {
        const predOk = queryPredicateMatchesAny(fact.predicate, allowedPredicates) !== -1;
        const weakPrepFallback =
          fact.predicate.startsWith('prep_') &&
          subjRel !== 'exact' &&
          (kwScoreMap.get(fact.id) || 0) === 0;
        if (predOk && !weakPrepFallback) {
          strictCandidates.push(item);
        } else {
          recordCandidate(
            fact,
            score,
            matchedVia,
            false,
            `[${tier.toUpperCase()}] Predicate "${fact.predicate}" not in [${allowedPredicates.join(', ')}].`,
          );
        }
      } else if (score >= 8) {
        strictCandidates.push(item);
      }
    } else {
      // No matched entity — rely on inverted index + predicate affinity
      const kwOverlap = kwScoreMap.get(fact.id) || 0;
      const predOk =
        tier === 'synonym' ||
        allowedPredicates.length === 0 ||
        queryPredicateMatchesAny(fact.predicate, allowedPredicates) !== -1;
      if (kwOverlap >= minKwRequired && score >= 4 && predOk) {
        strictCandidates.push(item);
      } else if (kwOverlap > 0) {
        recordCandidate(
          fact,
          score,
          matchedVia,
          false,
          `[${tier.toUpperCase()}] Keyword-only candidate rejected (score=${score}, overlap=${kwOverlap}).`,
        );
      }
    }
  }

  let finalPool = strictCandidates.sort((a, b) => b.score - a.score);

  // Relaxed entity & secondary object fallback belongs strictly to SYNONYM tier
  // for open-ended queries (and never swallows LOCATION/TEMPORAL or goal-backed specific ATTRIBUTE lookups).
  if (tier === 'synonym') {
    const isSpecificGoalBackedAttribute =
      query.classifiedType === 'ATTRIBUTE' &&
      query.exactPredicates.length > 0 &&
      query.goalPatterns.length > 0;

    if (
      finalPool.length === 0 &&
      entityMatchedFacts.length > 0 &&
      !isSpecificGoalBackedAttribute &&
      (query.classifiedType === 'DEFINITION' ||
        query.classifiedType === 'ATTRIBUTE' ||
        query.classifiedType === 'LIST' ||
        query.classifiedType === 'RELATIONSHIP')
    ) {
      const kwFiltered = entityMatchedFacts.filter(
        (item) =>
          !item.fact.predicate.startsWith('prep_') &&
          (kwScoreMap.get(item.fact.id) || 0) > 0,
      );
      if (query.classifiedType === 'DEFINITION') {
        const completeEntityMatches = entityMatchedFacts.filter(
          (item) => !item.fact.predicate.startsWith('prep_'),
        );
        finalPool = (kwFiltered.length > 0 ? kwFiltered : completeEntityMatches).sort(
          (a, b) => b.score - a.score,
        );
      } else if (kwFiltered.length > 0 || query.goalPatterns.length === 0) {
        finalPool = (kwFiltered.length > 0 ? kwFiltered : entityMatchedFacts).sort(
          (a, b) => b.score - a.score,
        );
      }
    }

    if (
      finalPool.length === 0 &&
      query.classifiedType === 'DEFINITION' &&
      query.matchedEntities.length > 0
    ) {
      const fallbackMatches = scoredAll.filter((item) =>
        !item.fact.predicate.startsWith('prep_') &&
        query.matchedEntities.some(
          (ent) =>
            entityTextMatches(item.fact.subject_name, ent.name) !== null ||
            entityTextMatches(item.fact.object_name, ent.name) !== null,
        ),
      );
      if (fallbackMatches.length > 0) {
        finalPool = fallbackMatches.sort((a, b) => b.score - a.score);
      }
    }
  }

  if (finalPool.length === 0) {
    const reason = query.directSubject
      ? entityMatchedFacts.length > 0
        ? `Matched entity "${query.directSubject}" (${entityMatchedFacts.length} fact(s)), but none matched ${tier.toUpperCase()} predicates [${allowedPredicates.join(', ')}].`
        : `Matched entity "${query.directSubject}", but found 0 facts with "${query.directSubject}" as subject.`
      : `Inverted keyword index returned no qualifying ${tier.toUpperCase()} match.`;
    return { matchedFacts: [], stepLabel: null, failureReason: reason };
  }

  const chosenFacts = selectChosenFacts(query.classifiedType, finalPool);
  const chosenIds = new Set(chosenFacts.map((f) => f.id));
  for (const item of finalPool) {
    if (chosenIds.has(item.fact.id)) {
      recordCandidate(item.fact, item.score, item.matchedVia, true, null);
    } else {
      recordCandidate(
        item.fact,
        item.score,
        item.matchedVia,
        false,
        'Lower-ranked candidate omitted after selecting top predicate/slice.',
      );
    }
  }

  return {
    matchedFacts: chosenFacts,
    stepLabel: tier === 'exact' ? 'EXACT' : 'SYNONYM',
    failureReason: null,
  };
}

interface NearestMatchCandidate {
  fact: EnrichedFact;
  overlapCount: number;
  matchedTokens: string[];
  entityTokenHits: number;
}

/**
 * Step 5: Classical token-overlap ranking across all stored KB facts + their
 * literal source sentences. Pure non-stopword set intersection counting.
 */
function findNearestOverlapMatch(
  questionText: string,
  query: StructuredKBQuery,
  allFacts: EnrichedFact[],
): NearestMatchCandidate | null {
  if (allFacts.length === 0) return null;

  const qTokenSet = new Set<string>([
    ...query.keywords,
    ...tokenizeKeywords(questionText),
  ]);
  if (qTokenSet.size === 0) return null;

  const qTokens = Array.from(qTokenSet);
  let best: NearestMatchCandidate | null = null;

  for (const fact of allFacts) {
    const combinedText = [
      fact.subject_name,
      fact.predicate.replace(/_/g, ' '),
      fact.object_name,
      fact.source_sentence || '',
    ].join(' ');
    const factTokens = new Set(tokenizeKeywords(combinedText));
    const entityTokens = new Set(
      tokenizeKeywords(`${fact.subject_name} ${fact.object_name}`),
    );

    const matchedTokens = qTokens.filter((t) => factTokens.has(t));
    if (matchedTokens.length === 0) continue;

    const entityTokenHits = qTokens.filter((t) => entityTokens.has(t)).length;

    const candidate: NearestMatchCandidate = {
      fact,
      overlapCount: matchedTokens.length,
      matchedTokens,
      entityTokenHits,
    };

    if (!best) {
      best = candidate;
      continue;
    }

    if (candidate.overlapCount !== best.overlapCount) {
      if (candidate.overlapCount > best.overlapCount) best = candidate;
      continue;
    }
    if (candidate.entityTokenHits !== best.entityTokenHits) {
      if (candidate.entityTokenHits > best.entityTokenHits) best = candidate;
      continue;
    }
    if (candidate.fact.origin !== best.fact.origin) {
      if (candidate.fact.origin === 'extracted') best = candidate;
      continue;
    }
    if (Boolean(candidate.fact.source_sentence) !== Boolean(best.fact.source_sentence)) {
      if (candidate.fact.source_sentence) best = candidate;
      continue;
    }
  }

  return best;
}

export class QAService {
  private engine: InferenceEngine;

  constructor(db: DatabaseSync) {
    this.engine = new InferenceEngine(db);
  }

  evaluateQuestion(
    questionText: string,
    documentId: number | null = null,
    maxDepth = 4,
  ): {
    classifiedType: QuestionType;
    query: StructuredKBQuery;
    answerOrigin: AnswerOrigin;
    resolutionStep: ResolutionStepLabel;
    nearestMatchDetails: AskQuestionResponse['nearest_match_details'];
    answerText: string;
    evidenceFacts: EnrichedFact[];
    proofTrace: ProofTraceNode[] | null;
    backwardOutcomeToLog: ReturnType<InferenceEngine['proveGoalsWithBackwardChaining']> | null;
    debugTrace: QADebugTrace;
  } {
    const classDetail = classifyQuestionWithDetail(questionText);
    const classifiedType = classDetail.question_type;
    const entities = this.engine.store.listEntities(documentId);
    const query = buildStructuredQuery(questionText, classifiedType, entities);

    const rawAllFacts = this.engine.store.listEnrichedFacts({
      document_id: documentId ?? undefined,
    });
    if (isSummaryRequest(questionText)) {
      const summary = buildDocumentSummary(rawAllFacts);
      return {
        classifiedType,
        query,
        answerOrigin: summary.evidenceFacts.length > 0 ? 'extracted' : 'not_found',
        resolutionStep: summary.evidenceFacts.length > 0 ? 'EXACT' : 'NOT-FOUND',
        nearestMatchDetails: null,
        answerText: summary.answerText,
        evidenceFacts: summary.evidenceFacts,
        proofTrace: null,
        backwardOutcomeToLog: null,
        debugTrace: {
          resolution_step: summary.evidenceFacts.length > 0 ? 'EXACT' : 'NOT-FOUND',
          classified_type: classifiedType,
          classification_rule: 'summary_request',
          classification_pattern: 'summar(y|ize|ise)|give/provide/brief summary',
          normalized_question: classDetail.normalized_question,
          extracted_entities: [],
          extracted_keywords: query.keywords,
          preferred_predicates: [],
          goal_patterns: [],
          inverted_index_hits: [],
          candidate_facts: [],
          backward_chaining: {
            attempted: false,
            goals: [],
            proved: false,
            steps_count: 0,
            failure_reason: null,
          },
          failure_reason: summary.evidenceFacts.length > 0
            ? null
            : 'No complete source sentences are available to summarize.',
        },
      };
    }
    const blockedIncompleteQuestion = rawAllFacts.some((fact) => {
      if (!isIncompleteFact(fact)) return false;
      const factTokens = new Set(tokenizeKeywords(fact.source_sentence || `${fact.subject_name} ${fact.object_name}`));
      const questionTokens = new Set(tokenizeKeywords(questionText));
      let overlap = 0;
      for (const token of factTokens) {
        if (questionTokens.has(token)) overlap += 1;
      }
      return overlap >= 2;
    });
    if (blockedIncompleteQuestion) {
      return {
        classifiedType,
        query,
        answerOrigin: 'not_found',
        resolutionStep: 'NOT-FOUND',
        nearestMatchDetails: null,
        answerText: renderTemplateAnswer(classifiedType, []),
        evidenceFacts: [],
        proofTrace: null,
        backwardOutcomeToLog: null,
        debugTrace: {
          resolution_step: 'NOT-FOUND',
          classified_type: classifiedType,
          classification_rule: classDetail.matched_rule,
          classification_pattern: classDetail.matched_pattern,
          normalized_question: classDetail.normalized_question,
          extracted_entities: [],
          extracted_keywords: query.keywords,
          preferred_predicates: query.preferredPredicates,
          goal_patterns: [],
          inverted_index_hits: [],
          candidate_facts: [],
          backward_chaining: {
            attempted: false,
            goals: [],
            proved: false,
            steps_count: 0,
            failure_reason: 'Question matches an incomplete source fragment and was rejected.',
          },
          failure_reason: 'No complete Knowledge Base fact supports this answer.',
        },
      };
    }
    const allFacts = blockedIncompleteQuestion
      ? []
      : rawAllFacts.filter((fact) => !isIncompleteFact(fact));
    const factById = new Map(allFacts.map((f) => [f.id, f]));
    const extractedFacts = allFacts.filter((f) => f.origin === 'extracted');
    const inferredFacts = allFacts.filter((f) => f.origin === 'inferred');

    const kwMatches = this.engine.index.searchFactIds(query.keywords, documentId);
    const kwScoreMap = new Map<number, number>(kwMatches.map((m) => [m.fact_id, m.score]));

    const invertedIndexHits = kwMatches
      .map((m) => {
        const f = factById.get(m.fact_id);
        if (!f) return null;
        return {
          fact_id: f.id,
          score: m.score,
          subject: f.subject_name,
          predicate: f.predicate,
          object: f.object_name,
          origin: f.origin,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 25);

    const candidateTraceMap = new Map<number, QADebugCandidateFact>();
    const recordCandidate = (
      fact: EnrichedFact,
      score: number,
      matchedVia: ('entity' | 'inverted_index' | 'backward_chaining')[],
      accepted: boolean,
      rejectionReason: string | null,
    ) => {
      const prev = candidateTraceMap.get(fact.id);
      if (prev && prev.accepted && !accepted) return;
      candidateTraceMap.set(fact.id, {
        fact_id: fact.id,
        subject: fact.subject_name,
        predicate: fact.predicate,
        object: fact.object_name,
        origin: fact.origin,
        score,
        keyword_overlap: kwScoreMap.get(fact.id) || 0,
        matched_via: matchedVia,
        accepted,
        rejection_reason: rejectionReason,
      });
    };

    for (const hit of kwMatches.slice(0, 20)) {
      const f = factById.get(hit.fact_id);
      if (!f) continue;
      const { score, matchedVia } = scoreFactMatch(f, query, kwScoreMap);
      recordCandidate(
        f,
        score,
        matchedVia,
        false,
        'Retrieved by inverted index; pending resolution ladder evaluation',
      );
    }

    let answerOrigin: AnswerOrigin = 'not_found';
    let resolutionStep: ResolutionStepLabel = 'NOT-FOUND';
    let nearestMatchDetails: AskQuestionResponse['nearest_match_details'] = null;
    let answerText = '';
    let evidenceFacts: EnrichedFact[] = [];
    let proofTrace: ProofTraceNode[] | null = null;
    let backwardOutcomeToLog: ReturnType<InferenceEngine['proveGoalsWithBackwardChaining']> | null = null;
    let backwardFailureReason: string | null = null;
    let overallFailureReason: string | null = null;
    let backwardAttempted = false;

    // ------------------------------------------------------------------
    // STEP 1: EXACT — Direct match on extracted facts with exact predicate
    // ------------------------------------------------------------------
    const exactRes = searchFactsByTier(
      extractedFacts,
      query,
      kwScoreMap,
      'exact',
      recordCandidate,
    );

    if (exactRes.matchedFacts.length > 0) {
      answerOrigin = 'extracted';
      resolutionStep = 'EXACT';
      evidenceFacts = exactRes.matchedFacts;
      answerText = renderTemplateAnswer(
        classifiedType,
        exactRes.matchedFacts.map((f) => ({
          subject: f.subject_name,
          predicate: f.predicate,
          object: f.object_name,
        })),
      );
    } else {
      // ----------------------------------------------------------------
      // STEP 2: SYNONYM — Match on extracted facts after predicate-synonym normalization
      // ----------------------------------------------------------------
      const synRes = searchFactsByTier(
        extractedFacts,
        query,
        kwScoreMap,
        'synonym',
        recordCandidate,
      );

      if (synRes.matchedFacts.length > 0) {
        answerOrigin = 'extracted';
        resolutionStep = 'SYNONYM';
        evidenceFacts = synRes.matchedFacts;
        answerText = renderTemplateAnswer(
          classifiedType,
          synRes.matchedFacts.map((f) => ({
            subject: f.subject_name,
            predicate: f.predicate,
            object: f.object_name,
          })),
        );
      } else {
        // --------------------------------------------------------------
        // STEP 3: INFERRED (backward chaining) — Multi-hop proof over rules
        // --------------------------------------------------------------
        let provedByBackward = false;
        if (query.goalPatterns.length > 0) {
          backwardAttempted = true;
          const outcome = this.engine.proveGoalsWithBackwardChaining(
            query.goalPatterns,
            documentId,
            maxDepth,
          );
          backwardOutcomeToLog = outcome;

          if (outcome.proved && outcome.proofs.length > 0) {
            provedByBackward = true;
            answerOrigin = 'inferred';
            resolutionStep = 'INFERRED (backward chaining)';
            const resolvedTriples = outcome.proofs.map((p) => p.resolvedTriple);
            answerText = renderTemplateAnswer(classifiedType, resolvedTriples);
            evidenceFacts = outcome.proofs.flatMap((p) => p.baseFacts);
            proofTrace = outcome.proofs.map((p) => p.proofNode);

            for (const bf of evidenceFacts) {
              recordCandidate(bf, 15, ['backward_chaining'], true, null);
            }
          } else {
            backwardFailureReason = `Backward chaining evaluated ${query.goalPatterns.length} goal(s) up to depth ${maxDepth} (${outcome.steps.length} steps) and found 0 proofs.`;
          }
        } else {
          backwardFailureReason =
            query.matchedEntities.length === 0
              ? 'Backward chaining skipped because no entities matched in the KB to form goals.'
              : `Backward chaining skipped because no goal patterns apply for ${classifiedType}.`;
        }

        // --------------------------------------------------------------
        // STEP 4: INFERRED (forward-chained) — Pre-derived inferred facts in working memory
        // --------------------------------------------------------------
        if (!provedByBackward) {
          const forwardRes = searchFactsByTier(
            inferredFacts,
            query,
            kwScoreMap,
            'synonym',
            recordCandidate,
          );

          if (forwardRes.matchedFacts.length > 0) {
            answerOrigin = 'inferred';
            resolutionStep = 'INFERRED (forward-chained)';
            const baseSupport: EnrichedFact[] = [];
            for (const inf of forwardRes.matchedFacts) {
              for (const depId of inf.derived_from_fact_ids) {
                const dep = factById.get(depId);
                if (dep) baseSupport.push(dep);
              }
            }
            evidenceFacts = [...forwardRes.matchedFacts, ...baseSupport];
            answerText = renderTemplateAnswer(
              classifiedType,
              forwardRes.matchedFacts.map((f) => ({
                subject: f.subject_name,
                predicate: f.predicate,
                object: f.object_name,
              })),
            );
            proofTrace = forwardRes.matchedFacts.map((f, idx) => ({
              step_number: idx + 1,
              chaining_type: 'forward',
              goal: `(${f.subject_name}, ${f.predicate}, ${f.object_name})`,
              status: 'inferred_by_rule',
              rule_name: f.rule_name,
              rule_description: f.rule_description,
              bindings: {},
              fact_id: f.id,
              fact_triple: `(${f.subject_name}, ${f.predicate}, ${f.object_name})`,
              source_citation: null,
              children: f.derived_from_fact_ids
                .map((id) => factById.get(id))
                .filter((bf): bf is EnrichedFact => Boolean(bf))
                .map((bf, cIdx) => ({
                  step_number: cIdx + 1,
                  chaining_type: 'forward' as const,
                  goal: `(${bf.subject_name}, ${bf.predicate}, ${bf.object_name})`,
                  status: 'base_fact' as const,
                  rule_name: bf.rule_name,
                  rule_description: bf.rule_description,
                  bindings: {},
                  fact_id: bf.id,
                  fact_triple: `(${bf.subject_name}, ${bf.predicate}, ${bf.object_name})`,
                  source_citation: bf.source_sentence
                    ? `${bf.document_filename} (p.${bf.page_number ?? 1}): "${bf.source_sentence}"`
                    : null,
                  children: [],
                })),
            }));
          } else {
            // ----------------------------------------------------------
            // STEP 5: NEAREST-MATCH — Classical keyword-overlap ranking
            // ----------------------------------------------------------
            const nearest = blockedIncompleteQuestion
              ? null
              : findNearestOverlapMatch(questionText, query, allFacts);
            if (nearest && nearest.overlapCount >= 1) {
              answerOrigin = nearest.fact.origin;
              resolutionStep = 'NEAREST-MATCH';
              nearestMatchDetails = {
                overlap_count: nearest.overlapCount,
                matched_tokens: nearest.matchedTokens,
                literal_source_sentence: nearest.fact.source_sentence,
              };
              answerText = renderNearestMatchAnswer(nearest.fact, nearest.matchedTokens);
              const depFacts = nearest.fact.derived_from_fact_ids
                .map((id) => factById.get(id))
                .filter((bf): bf is EnrichedFact => Boolean(bf));
              evidenceFacts = [nearest.fact, ...depFacts];
              recordCandidate(
                nearest.fact,
                nearest.overlapCount * 3,
                ['inverted_index'],
                true,
                null,
              );
              overallFailureReason = `${synRes.failureReason || exactRes.failureReason || ''} ${backwardFailureReason || ''} Resolved via Step 5 NEAREST-MATCH (overlap=${nearest.overlapCount}: [${nearest.matchedTokens.join(', ')}]).`.trim();
            } else {
              // --------------------------------------------------------
              // STEP 6: NOT-FOUND — 0 non-stopword token overlap with KB
              // --------------------------------------------------------
              answerOrigin = 'not_found';
              resolutionStep = 'NOT-FOUND';
              answerText = renderTemplateAnswer(classifiedType, []);
              overallFailureReason = `${synRes.failureReason || exactRes.failureReason || 'No direct facts matched.'} ${backwardFailureReason || ''} Step 5 NEAREST-MATCH found 0 overlapping keywords in stored KB facts.`.trim();
            }
          }
        }
      }
    }

    const debugTrace: QADebugTrace = {
      resolution_step: resolutionStep,
      classified_type: classifiedType,
      classification_rule: classDetail.matched_rule,
      classification_pattern: classDetail.matched_pattern,
      normalized_question: classDetail.normalized_question,
      extracted_entities: query.matchedEntityDetails.map((d) => ({
        id: d.entity.id,
        name: d.entity.name,
        entity_type: d.entity.entity_type,
        document_id: d.entity.document_id,
        match_mode: d.match_mode,
        matched_token: d.matched_token,
      })),
      extracted_keywords: query.keywords,
      preferred_predicates: query.preferredPredicates,
      goal_patterns: query.goalPatterns,
      inverted_index_hits: invertedIndexHits,
      candidate_facts: Array.from(candidateTraceMap.values()).sort((a, b) => b.score - a.score),
      backward_chaining: {
        attempted: backwardAttempted,
        goals: query.goalPatterns,
        proved: resolutionStep === 'INFERRED (backward chaining)',
        steps_count: backwardOutcomeToLog?.steps.length || 0,
        failure_reason: backwardFailureReason,
      },
      failure_reason: overallFailureReason,
    };

    return {
      classifiedType,
      query,
      answerOrigin,
      resolutionStep,
      nearestMatchDetails,
      answerText,
      evidenceFacts,
      proofTrace,
      backwardOutcomeToLog,
      debugTrace,
    };
  }

  dryRunAsk(
    questionText: string,
    documentId: number | null = null,
    maxDepth = 4,
  ): {
    answer_origin: AnswerOrigin;
    resolution_step: ResolutionStepLabel;
    answer_text: string;
    classified_type: QuestionType;
  } {
    const result = this.evaluateQuestion(questionText, documentId, maxDepth);
    return {
      answer_origin: result.answerOrigin,
      resolution_step: result.resolutionStep,
      answer_text: result.answerText,
      classified_type: result.classifiedType,
    };
  }

  ask(
    questionText: string,
    documentId: number | null = null,
    options?: { debug?: boolean },
  ): AskQuestionResponse {
    const settings = this.engine.store.getSettings();
    const {
      classifiedType,
      query,
      answerOrigin,
      resolutionStep,
      nearestMatchDetails,
      answerText,
      evidenceFacts,
      proofTrace,
      backwardOutcomeToLog,
      debugTrace,
    } = this.evaluateQuestion(questionText, documentId, settings.max_backward_depth);

    if (resolutionStep === 'NOT-FOUND') {
      console.warn(
        `[KnowledgeVault QA] NOT-FOUND for "${questionText.trim()}" (type=${classifiedType}, entities=[${query.matchedEntities.map((e) => e.name).join(', ')}], keywords=[${query.keywords.join(', ')}]): ${debugTrace.failure_reason}`,
      );
    } else if (options?.debug) {
      console.info(
        `[KnowledgeVault QA DEBUG] "${questionText.trim()}" -> step=${resolutionStep}, origin=${answerOrigin}, type=${classifiedType}, facts=${evidenceFacts.map((f) => `(${f.subject_name}, ${f.predicate}, ${f.object_name})`).join('; ')}`,
      );
    }

    const evidence = factsToEvidence(evidenceFacts);
    const evidenceFactIds = evidence.map((e) => e.fact_id);

    const savedQuestion = this.engine.store.insertQuestionLog({
      document_id: documentId,
      question_text: questionText.trim(),
      classified_type: classifiedType,
      answer_text: answerText,
      answer_origin: answerOrigin,
      resolution_step: resolutionStep,
      evidence_fact_ids: evidenceFactIds,
    });

    if (backwardOutcomeToLog && backwardOutcomeToLog.steps.length > 0) {
      this.engine.persistBackwardTrace(savedQuestion.id, backwardOutcomeToLog);
    }

    const response: AskQuestionResponse = {
      question_id: savedQuestion.id,
      document_id: documentId,
      question_text: savedQuestion.question_text,
      classified_type: classifiedType,
      answer_text: answerText,
      answer_origin: answerOrigin,
      resolution_step: resolutionStep,
      nearest_match_details: nearestMatchDetails,
      matched_entities: query.matchedEntities.map((e) => e.name),
      keywords_used: query.keywords,
      evidence,
      proof_trace: proofTrace,
      created_at: savedQuestion.created_at,
    };

    if (options?.debug) {
      response.debug = debugTrace;
    }

    return response;
  }
}
