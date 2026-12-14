/**
 * Symbolic Query Builder & Entity/Keyword Extractor (Section 8.2 - 8.3 + Section B/C/D).
 *
 * Classical-AI Technique: Tokenizes question, strips hardcoded stopwords,
 * folds honorific titles ("Dr. X" -> "X"), strips punctuation, matches tokens/phrases
 * against KB `entities` (via exact boundary OR case-insensitive substring), splits
 * exact lexical predicate expectations from synonym-expanded predicate sets, and
 * emits symbolic triple patterns (including wildcard predicates like `has_*`) for
 * backward chaining.
 */
import type { EntityWithFrame, QuestionType, TriplePattern } from '../db/models.ts';
import {
  STOPWORDS,
  canonicalizePredicate,
  escapeRegex,
  foldEntityTitle,
  normalizeEntityMatchText,
  normalizeText,
  tokenizeKeywords,
} from '../extraction/patterns.ts';

export type EntityMatchMode = 'exact_boundary' | 'question_substring' | 'entity_substring';

export interface MatchedEntityDetail {
  entity: EntityWithFrame;
  match_mode: EntityMatchMode;
  matched_token: string;
  position: number;
  score: number;
}

export interface StructuredKBQuery {
  classifiedType: QuestionType;
  matchedEntities: EntityWithFrame[];
  matchedEntityDetails: MatchedEntityDetail[];
  keywords: string[];
  exactPredicates: string[];
  synonymPredicates: string[];
  preferredPredicates: string[];
  usedSynonymPhrasing: boolean;
  directSubject: string | null;
  directObject: string | null;
  goalPatterns: TriplePattern[];
  requiresAffirmationMatch: boolean;
  reverseLookup?: boolean;
  allEntityFacts?: boolean;
  countQuery?: boolean;
}

const GENERIC_ENTITY_NOUNS = new Set([
  'university', 'institute', 'foundation', 'corporation', 'corp', 'company',
  'organization', 'platform', 'group', 'labs', 'laboratory', 'school', 'college',
  'city', 'country', 'state', 'region', 'place', 'world', 'capital', 'river',
  'mountain', 'tower', 'prize', 'award', 'year', 'research', 'theory', 'science',
  'united', 'central', 'north', 'south', 'east', 'west', 'america', 'europe',
  'new', 'product', 'line', 'delivery', 'times', 'customer', 'revenue',
  'team', 'match', 'final', 'laptop', 'oven', 'bowl', 'minutes', 'hours',
]);

const HONORIFIC_INLINE_RE =
  /\b(?:Dr|Prof|Professor|Mr|Mrs|Ms|Miss|Sir|Capt|Captain|Gen|General|Coach)\.?\s+/gi;

/**
 * Strip inline honorifics so "Where was Dr. Marie Curie born?" folds to
 * "Where was Marie Curie born?" consistently with KB title folding.
 */
function foldTitlesInQuestion(questionText: string): string {
  return questionText.replace(HONORIFIC_INLINE_RE, '');
}

/**
 * Match a candidate predicate against a literal or wildcard constraint
 * (e.g. "has_*", "has_value_*", "prep_*", "is_superlative_*").
 */
export function queryPredicateMatches(factPredicate: string, pattern: string): boolean {
  const fNorm = normalizeText(factPredicate);
  const pNorm = normalizeText(pattern);
  if (fNorm === pNorm) return true;
  if (pNorm.endsWith('*')) {
    const prefix = pNorm.slice(0, -1);
    return fNorm.startsWith(prefix);
  }
  return false;
}

export function queryPredicateMatchesAny(factPredicate: string, patterns: string[]): number {
  for (let i = 0; i < patterns.length; i++) {
    if (queryPredicateMatches(factPredicate, patterns[i])) {
      return i;
    }
  }
  return -1;
}

/**
 * Find known KB entities mentioned in the question using:
 * 1. Title-folded, punctuation-stripped, whitespace-normalized exact boundary match
 * 2. Case-insensitive substring match (question contains entity OR entity contains non-generic query phrase/token)
 */
export function matchEntitiesInQuestionDetailed(
  questionText: string,
  allEntities: EntityWithFrame[],
): MatchedEntityDetail[] {
  const foldedQuestion = foldTitlesInQuestion(questionText);
  const normalizedQuestion = normalizeEntityMatchText(foldedQuestion);

  const uniqueByName = new Map<string, EntityWithFrame>();
  for (const ent of allEntities) {
    const foldedName = foldEntityTitle(ent.name);
    const key = normalizeEntityMatchText(foldedName);
    if (!key) continue;
    const prev = uniqueByName.get(key);
    if (!prev || ent.fact_count > prev.fact_count) {
      uniqueByName.set(key, ent);
    }
  }

  const sorted = Array.from(uniqueByName.values()).sort(
    (a, b) => b.name.length - a.name.length,
  );

  const rawWords = foldedQuestion
    .replace(/'s\b/g, '')
    .replace(/[?!,;:"()]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const queryPhrases: { text: string; isMultiWord: boolean; isCapitalized: boolean }[] = [];
  for (let i = 0; i < rawWords.length; i++) {
    const w1 = rawWords[i].replace(/\.+$/g, '');
    const w1Norm = normalizeEntityMatchText(w1);
    if (
      w1Norm.length >= 3 &&
      !STOPWORDS.has(w1Norm) &&
      !GENERIC_ENTITY_NOUNS.has(w1Norm)
    ) {
      queryPhrases.push({
        text: w1Norm,
        isMultiWord: false,
        isCapitalized: /^[A-Z]/.test(w1) && i > 0,
      });
    }
    if (i + 1 < rawWords.length) {
      const w2 = rawWords[i + 1].replace(/\.+$/g, '');
      const w2Norm = normalizeEntityMatchText(w2);
      if (
        w1Norm.length >= 2 &&
        w2Norm.length >= 2 &&
        (!STOPWORDS.has(w1Norm) || !STOPWORDS.has(w2Norm))
      ) {
        const bigram = `${w1Norm} ${w2Norm}`;
        if (bigram.length >= 5) {
          queryPhrases.push({
            text: bigram,
            isMultiWord: true,
            isCapitalized: /^[A-Z]/.test(w1) || /^[A-Z]/.test(w2),
          });
        }
      }
    }
  }

  const candidates: MatchedEntityDetail[] = [];

  for (const ent of sorted) {
    const entNorm = normalizeEntityMatchText(foldEntityTitle(ent.name));
    if (entNorm.length < 2) continue;

    // 1. Exact boundary match
    const boundaryRegex = new RegExp(`(?:^|\\s)${escapeRegex(entNorm)}(?=$|\\s)`, 'i');
    const boundaryMatch = boundaryRegex.exec(normalizedQuestion);
    if (boundaryMatch) {
      const idx = normalizedQuestion.indexOf(entNorm);
      candidates.push({
        entity: ent,
        match_mode: 'exact_boundary',
        matched_token: ent.name,
        position: idx === -1 ? 0 : idx,
        score: 200 + entNorm.length,
      });
      continue;
    }

    // 2. Question contains entity as a case-insensitive substring (min 3 chars)
    if (entNorm.length >= 3 && normalizedQuestion.includes(entNorm)) {
      const idx = normalizedQuestion.indexOf(entNorm);
      candidates.push({
        entity: ent,
        match_mode: 'question_substring',
        matched_token: entNorm,
        position: idx,
        score: 120 + entNorm.length,
      });
      continue;
    }

    // 3. Entity contains a non-generic query phrase/token as a case-insensitive substring
    let bestPhrase: { text: string; score: number } | null = null;
    for (const phrase of queryPhrases) {
      const tokenBoundary = new RegExp(`(?:^|\\s)${escapeRegex(phrase.text)}(?=$|\\s)`, 'i');
      if (
        tokenBoundary.test(entNorm) ||
        (phrase.text.length >= 5 && entNorm.includes(phrase.text))
      ) {
        const score =
          (phrase.isMultiWord ? 90 : 60) +
          (phrase.isCapitalized ? 15 : 0) +
          phrase.text.length;
        if (!bestPhrase || score > bestPhrase.score) {
          bestPhrase = { text: phrase.text, score };
        }
      }
    }
    if (bestPhrase) {
      const idx = normalizedQuestion.indexOf(bestPhrase.text);
      candidates.push({
        entity: ent,
        match_mode: 'entity_substring',
        matched_token: bestPhrase.text,
        position: idx === -1 ? 0 : idx,
        score: bestPhrase.score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.entity.fact_count - a.entity.fact_count);
  const accepted: MatchedEntityDetail[] = [];
  const acceptedNorms: string[] = [];

  for (const cand of candidates) {
    const candNorm = normalizeEntityMatchText(foldEntityTitle(cand.entity.name));
    const coveredByLonger = acceptedNorms.some(
      (longer) => longer !== candNorm && longer.includes(candNorm),
    );
    if (coveredByLonger) continue;
    accepted.push(cand);
    acceptedNorms.push(candNorm);
  }

  accepted.sort((a, b) => {
    const aIsSub = a.match_mode === 'entity_substring' ? 1 : 0;
    const bIsSub = b.match_mode === 'entity_substring' ? 1 : 0;
    if (aIsSub !== bIsSub) return aIsSub - bIsSub;
    if (a.position !== b.position) return a.position - b.position;
    if (b.score !== a.score) return b.score - a.score;
    return b.entity.fact_count - a.entity.fact_count;
  });
  return accepted;
}

export function matchEntitiesInQuestion(
  questionText: string,
  allEntities: EntityWithFrame[],
): EntityWithFrame[] {
  return matchEntitiesInQuestionDetailed(questionText, allEntities).map((d) => d.entity);
}

const SYNONYM_PHRASING_REGEX =
  /\b(?:situated|found|based|sits|lies|uncovered|identified|manufactured|manufactures|fabricates|fabricated|released|introduced|unveiled|received|earned|belongs\s+to|included\s+in|owned\s+by|employed\s+by|employed\s+at|due\s+to|owing\s+to|as\s+a\s+result\s+of|led\s+to|triggered|sparked|also\s+known\s+as|aka|identical\s+to|happened\s+before|preceded)\b/i;

function dedupStrings(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

export function buildStructuredQuery(
  questionText: string,
  classifiedType: QuestionType,
  allEntities: EntityWithFrame[],
): StructuredKBQuery {
  const foldedText = foldTitlesInQuestion(questionText);
  const qLower = normalizeText(foldedText);
  const matchedEntityDetails = matchEntitiesInQuestionDetailed(foldedText, allEntities);
  const matchedEntities = matchedEntityDetails.map((d) => d.entity);
  const keywords = tokenizeKeywords(foldedText);
  const usedSynonymPhrasing = SYNONYM_PHRASING_REGEX.test(qLower);

  const primaryEntity = matchedEntities[0]?.name || null;
  const secondaryEntity = matchedEntities[1]?.name || null;

  let exactPredicates: string[] = [];
  let synonymPredicates: string[] = [];
  const goalPatterns: TriplePattern[] = [];
  let reverseLookup = false;
  let allEntityFacts = false;
  const countQuery = /^how many\b/.test(qLower);

  if (
    /^(?:who|which\s+(?:person|scientist|company|organization|institution|university|country|city|mountain|river|team|player|device|product|ingredient))\s+(?:studies|studied|invented|discovered|uncovered|identified|developed|created|designed|produces|manufactures|launched|released|founded|established|works|worked|serves|attends|enrolled|graduated|teaches|instructs|won|received|earned|defeated|beat|scored|uses|contains|includes|is\s+(?:located|situated|found|based|the\s+(?:tallest|largest|longest|oldest|smallest|fastest|highest|cheapest|lightest|heaviest)))\b/.test(
      qLower,
    ) ||
    /^what\s+(?:is|was)\s+(?:located|situated|found|based)\s+in\b/.test(qLower) ||
    /^(?:what|which\s+[a-z]+)\s+(?:happened|occurred|took\s+place)\s+(?:before|after)\b/.test(qLower)
  ) {
    reverseLookup = true;
  }

  // Detect explicit possessive attribute query (e.g. "What is X's battery life?")
  const possessiveAttrMatch = foldedText.match(
    /'s\s+([a-zA-Z0-9][a-zA-Z0-9\s-]{1,36}?)(?:\s*\?|$)/i,
  );
  const queriedPossessivePred = possessiveAttrMatch
    ? `has_${possessiveAttrMatch[1].toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`
    : null;

  if (classifiedType === 'DEFINITION') {
    if (
      /\b(?:information|facts)\s+(?:is|are)\s+(?:available|known)\s+about\b/.test(qLower) ||
      /^tell me about\b/.test(qLower)
    ) {
      allEntityFacts = true;
      exactPredicates = [];
      synonymPredicates = [];
    } else {
      exactPredicates = ['is_a', 'is', 'has_role', 'role_of'];
      synonymPredicates = [
        'same_as',
        'founded_in',
        'headquartered_in',
        'located_in',
        'has_*',
        'prep_*',
      ];
    }
    if (primaryEntity) {
      goalPatterns.push(
        { subject: primaryEntity, predicate: 'is_a', object: '?val' },
        { subject: primaryEntity, predicate: 'is', object: '?val' },
        { subject: primaryEntity, predicate: 'affiliated_with', object: '?val' },
        { subject: primaryEntity, predicate: '?pred:has_*', object: '?val' },
        { subject: primaryEntity, predicate: 'same_as', object: '?alias' },
      );
    }
  } else if (classifiedType === 'LOCATION') {
    if (/\bborn\b|\bbirthplace\b|\bhails\b|\boriginated\b/.test(qLower)) {
      exactPredicates = ['born_in', 'birthplace_in'];
      synonymPredicates = ['located_in', 'prep_in', 'prep_from'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'born_in', object: '?loc' },
          { subject: primaryEntity, predicate: 'birthplace_in', object: '?loc' },
        );
      }
    } else if (/\bheadquarter/.test(qLower)) {
      exactPredicates = ['headquartered_in'];
      synonymPredicates = ['located_in', 'prep_in', 'prep_at'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'headquartered_in', object: '?loc' },
          { subject: primaryEntity, predicate: 'located_in', object: '?loc' },
        );
      }
    } else if (/\bstudied\b|\bstudy\b|\benrolled\b|\bgraduated\b/.test(qLower)) {
      exactPredicates = ['studied_at', 'studied_in'];
      synonymPredicates = ['located_in', 'prep_at', 'prep_in'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'studied_in', object: '?loc' },
          { subject: primaryEntity, predicate: 'studied_at', object: '?loc' },
        );
      }
    } else if (/\baffiliated\b/.test(qLower)) {
      exactPredicates = ['affiliated_with_location'];
      synonymPredicates = ['located_in', 'prep_in'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: '?loc' },
          { subject: primaryEntity, predicate: 'located_in', object: '?loc' },
        );
      }
    } else {
      exactPredicates = usedSynonymPhrasing ? [] : ['located_in'];
      synonymPredicates = [
        'located_in',
        'headquartered_in',
        'part_of',
        'born_in',
        'affiliated_with_location',
        'prep_in',
        'prep_at',
        'prep_on',
        'prep_near',
        'prep_under',
        'prep_over',
      ];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'located_in', object: '?loc' },
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: '?loc' },
          { subject: primaryEntity, predicate: 'birthplace_in', object: '?loc' },
          { subject: primaryEntity, predicate: 'part_of', object: '?loc' },
        );
      }
    }
  } else if (classifiedType === 'TEMPORAL') {
    if (/\bbefore\b/.test(qLower)) {
      exactPredicates = ['occurred_before'];
      synonymPredicates = ['occurred_after', 'prep_before'];
      if (primaryEntity) {
        goalPatterns.push({ subject: '?prev', predicate: 'occurred_before', object: primaryEntity });
      }
    } else if (/\bafter\b/.test(qLower)) {
      exactPredicates = ['occurred_after', 'occurred_before'];
      synonymPredicates = ['prep_after'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'occurred_before', object: '?next' });
      }
    } else if (/\bborn\b/.test(qLower)) {
      exactPredicates = ['born_year'];
      synonymPredicates = ['occurred_in', 'prep_in'];
    } else if (/\bfound|establish|start|form/.test(qLower)) {
      exactPredicates = ['founded_in', 'active_since'];
      synonymPredicates = ['occurred_in', 'prep_in'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'active_since', object: '?year' });
      }
    } else if (/\blaunch|releas|introduc|unveil/.test(qLower)) {
      exactPredicates = ['launched_in'];
      synonymPredicates = ['occurred_in', 'prep_in', 'prep_on'];
    } else if (/\bwon|award|prize|receiv|earn/.test(qLower)) {
      exactPredicates = ['awarded_in'];
      synonymPredicates = ['occurred_in', 'prep_in'];
    } else if (/\bstud/.test(qLower)) {
      exactPredicates = ['has_year'];
      synonymPredicates = ['occurred_in', 'prep_in'];
    } else {
      exactPredicates = ['born_year', 'founded_in', 'awarded_in', 'launched_in', 'active_since', 'occurred_in', 'has_year'];
      synonymPredicates = ['prep_in', 'prep_on', 'prep_during', 'prep_for'];
    }
  } else if (classifiedType === 'CAUSAL') {
    if (/\b(?:what caused|what led to|what triggered|what resulted in)\b/.test(qLower)) {
      exactPredicates = usedSynonymPhrasing ? [] : ['causes'];
      synonymPredicates = ['causes', 'indirectly_causes', 'caused_by'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'causes', object: '?effect' },
          { subject: primaryEntity, predicate: 'indirectly_causes', object: '?effect' },
        );
      }
    } else {
      exactPredicates = usedSynonymPhrasing ? [] : ['caused_by', 'causes'];
      synonymPredicates = ['caused_by', 'causes', 'indirectly_causes'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: '?cause', predicate: 'indirectly_causes', object: primaryEntity },
          { subject: '?cause', predicate: 'causes', object: primaryEntity },
        );
      }
    }
  } else if (classifiedType === 'ATTRIBUTE') {
    if (queriedPossessivePred) {
      exactPredicates = [queriedPossessivePred];
      synonymPredicates = ['has_attribute'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: queriedPossessivePred, object: '?val' },
          { subject: primaryEntity, predicate: '?pred:has_*', object: '?val' },
        );
      }
    } else if (/\b(?:weigh|weighs|weight|how heavy)\b/.test(qLower)) {
      exactPredicates = ['has_value_kilograms', 'has_value_grams', 'has_value_pounds', 'has_value_ounces', 'has_weight'];
      synonymPredicates = ['has_value_*', 'has_*', 'has_attribute'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: '?pred:has_*', object: '?val' });
      }
    } else if (/\b(?:how long|duration|last|lasts|bake|simmer|cook|temperature|degrees)\b/.test(qLower)) {
      exactPredicates = ['has_value_minutes', 'has_value_hours', 'has_value_seconds', 'has_value_fahrenheit', 'has_value_celsius', 'prep_for', 'prep_at'];
      synonymPredicates = ['has_value_*', 'prep_*', 'has_*', 'has_attribute'];
    } else if (/\b(?:cost|costs|price|priced|retails|how much)\b/.test(qLower)) {
      exactPredicates = ['has_value_dollars', 'has_price', 'has_cost'];
      synonymPredicates = ['has_value_*', 'has_*', 'has_attribute'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: '?pred:has_*', object: '?val' });
      }
    } else if (/\b(?:tallest|largest|longest|oldest|smallest|first|best|newest|fastest|highest|cheapest|heaviest|lightest)\b/.test(qLower)) {
      exactPredicates = ['is_superlative_*', 'is_a'];
      synonymPredicates = ['is', 'has_*', 'has_attribute'];
    } else if (/\b(?:discover|uncover|identif)\b/.test(qLower)) {
      exactPredicates = /\bdiscover/i.test(qLower) ? ['discovered'] : [];
      synonymPredicates = ['discovered', 'contributed_to'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'contributed_to', object: '?val' });
      }
    } else if (/\b(?:invent|design|formulat)\b/.test(qLower)) {
      exactPredicates = ['invented'];
      synonymPredicates = ['contributed_to', 'discovered'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'contributed_to', object: '?val' });
      }
    } else if (/\b(?:develop|creat|pioneer)\b/.test(qLower)) {
      exactPredicates = ['developed'];
      synonymPredicates = ['produces', 'invented'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'produces', object: '?val' });
      }
    } else if (/\b(?:produc|manufactur|build|make|fabricat)\b/.test(qLower)) {
      exactPredicates = /\bproduc/i.test(qLower) ? ['produces'] : [];
      synonymPredicates = ['produces', 'developed'];
    } else if (/\b(?:launch|releas|introduc|unveil)\b/.test(qLower)) {
      exactPredicates = /\blaunch/i.test(qLower) ? ['launched'] : [];
      synonymPredicates = ['launched'];
    } else if (/\b(?:defeated|beat|won)\b/.test(qLower)) {
      exactPredicates = ['defeated', 'beat', 'won_award'];
      synonymPredicates = ['won_award', 'honored_with', 'prep_against'];
    } else if (/\b(?:role|position|title|capital)\b/.test(qLower)) {
      exactPredicates = ['has_role', 'role_of'];
      synonymPredicates = ['is_a', 'is'];
    } else if (/\b(?:work|employ|serv)\b/.test(qLower)) {
      exactPredicates = ['works_at'];
      synonymPredicates = ['affiliated_with', 'role_of'];
    } else if (/\byear\b/.test(qLower)) {
      exactPredicates = ['has_year', 'born_year', 'founded_in', 'launched_in', 'awarded_in'];
      synonymPredicates = ['occurred_in', 'prep_in'];
    } else if (/\b(?:attend|enroll|graduat|university|school|college|institution)\b/.test(qLower)) {
      exactPredicates = /\bstudied\b/.test(qLower) ? ['studied_at'] : [];
      synonymPredicates = ['studied_at', 'studied_in'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'studied_at', object: '?loc' },
          { subject: primaryEntity, predicate: 'studied_in', object: '?loc' },
        );
      }
    } else if (/\b(?:stud|major|specializ|research)\b/.test(qLower)) {
      exactPredicates = ['studies', 'studied_at'];
      synonymPredicates = ['studied_in'];
      if (primaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'studies', object: '?subj' },
          { subject: primaryEntity, predicate: 'studied_in', object: '?loc' },
        );
      }
    } else if (/\b(?:award|prize|won|win|receiv|earn|honor)\b/.test(qLower)) {
      exactPredicates = /\b(?:won|award|prize)\b/.test(qLower) ? ['won_award'] : [];
      synonymPredicates = ['won_award', 'honored_with'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'honored_with', object: '?val' });
      }
    } else if (/\b(?:teaches|taught|instruct|lectur)\b/.test(qLower)) {
      exactPredicates = ['teaches'];
      synonymPredicates = [];
    } else if (/\b(?:contain|include|feature|use|require|ingredient|made with|made of)\b/.test(qLower)) {
      exactPredicates = ['has_attribute'];
      synonymPredicates = ['has_*', 'prep_with', 'prep_of', 'is'];
    } else if (/\b(?:located|situated|found|based)\b/.test(qLower)) {
      exactPredicates = usedSynonymPhrasing ? [] : ['located_in'];
      synonymPredicates = ['located_in', 'headquartered_in', 'prep_in', 'prep_at'];
    } else {
      exactPredicates = ['has_attribute', 'has_year', 'studies', 'discovered', 'invented', 'developed', 'produces', 'launched', 'has_role', 'won_award', 'located_in'];
      synonymPredicates = ['has_*', 'has_value_*', 'is_superlative_*', 'is', 'prep_*'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: '?pred:has_*', object: '?val' });
      }
    }
  } else if (classifiedType === 'LIST') {
    if (/\b(?:award|prize|honor|receiv|earn|won)\b/.test(qLower)) {
      exactPredicates = ['won_award'];
      synonymPredicates = ['honored_with'];
      if (primaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'honored_with', object: '?val' });
      }
    } else if (/\b(?:discover|uncover|identif)\b/.test(qLower)) {
      exactPredicates = ['discovered'];
      synonymPredicates = ['contributed_to'];
    } else if (/\b(?:product|produc|manufactur|launch|releas)\b/.test(qLower)) {
      exactPredicates = ['produces', 'launched'];
      synonymPredicates = ['developed'];
    } else {
      exactPredicates = ['won_award', 'discovered', 'produces', 'launched', 'is_a', 'has_attribute'];
      synonymPredicates = ['has_*', 'has_value_*', 'is', 'prep_*'];
    }
  } else if (classifiedType === 'RELATIONSHIP') {
    if (/\b(?:part of|belongs to|region|component|included)\b/.test(qLower)) {
      exactPredicates = usedSynonymPhrasing ? [] : ['part_of'];
      synonymPredicates = ['part_of', 'located_in'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'part_of', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'located_in', object: secondaryEntity },
        );
      }
    } else if (/\b(?:subsidiary|owned|division)\b/.test(qLower)) {
      exactPredicates = ['subsidiary_of'];
      synonymPredicates = ['affiliated_with_location'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'subsidiary_of', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: secondaryEntity },
        );
      }
    } else if (/\b(?:same as|also known as|alias)\b/.test(qLower)) {
      exactPredicates = ['same_as'];
      synonymPredicates = ['is_a', 'is'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'same_as', object: secondaryEntity });
      }
    } else if (/\baffiliat/.test(qLower)) {
      exactPredicates = ['affiliated_with', 'affiliated_with_location'];
      synonymPredicates = ['role_of', 'subsidiary_of', 'works_at'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'affiliated_with', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: secondaryEntity },
        );
      }
    } else {
      exactPredicates = ['role_of', 'subsidiary_of', 'part_of', 'located_in', 'works_at', 'same_as'];
      synonymPredicates = ['affiliated_with', 'affiliated_with_location', 'comparative_than', 'occurred_before', 'prep_*'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'affiliated_with', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'located_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'part_of', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'same_as', object: secondaryEntity },
        );
      }
    }
  } else if (classifiedType === 'YES_NO') {
    if (/\bbirthplace\b|\bborn\b/.test(qLower)) {
      exactPredicates = ['born_in', 'birthplace_in'];
      synonymPredicates = ['located_in'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'birthplace_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'born_in', object: secondaryEntity },
        );
      }
    } else if (/\bbefore\b/.test(qLower)) {
      exactPredicates = ['occurred_before'];
      synonymPredicates = ['occurred_after', 'prep_before'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'occurred_before', object: secondaryEntity });
      }
    } else if (/\bafter\b/.test(qLower)) {
      exactPredicates = ['occurred_after'];
      synonymPredicates = ['occurred_before', 'prep_after'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push({ subject: secondaryEntity, predicate: 'occurred_before', object: primaryEntity });
      }
    } else if (/\bsame as\b|\balso known as\b|\bidentical\b/.test(qLower)) {
      exactPredicates = ['same_as'];
      synonymPredicates = ['is_a', 'is'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push({ subject: primaryEntity, predicate: 'same_as', object: secondaryEntity });
      }
    } else if (/\b(?:stud|attend|enroll|graduat)\b/.test(qLower)) {
      exactPredicates = ['studied_at', 'studied_in'];
      synonymPredicates = [];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'studied_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'studied_at', object: secondaryEntity },
        );
      }
    } else if (/\baffiliat/.test(qLower)) {
      exactPredicates = ['affiliated_with', 'affiliated_with_location'];
      synonymPredicates = [];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with', object: secondaryEntity },
        );
      }
    } else if (/\b(?:locat|situat|found|based|position|lies)\b/.test(qLower) || /\bin\b/.test(qLower)) {
      exactPredicates = usedSynonymPhrasing ? [] : ['located_in', 'headquartered_in'];
      synonymPredicates = [
        'located_in',
        'headquartered_in',
        'birthplace_in',
        'studied_in',
        'affiliated_with_location',
        'part_of',
        'prep_in',
        'prep_at',
      ];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'located_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'birthplace_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'studied_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: secondaryEntity },
        );
      }
    } else if (/\b(?:discover|uncover|identif)\b/.test(qLower)) {
      exactPredicates = /\bdiscover/i.test(qLower) ? ['discovered'] : [];
      synonymPredicates = ['discovered', 'contributed_to'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'discovered', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'contributed_to', object: secondaryEntity },
        );
      }
    } else if (/\b(?:won|award|receiv|earn|honor)\b/.test(qLower)) {
      exactPredicates = /\bwon\b/.test(qLower) ? ['won_award'] : [];
      synonymPredicates = ['won_award', 'honored_with'];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'won_award', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'honored_with', object: secondaryEntity },
        );
      }
    } else {
      exactPredicates = ['located_in', 'part_of', 'is_a', 'is', 'has_attribute', 'comparative_than'];
      synonymPredicates = [
        'has_*',
        'has_value_*',
        'affiliated_with',
        'affiliated_with_location',
        'birthplace_in',
        'studied_in',
        'prep_*',
      ];
      if (primaryEntity && secondaryEntity) {
        goalPatterns.push(
          { subject: primaryEntity, predicate: 'located_in', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'part_of', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with', object: secondaryEntity },
          { subject: primaryEntity, predicate: 'affiliated_with_location', object: secondaryEntity },
          { subject: primaryEntity, predicate: '?pred:has_*', object: secondaryEntity },
        );
      }
    }
  }

  exactPredicates = dedupStrings(exactPredicates.map((p) => (p.includes('*') ? p : canonicalizePredicate(p))));
  synonymPredicates = dedupStrings(
    synonymPredicates
      .map((p) => (p.includes('*') ? p : canonicalizePredicate(p)))
      .filter((p) => !exactPredicates.includes(p)),
  );
  const preferredPredicates = dedupStrings([...exactPredicates, ...synonymPredicates]);

  return {
    classifiedType,
    matchedEntities,
    matchedEntityDetails,
    keywords,
    exactPredicates,
    synonymPredicates,
    preferredPredicates,
    usedSynonymPhrasing,
    directSubject: primaryEntity,
    directObject: secondaryEntity,
    goalPatterns,
    requiresAffirmationMatch: classifiedType === 'YES_NO',
    reverseLookup,
    allEntityFacts,
    countQuery,
  };
}
