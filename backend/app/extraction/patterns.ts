/**
 * Rule-Based Extraction Patterns, Entity/Predicate Normalization, Title Folding,
 * Entity Heuristics, and Stopwords.
 *
 * Classical-AI Technique: Pattern-based symbolic extraction (regex + lexical
 * heuristics + hand-curated synonym dictionaries + stopword list).
 * Zero NLP toolkits, POS taggers, embeddings, or LLMs.
 */
import type { EntityType } from '../db/models.ts';

export const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by',
  'for', 'with', 'about', 'against', 'between', 'into', 'through', 'during',
  'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out',
  'on', 'off', 'over', 'under', 'again', 'further', 'once', 'here', 'there',
  'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
  'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very',
  'can', 'will', 'just', 'should', 'now', 'is', 'are', 'was', 'were', 'be',
  'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did', 'doing',
  'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'am', 'of',
  'as', 'it', 'its', 'they', 'them', 'their', 'he', 'him', 'his', 'she', 'her',
  'hers', 'we', 'our', 'you', 'your', 'where', 'why', 'how', 'many', 'much',
  'list', 'tell', 'me', 'give', 'show', 'find', 'please', 'all', 'also',
]);

export interface ExtractedTripleCandidate {
  subject: string;
  predicate: string;
  object: string;
  objectIsLiteral?: boolean;
  objectTypeHint?: EntityType;
  templateName: string;
}

export interface ExtractionTemplate {
  name: string;
  regex: RegExp;
  predicates: string[];
  isFallback?: boolean;
  extract: (match: RegExpMatchArray) => ExtractedTripleCandidate[];
}

export function normalizeWhitespace(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeText(raw: string): string {
  return normalizeWhitespace(raw).toLowerCase();
}

/**
 * Strip punctuation (while preserving decimal digits like 1.4 or 2.5),
 * collapse whitespace, and lowercase for consistent KB comparisons.
 */
export function normalizeEntityMatchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/'s\b/g, '')
    .replace(/[?!,;:"'()[\]{}]/g, ' ')
    .replace(/(?<!\d)\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const HONORIFIC_PREFIX_RE =
  /^(?:Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?|Miss|Sir|Lady|Lord|Capt\.?|Captain|Gen\.?|General|Coach)\s+/i;

/**
 * Fold title variants ("Dr. X", "Professor X", "Mr. X") to canonical "X".
 */
export function foldEntityTitle(raw: string): string {
  let cleaned = normalizeWhitespace(raw);
  // Strip up to two chained titles (e.g. "Prof. Dr. Marie Curie")
  for (let i = 0; i < 2; i++) {
    const next = cleaned.replace(HONORIFIC_PREFIX_RE, '').trim();
    if (next === cleaned || next.length < 2) break;
    cleaned = next;
  }
  return cleaned;
}

export const PREDICATE_SYNONYMS: Record<string, string[]> = {
  located_in: ['located in', 'is situated in', 'situated in', 'is found in', 'found in', 'is based in', 'based in', 'sits in', 'lies in', 'located at'],
  headquartered_in: ['headquartered in', 'is headquartered in', 'has headquarters in'],
  part_of: ['part of', 'is part of', 'belongs to', 'is a region of', 'included in', 'is included in'],
  subsidiary_of: ['subsidiary of', 'is a subsidiary of', 'owned by', 'is owned by', 'division of', 'operates under'],
  works_at: ['works at', 'worked for', 'works for', 'employed by', 'is employed at', 'serves at'],
  studied_at: ['studied at', 'attends', 'attended', 'enrolled at', 'enrolled in', 'graduated from', 'was educated at'],
  studies: ['studies', 'is studying', 'majors in', 'specializes in', 'researches'],
  teaches: ['teaches', 'taught', 'instructs', 'lectures in', 'lectures on'],
  won_award: ['won', 'received', 'was awarded', 'earned'],
  discovered: ['discovered', 'uncovered', 'identified'],
  invented: ['invented', 'designed', 'formulated'],
  developed: ['developed', 'created', 'pioneered'],
  produces: ['produces', 'manufactures', 'builds', 'makes', 'fabricates'],
  launched: ['launched', 'released', 'introduced', 'unveiled'],
  causes: ['caused', 'causes', 'led to', 'which led to', 'resulted in', 'resulting in', 'triggered', 'sparked', 'brought about', 'so that'],
  caused_by: ['because', 'because of', 'due to', 'owing to', 'as a result of'],
  role_of: ['is the <role> of', 'serves as the <role> of', 'acts as the <role> of'],
  is_a: ['is a/an', 'serves as a/an', 'is known as a/an'],
  is: ['is/was/are/were (copula)'],
  has_attribute: ['has', 'have', 'possesses', 'features', 'contains', 'includes'],
  born_in: ['was born in', 'born in', 'hails from', 'originated from'],
  founded_in: ['founded in', 'established in', 'started in', 'formed in'],
  same_as: ['same as', 'also known as', 'aka', 'identical to'],
  occurred_before: ['occurred before', 'happened before', 'preceded', 'took place before'],
  occurred_after: ['occurred after', 'happened after', 'took place after'],
};

const CANONICAL_PREDICATE_LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [canonical, variants] of Object.entries(PREDICATE_SYNONYMS)) {
    map.set(canonical.toLowerCase(), canonical);
    for (const v of variants) {
      const norm = v.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (norm && !v.includes('<') && !v.includes('(')) {
        map.set(norm, canonical);
      }
      map.set(v.toLowerCase(), canonical);
    }
  }
  // Additional direct aliases
  map.set('situated_in', 'located_in');
  map.set('is_situated_in', 'located_in');
  map.set('found_in', 'located_in');
  map.set('is_found_in', 'located_in');
  map.set('based_in', 'located_in');
  map.set('is_based_in', 'located_in');
  map.set('sits_in', 'located_in');
  map.set('lies_in', 'located_in');
  map.set('belongs_to', 'part_of');
  map.set('included_in', 'part_of');
  map.set('owned_by', 'subsidiary_of');
  map.set('employed_by', 'works_at');
  map.set('manufactures', 'produces');
  map.set('builds', 'produces');
  map.set('makes', 'produces');
  map.set('fabricates', 'produces');
  map.set('released', 'launched');
  map.set('introduced', 'launched');
  map.set('unveiled', 'launched');
  map.set('received', 'won_award');
  map.set('earned', 'won_award');
  map.set('was_awarded', 'won_award');
  map.set('uncovered', 'discovered');
  map.set('identified', 'discovered');
  map.set('led_to', 'causes');
  map.set('which_led_to', 'causes');
  map.set('resulted_in', 'causes');
  map.set('resulting_in', 'causes');
  map.set('triggered', 'causes');
  map.set('so_that', 'causes');
  map.set('due_to', 'caused_by');
  map.set('owing_to', 'caused_by');
  map.set('as_a_result_of', 'caused_by');
  map.set('aka', 'same_as');
  map.set('also_known_as', 'same_as');
  map.set('identical_to', 'same_as');
  map.set('happened_before', 'occurred_before');
  map.set('preceded', 'occurred_before');
  return map;
})();

/**
 * Collapse variant predicate phrasings to their canonical KB predicate.
 */
export function canonicalizePredicate(raw: string): string {
  const cleaned = normalizeWhitespace(raw)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'related_to';
  return CANONICAL_PREDICATE_LOOKUP.get(cleaned) || cleaned;
}

function cleanPhrase(raw: string): string {
  return foldEntityTitle(
    raw
      .trim()
      .replace(/^[Tt]he\s+(?=[A-Z])/, '')
      .replace(/^(?:a|an)\s+/i, '')
      .replace(/[.;,!?]+$/, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function cleanSubject(raw: string): string {
  return foldEntityTitle(
    raw
      .trim()
      .replace(/^(?:The|the)\s+(?=[A-Z])/, '')
      .replace(/[.,;!?]+$/, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function normalizeAttrKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
}

function normalizeUnitKey(rawUnit: string, rawNumber: string): { unit: string; number: string } {
  let num = rawNumber.trim();
  let unit = rawUnit.trim();
  if (num.startsWith('$')) {
    num = num.slice(1);
    unit = unit ? `dollars_${unit}` : 'dollars';
  }
  const uLower = unit.toLowerCase();
  if (uLower === '%' || uLower === 'percent') {
    return { unit: 'percent', number: num };
  }
  if (uLower === '°f' || uLower === 'f') {
    return { unit: 'fahrenheit', number: num };
  }
  if (uLower === '°c' || uLower === 'c') {
    return { unit: 'celsius', number: num };
  }
  const norm = uLower
    .replace(/°/g, 'degrees_')
    .replace(/%/g, 'percent')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return { unit: norm || 'units', number: num };
}

/**
 * Split conjunction lists such as "X, Y, and Z" into individual items while
 * avoiding false splits on dates ("January 15, 2024") or names ("Washington, D.C.").
 */
export function splitConjunctionList(phrase: string): string[] {
  const trimmed = phrase.trim().replace(/[.;!?]+$/, '');
  if (!trimmed) return [];
  // Guard dates like "January 15, 2024" or abbreviations like "Washington, D.C."
  if (/^(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s*\d{4}$/i.test(trimmed)) {
    return [trimmed];
  }
  if (/,\s*(?:D\.?C\.?|Inc\.?|Corp\.?|Ltd\.?|LLC|Jr\.?|Sr\.?)\.?$/i.test(trimmed)) {
    return [trimmed];
  }
  if (!/,\s*|\s+(?:and|or)\s+/i.test(trimmed)) {
    return [trimmed];
  }

  // Must either contain comma+conjunction ("A, B, and C") or "A, B" or capitalized "A and B"
  const hasCommaAnd = /,\s*(?:and|or)\s+/i.test(trimmed);
  const commaParts = trimmed.split(/\s*,\s*/).filter(Boolean);
  if (hasCommaAnd || commaParts.length >= 2) {
    const items: string[] = [];
    for (const part of commaParts) {
      const subParts = part
        .split(/\s+(?:and|or)\s+/i)
        .map((s) => s.trim().replace(/^(?:and|or)\s+/i, '').trim())
        .filter(Boolean);
      for (const sp of subParts) {
        items.push(cleanPhrase(sp));
      }
    }
    const cleanItems = items.filter((it) => it.length >= 2);
    if (cleanItems.length >= 2) return cleanItems;
  }

  // Handle simple two-item "X and Y" when neither looks like a single compound concept
  const twoItem = trimmed.match(/^([A-Za-z0-9'-]+(?:\s+[A-Za-z0-9'-]+){0,2})\s+and\s+([A-Za-z0-9'-]+(?:\s+[A-Za-z0-9'-]+){0,2})$/i);
  if (twoItem) {
    const a = cleanPhrase(twoItem[1]);
    const b = cleanPhrase(twoItem[2]);
    if (a.length >= 2 && b.length >= 2 && !/^(?:research|supply|product|science)\b/i.test(a)) {
      return [a, b];
    }
  }

  return [cleanPhrase(trimmed)];
}

const PERSON_TITLES = /\b(?:Mr\.|Mrs\.|Ms\.|Dr\.|Prof\.|Professor|President|CEO|CTO|Director|Founder|Coach)\b/i;
const ORG_SUFFIXES = /\b(?:Corp\.?|Corporation|Inc\.?|Ltd\.?|LLC|University|Institute|Foundation|Company|Labs?|Group|Platform|Organization|Club|FC|Team|Association)\b/i;
const DATE_PATTERN = /^(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,\s*\d{4})?|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)\s+century|\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})$/i;
const LOCATION_HINT_WORDS = new Set([
  'Warsaw', 'Poland', 'Paris', 'France', 'Central Europe', 'Europe', 'Austin',
  'Texas', 'United States', 'USA', 'London', 'United Kingdom', 'Berlin', 'Germany',
  'Tokyo', 'Japan', 'California', 'New York', 'Boston', 'Chicago', 'Seattle',
  'Bangalore', 'India', 'England', 'Nepal', 'South America', 'North America', 'Asia',
]);

/**
 * Classify an entity string into one of the Schema's 6 entity types
 * using deterministic lexical/regex rules.
 */
export function classifyEntityType(
  name: string,
  contextSentence = '',
  roleHint?: EntityType,
): EntityType {
  if (roleHint) return roleHint;
  const trimmed = normalizeWhitespace(name);
  if (DATE_PATTERN.test(trimmed) || /^\d{4}$/.test(trimmed)) {
    return 'date';
  }
  if (ORG_SUFFIXES.test(trimmed)) {
    return 'organization';
  }
  if (LOCATION_HINT_WORDS.has(trimmed)) {
    return 'location';
  }
  const titleMatch = new RegExp(`(?:Mr\\.|Mrs\\.|Ms\\.|Dr\\.|Prof\\.|Professor|President)\\s+${escapeRegex(trimmed)}`, 'i');
  if (contextSentence && titleMatch.test(contextSentence)) {
    return 'person';
  }
  if (
    contextSentence &&
    new RegExp(`\\b${escapeRegex(trimmed)}\\b\\s+(?:was born|studied at|discovered|won|is a physicist|is a chemist|is the CEO|is the founder|scored)`, 'i').test(
      contextSentence,
    )
  ) {
    return 'person';
  }
  if (
    contextSentence &&
    new RegExp(`(?:located in|situated in|found in|based in|sits in|born in \\d{4} in|part of|headquartered in)\\s+(?:the\\s+)?${escapeRegex(trimmed)}\\b`, 'i').test(
      contextSentence,
    )
  ) {
    return 'location';
  }
  if (PERSON_TITLES.test(trimmed)) {
    return 'person';
  }
  if (/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}$/.test(trimmed)) {
    return 'person';
  }
  if (/^[a-z]/.test(trimmed) || /\b(?:radium|polonium|physics|chemistry|radioactivity|revenue|platform|sensors|battery|flour|sugar)\b/i.test(trimmed)) {
    return 'concept';
  }
  return 'other';
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Hand-written regex extraction templates ordered strictly from most specific
 * domain patterns -> Section A general structural patterns -> generic copula fallback.
 */
export const EXTRACTION_TEMPLATES: ExtractionTemplate[] = [
  // 1. "<X> was born in <YEAR> in <LOCATION>"
  {
    name: 'born_year_and_location',
    predicates: ['born_year', 'born_in'],
    regex: /^(.+?)\s+(?:was\s+)?born\s+in\s+(\d{4})\s+in\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const year = m[2].trim();
      const loc = cleanPhrase(m[3]);
      return [
        { subject: subj, predicate: 'born_year', object: year, objectIsLiteral: true, templateName: 'born_year_and_location' },
        { subject: subj, predicate: 'born_in', object: loc, templateName: 'born_year_and_location' },
      ];
    },
  },
  // 2. "<X> was founded/established/started/formed in <YEAR> in <LOCATION>"
  {
    name: 'founded_year_and_location',
    predicates: ['founded_in', 'headquartered_in'],
    regex: /^(.+?)\s+was\s+(?:founded|established|started|formed)\s+in\s+(\d{4})\s+in\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const year = m[2].trim();
      const loc = cleanPhrase(m[3]);
      return [
        { subject: subj, predicate: 'founded_in', object: year, objectIsLiteral: true, templateName: 'founded_year_and_location' },
        { subject: subj, predicate: 'headquartered_in', object: loc, templateName: 'founded_year_and_location' },
      ];
    },
  },
  // 3. "<X> was born/founded/established/started/formed in <DATE/LOCATION>" or "<X> hails/originated from <LOCATION>"
  {
    name: 'born_or_founded_in',
    predicates: ['born_year', 'born_in', 'founded_in'],
    regex: /^(.+?)\s+(?:was\s+(born|founded|established|started|formed)\s+in|(?:hails|originated)\s+from)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const verb = (m[2] || 'born').toLowerCase();
      const target = cleanPhrase(m[3]);
      const pred = verb === 'born' ? (/^\d{4}$/.test(target) ? 'born_year' : 'born_in') : 'founded_in';
      return [{ subject: subj, predicate: pred, object: target, objectIsLiteral: /^\d{4}$/.test(target), templateName: 'born_or_founded_in' }];
    },
  },
  // 3b. "<City> is the capital of <Country>"
  {
    name: 'capital_of',
    predicates: ['has_role', 'role_of', 'located_in'],
    regex: /^(.+?)\s+(?:is|was)\s+the\s+capital\s+of\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const city = cleanSubject(m[1]);
      const country = cleanSubject(m[2]);
      return [
        { subject: city, predicate: 'has_role', object: 'capital', objectIsLiteral: true, templateName: 'capital_of' },
        { subject: city, predicate: 'role_of', object: country, templateName: 'capital_of' },
        { subject: city, predicate: 'located_in', object: country, templateName: 'capital_of' },
      ];
    },
  },
  // 4. "<X> is/serves as/acts as the <ROLE> of <Y>"
  {
    name: 'role_of',
    predicates: ['has_role', 'role_of'],
    regex: /^(.+?)\s+(?:is|was|serves\s+as|acts\s+as)\s+the\s+([^.!?]+?)\s+of\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const role = cleanPhrase(m[2]);
      const org = cleanSubject(m[3]);
      return [
        { subject: subj, predicate: 'has_role', object: role, objectIsLiteral: true, templateName: 'role_of' },
        { subject: subj, predicate: 'role_of', object: org, templateName: 'role_of' },
      ];
    },
  },
  // 5. "<X> is a subsidiary/division of <Y>" / "is owned by <Y>" / "operates under <Y>"
  {
    name: 'subsidiary_of',
    predicates: ['subsidiary_of'],
    regex: /^(.+?)\s+(?:is\s+(?:a\s+subsidiary|a\s+division|owned)\s+(?:of|by)|operates\s+under)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'subsidiary_of', object: cleanSubject(m[2]), templateName: 'subsidiary_of' },
    ],
  },
  // 5b. "<Person> works/worked/serves/is employed at/for/by <Org>"
  {
    name: 'works_at',
    predicates: ['works_at'],
    regex: /^(.+?)\s+(?:works|worked|serves|is\s+employed)\s+(?:at|for|by)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'works_at', object: cleanSubject(m[2]), templateName: 'works_at' },
    ],
  },
  // 6. "<X> is located/headquartered/based/situated/found/positioned in <Y>" / "<X> sits/lies in <Y>"
  {
    name: 'located_in',
    predicates: ['located_in', 'headquartered_in'],
    regex: /^(.+?)\s+(?:(?:is|was|can\s+be)\s+(located|headquartered|based|situated|found|positioned)\s+(?:in|at)|has\s+(headquarters)\s+in|(sits|lies)\s+in)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const verb = (m[2] || m[3] || m[4] || 'located').toLowerCase();
      const pred = verb === 'headquartered' || verb === 'headquarters' ? 'headquartered_in' : 'located_in';
      return [
        { subject: cleanSubject(m[1]), predicate: pred, object: cleanPhrase(m[5]), templateName: 'located_in' },
      ];
    },
  },
  // 7. "<X> is part of <Y>" / "belongs to <Y>" / "is included in <Y>"
  {
    name: 'part_of',
    predicates: ['part_of'],
    regex: /^(.+?)\s+(?:is\s+(?:a\s+)?(?:part|region|component)\s+of|belongs\s+to|is\s+included\s+in)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'part_of', object: cleanPhrase(m[2]), templateName: 'part_of' },
    ],
  },
  // 7b. Alias / same_as: "<X> is also known as <Y>" / "<X> is the same as <Y>"
  {
    name: 'same_as_alias',
    predicates: ['same_as'],
    regex: /^(.+?)\s+(?:is\s+(?:also\s+known\s+as|the\s+same\s+as|identical\s+to)|is\s+abbreviated\s+as)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'same_as', object: cleanSubject(m[2]), templateName: 'same_as_alias' },
    ],
  },
  // 8. "<X> won/received/earned/was awarded <AWARD> in <YEAR>"
  {
    name: 'won_award_in_year',
    predicates: ['won_award', 'awarded_in'],
    regex: /^(.+?)\s+(?:won|received|earned|was\s+awarded)\s+(?:the\s+)?(.+?)\s+in\s+(\d{4})[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const award = cleanPhrase(m[2]);
      const year = m[3].trim();
      return [
        { subject: subj, predicate: 'won_award', object: award, templateName: 'won_award_in_year' },
        { subject: award, predicate: 'awarded_in', object: year, objectIsLiteral: true, templateName: 'won_award_in_year' },
      ];
    },
  },
  // 9. "<X> won/received/earned/was awarded <AWARD>"
  {
    name: 'won_award',
    predicates: ['won_award'],
    regex: /^(.+?)\s+(?:won|received|earned|was\s+awarded)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      return splitConjunctionList(m[2]).map((item) => ({
        subject: subj,
        predicate: 'won_award',
        object: item,
        templateName: 'won_award',
      }));
    },
  },
  // 10. "<X> discovered/uncovered/identified <Y>"
  {
    name: 'discovered',
    predicates: ['discovered'],
    regex: /^(.+?)\s+(?:discovered|uncovered|identified)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      return splitConjunctionList(m[2]).map((item) => ({
        subject: subj,
        predicate: 'discovered',
        object: item,
        templateName: 'discovered',
      }));
    },
  },
  // 10b. "<X> invented/developed/created/designed/formulated/pioneered <Y>"
  {
    name: 'invented_or_developed',
    predicates: ['invented', 'developed'],
    regex: /^(.+?)\s+(invented|developed|created|designed|formulated|pioneered)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const rawVerb = m[2].toLowerCase();
      const verb = rawVerb === 'invented' || rawVerb === 'designed' ? 'invented' : 'developed';
      return splitConjunctionList(m[3]).map((item) => ({
        subject: subj,
        predicate: verb,
        object: item,
        templateName: 'invented_or_developed',
      }));
    },
  },
  // 11. "<X> studied at/attends/attended/enrolled at/graduated from/was educated at <Y>"
  {
    name: 'studied_at',
    predicates: ['studied_at'],
    regex: /^(.+?)\s+(?:studied\s+at|attends|attended|enrolled\s+(?:at|in)|graduated\s+from|was\s+educated\s+at)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'studied_at', object: cleanSubject(m[2]), templateName: 'studied_at' },
    ],
  },
  // 11b. "<X> studies/majors in/specializes in/researches <Y>"
  {
    name: 'studies_subject',
    predicates: ['studies'],
    regex: /^(.+?)\s+(?:studies|is\s+studying|majors\s+in|specializes\s+in|researches)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      return splitConjunctionList(m[2]).map((item) => ({
        subject: subj,
        predicate: 'studies',
        object: item,
        templateName: 'studies_subject',
      }));
    },
  },
  // 11c. "<X> is in his/her/their <ORDINAL> year"
  {
    name: 'study_year',
    predicates: ['has_year'],
    regex: /^(.+?)\s+(?:is|was)\s+in\s+(?:his|her|their|the)?\s*([^.!?]+?\s+year)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'has_year', object: cleanPhrase(m[2]), objectIsLiteral: true, templateName: 'study_year' },
    ],
  },
  // 11d. "<X> teaches/instructs/lectures on <Y>"
  {
    name: 'teaches_subject',
    predicates: ['teaches'],
    regex: /^(.+?)\s+(?:teaches|taught|instructs|lectures\s+(?:on|in))\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      return splitConjunctionList(m[2]).map((item) => ({
        subject: subj,
        predicate: 'teaches',
        object: item,
        templateName: 'teaches_subject',
      }));
    },
  },
  // 12. Section A.6: "<X> because / because of / due to / owing to / as a result of <Y>"
  {
    name: 'causal_because',
    predicates: ['caused_by', 'causes'],
    regex: /^(.+?)\s+(?:because\s+of|because|due\s+to|owing\s+to|as\s+a\s+result\s+of)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const effect = cleanSubject(m[1]);
      const cause = cleanPhrase(m[2]);
      return [
        { subject: effect, predicate: 'caused_by', object: cause, objectIsLiteral: true, templateName: 'causal_because' },
        { subject: cause, predicate: 'causes', object: effect, templateName: 'causal_because' },
      ];
    },
  },
  // 13. Section A.6: "<X> caused/causes/led to/which led to/resulted in/resulting in/triggered/sparked/so that <Y>"
  {
    name: 'causal_caused',
    predicates: ['causes'],
    regex: /^(.+?)(?:,\s*(?:which\s+led\s+to|resulting\s+in|so\s+that)|\s+(?:caused|causes|which\s+led\s+to|led\s+to|resulting\s+in|resulted\s+in|triggered|sparked|brought\s+about|so\s+that))\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const cause = cleanSubject(m[1]);
      const effect = cleanPhrase(m[2]);
      return [
        { subject: cause, predicate: 'causes', object: effect, templateName: 'causal_caused' },
      ];
    },
  },
  // 14. "<X> launched/released/introduced/unveiled <Y> in <YEAR>"
  {
    name: 'launched_in_year',
    predicates: ['launched', 'launched_in'],
    regex: /^(.+?)\s+(?:launched|released|introduced|unveiled)\s+(?:the\s+)?(.+?)\s+in\s+(\d{4})[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const item = cleanPhrase(m[2]);
      const year = m[3].trim();
      return [
        { subject: subj, predicate: 'launched', object: item, templateName: 'launched_in_year' },
        { subject: item, predicate: 'launched_in', object: year, objectIsLiteral: true, templateName: 'launched_in_year' },
      ];
    },
  },
  // 14b. "<X> launched/released/introduced/unveiled <Y>"
  {
    name: 'launched_item',
    predicates: ['launched'],
    regex: /^(.+?)\s+(?:launched|released|introduced|unveiled)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      return splitConjunctionList(m[2]).map((item) => ({
        subject: subj,
        predicate: 'launched',
        object: item,
        templateName: 'launched_item',
      }));
    },
  },
  // 15. "<X> produces/manufactures/builds/makes/fabricates <Y>"
  {
    name: 'produces',
    predicates: ['produces'],
    regex: /^(.+?)\s+(?:produces|manufactures|builds|makes|fabricates)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      return splitConjunctionList(m[2]).map((item) => ({
        subject: subj,
        predicate: 'produces',
        object: item,
        templateName: 'produces',
      }));
    },
  },
  // 16. Section A.2: Possessive pattern "<X>'s <attribute> is/are/was/were <Y>" -> (X, has_<attribute>, Y)
  {
    name: 'possessive_attribute',
    predicates: ['has_*'],
    regex: /^(.+?)'s\s+([a-zA-Z0-9][a-zA-Z0-9\s-]{1,42}?)\s+(?:is|are|was|were)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const attr = normalizeAttrKey(m[2]);
      const val = cleanPhrase(m[3]);
      if (!attr || !val || /^(?:not|no|never)\b/i.test(val)) return [];
      return [
        {
          subject: subj,
          predicate: `has_${attr}`,
          object: val,
          objectIsLiteral: true,
          templateName: 'possessive_attribute',
        },
      ];
    },
  },
  // 17. Section A.3: Numeric/quantity currency pattern "<X> costs/retails for $<NUMBER>"
  {
    name: 'numeric_currency',
    predicates: ['has_value_dollars'],
    regex: /^(.+?)\s+(?:costs|cost|is\s+priced\s+at|retails\s+for)\s+(?:about\s+|approximately\s+)?\$(\d+(?:[.,]\d+)?)[.!?]?$/i,
    extract: (m) => [
      {
        subject: cleanSubject(m[1]),
        predicate: 'has_value_dollars',
        object: m[2].trim(),
        objectIsLiteral: true,
        templateName: 'numeric_currency',
      },
    ],
  },
  // 18. Section A.3: Numeric/quantity pattern "<X> is/has/costs/weighs/measures/lasts/supports/runs <NUMBER> <UNIT>"
  {
    name: 'numeric_quantity',
    predicates: ['has_value_*'],
    regex: /^(.+?)\s+(?:is|are|was|were|has|have|costs|cost|weighs|weigh|measures|measure|lasts|last|runs|run|contains|holds|reaches|consumes|supports|takes)\s+(?:about\s+|approximately\s+|up\s+to\s+|at\s+)?(\$?\d+(?:[.,]\d+)?)\s*([a-zA-Z%°][a-zA-Z0-9/%°.-]{0,18}(?:\s+(?:of\s+[a-zA-Z]+|per\s+[a-zA-Z]+))?)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const { unit, number } = normalizeUnitKey(m[3], m[2]);
      return [
        {
          subject: subj,
          predicate: `has_value_${unit}`,
          object: number,
          objectIsLiteral: true,
          templateName: 'numeric_quantity',
        },
      ];
    },
  },
  // 19. Section A.4a: Superlative pattern "<X> is/was the <SUPERLATIVE> <NOUN> [in/of <SCOPE>]"
  {
    name: 'superlative_attribute',
    predicates: ['is_superlative_*', 'is_a'],
    regex: /^(.+?)\s+(?:is|was)\s+the\s+(tallest|largest|longest|oldest|smallest|first|best|newest|fastest|highest|cheapest|heaviest|lightest|strongest|widest|deepest)\s+([a-zA-Z][a-zA-Z\s-]{1,35}?)(?:\s+(?:in|of|on|among)\s+(?:the\s+)?([^.!?]+))?[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const superlative = m[2].toLowerCase();
      const noun = normalizeAttrKey(m[3]);
      const scope = m[4] ? cleanPhrase(m[4]) : null;
      const results: ExtractedTripleCandidate[] = [
        {
          subject: subj,
          predicate: `is_superlative_${noun}`,
          object: 'true',
          objectIsLiteral: true,
          templateName: 'superlative_attribute',
        },
      ];
      if (scope) {
        results.push({
          subject: subj,
          predicate: 'is_a',
          object: `${superlative} ${cleanPhrase(m[3])} in ${scope}`,
          objectIsLiteral: true,
          templateName: 'superlative_attribute',
        });
      }
      return results;
    },
  },
  // 20. Section A.4b: Comparative pattern "<X> is <COMPARATIVE> than <Y>"
  {
    name: 'comparative_than',
    predicates: ['comparative_than'],
    regex: /^(.+?)\s+(?:is|was|are|were|runs|weighs|lasts|performs)\s+(?:much\s+|far\s+|slightly\s+)?([a-z]+er|more\s+[a-z]+|less\s+[a-z]+|better|worse|faster|stronger|lighter|heavier|cheaper|longer|shorter|larger|smaller|older|newer|higher|lower|taller)\s+than\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      {
        subject: cleanSubject(m[1]),
        predicate: 'comparative_than',
        object: cleanSubject(m[3]),
        templateName: 'comparative_than',
      },
    ],
  },
  // 21. Section A.5a: Relative temporal ordering "<X> occurred/happened before/after <Y>"
  {
    name: 'temporal_ordering',
    predicates: ['occurred_before', 'occurred_after'],
    regex: /^(.+?)\s+(?:occurred|happened|took\s+place|started|began|was\s+(?:built|founded|launched|created|released|written|cooked))\s+(before|after)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const x = cleanSubject(m[1]);
      const rel = m[2].toLowerCase();
      const y = cleanSubject(m[3]);
      if (rel === 'before') {
        return [{ subject: x, predicate: 'occurred_before', object: y, templateName: 'temporal_ordering' }];
      }
      return [
        { subject: y, predicate: 'occurred_before', object: x, templateName: 'temporal_ordering' },
        { subject: x, predicate: 'occurred_after', object: y, templateName: 'temporal_ordering' },
      ];
    },
  },
  // 22. Section A.5b: Expanded dates, month-year, years, and centuries
  {
    name: 'temporal_date_century',
    predicates: ['occurred_in'],
    regex: /^(.+?)\s+(?:occurred|happened|took\s+place|started|began|ended|opened|closed|emerged|debuted|shipped|premiered|was\s+held|was\s+played|was\s+published|was\s+introduced|date[ds]?|originated)\s+(?:on|in|during)\s+(?:the\s+)?((?:\d{1,2}(?:st|nd|rd|th)\s+century)|(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,\s*\d{4})?)|(?:\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})|(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})|(?:\d{4}-\d{2}-\d{2})|(?:\d{4}))[.!?]?$/i,
    extract: (m) => [
      {
        subject: cleanSubject(m[1]),
        predicate: 'occurred_in',
        object: cleanPhrase(m[2]),
        objectTypeHint: 'date',
        templateName: 'temporal_date_century',
      },
    ],
  },
  // 23. Section A.7: Subject list enumeration splitting: "<X, Y, and Z> are/were <OBJECT>"
  {
    name: 'subject_list_copula',
    predicates: ['is_a', 'is'],
    regex: /^(.+?(?:,\s*[^.!?]+|\s+and\s+[^.!?]+))\s+(?:are|were)\s+(?:a\s+|an\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const items = splitConjunctionList(m[1]);
      if (items.length < 2) return [];
      const obj = cleanPhrase(m[2]);
      if (!obj || /^(?:not|no|never)\b/i.test(obj)) return [];
      return items.map((subj) => ({
        subject: subj,
        predicate: 'is_a',
        object: obj,
        objectIsLiteral: true,
        templateName: 'subject_list_copula',
      }));
    },
  },
  // 24. "<X> is/serves as/works as/is known as a/an <Y>"
  {
    name: 'is_a',
    predicates: ['is_a'],
    regex: /^(.+?)\s+(?:is|was|serves\s+as|works\s+as|is\s+known\s+as)\s+(?:a|an)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => [
      { subject: cleanSubject(m[1]), predicate: 'is_a', object: cleanPhrase(m[2]), objectIsLiteral: true, templateName: 'is_a' },
    ],
  },
  // 25. "<X> has/have/holds/possesses/features/contains/includes/uses/requires/provides/offers/supports <Y>" (with list splitting)
  {
    name: 'has_attribute',
    predicates: ['has_attribute'],
    regex: /^(.+?)\s+(?:has|have|holds|possesses|features|contains|includes|uses|requires|provides|offers|supports)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const items = splitConjunctionList(m[2]);
      return items.map((item) => ({
        subject: subj,
        predicate: 'has_attribute',
        object: item,
        objectIsLiteral: true,
        templateName: 'has_attribute',
      }));
    },
  },
  // 26. Section A.1: Generic preposition-relation extractor (ONLY runs if no specific template matched)
  {
    name: 'generic_preposition',
    predicates: ['prep_*'],
    regex: /^(.+?)\s+(?:is|was|are|were|sits|sat|lies|lay|stands|stood|runs|ran|lives|lived|grows|grew|operates|operated|trains|trained|competes|competed|plays|played|bakes|baked|simmers|simmered|cooks|cooked|rests|rested|hangs|hung|flies|flew|travels|traveled|arrived|departed|originates|originated|cools|cooled|charges|charged|wins|won|scored|defeated|[a-z]+(?:s|ed|ing))\s+(in|on|at|near|from|with|by|for|under|over|after|before|during|among)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const prep = m[2].toLowerCase();
      const val = cleanPhrase(m[3]);
      if (!subj || !val || /\b(?:not|never)\b/i.test(subj)) return [];
      const items = splitConjunctionList(val);
      return items.map((item) => ({
        subject: subj,
        predicate: `prep_${prep}`,
        object: item,
        templateName: 'generic_preposition',
      }));
    },
  },
  // 27. Section A.8: Generic copula fallback "<X> is/was/are/were <Y>" -> (X, is, Y)
  {
    name: 'generic_copula_fallback',
    predicates: ['is'],
    isFallback: true,
    regex: /^(.+?)\s+(?:is|was|are|were)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const obj = cleanPhrase(m[2]);
      if (!subj || !obj) return [];
      if (/^(?:not|no|never)\b/i.test(obj)) return [];
      return [
        { subject: subj, predicate: 'is', object: obj, objectIsLiteral: true, templateName: 'generic_copula_fallback' },
      ];
    },
  },
  // 28. Lowest-priority SVO action fallback for sparse unrelated topics (recipes, sports, specs)
  {
    name: 'generic_action_svo_fallback',
    predicates: ['related_to'],
    isFallback: true,
    regex: /^([A-Z0-9][^,;.!?]{1,60}?)\s+(scored|defeated|beat|won|lost|adds|mixes|combines|bakes|cooks|heats|preheats|serves|garnishes|delivers|ships|charges|measures|connects|tracks|records|lists|recommends|maintains)\s+([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const subj = cleanSubject(m[1]);
      const rawVerb = m[2].toLowerCase();
      if (/^(?:do|does|did|don't|doesn't|didn't|never|not)\b/i.test(subj)) return [];
      const items = splitConjunctionList(m[3]);
      return items.map((item) => ({
        subject: subj,
        predicate: canonicalizePredicate(rawVerb),
        object: item,
        objectIsLiteral: true,
        templateName: 'generic_action_svo_fallback',
      }));
    },
  },
  // 29. Imperative procedural fallback (e.g. recipes/instructions: "Bake the batter for 30 minutes.")
  {
    name: 'imperative_preposition_fallback',
    predicates: ['prep_*'],
    isFallback: true,
    regex: /^(Preheat|Bake|Cook|Mix|Combine|Simmer|Serve|Add|Heat|Whisk|Stir|Roast|Grill|Boil|Pour|Slice|Chop|Cool|Rest|Set|Install|Connect|Press|Hold|Freeze|Chill)\s+(?:the\s+)?(.+?)\s+(at|in|on|for|to|with|into|over|under|before|after|during)\s+(?:the\s+)?([^.!?]+)[.!?]?$/i,
    extract: (m) => {
      const target = cleanSubject(m[2]);
      const prep = m[3].toLowerCase();
      const value = cleanPhrase(m[4]);
      if (!target || !value) return [];
      return [
        {
          subject: target,
          predicate: `prep_${prep}`,
          object: value,
          objectIsLiteral: true,
          templateName: 'imperative_preposition_fallback',
        },
      ];
    },
  },
];

export function getExtractionTemplatesMetadata(): {
  name: string;
  pattern: string;
  flags: string;
  is_fallback: boolean;
  predicates_produced: string[];
}[] {
  return EXTRACTION_TEMPLATES.map((t) => ({
    name: t.name,
    pattern: t.regex.source,
    flags: t.regex.flags,
    is_fallback: Boolean(t.isFallback),
    predicates_produced: t.predicates,
  }));
}

/**
 * Tokenize text into normalized lowercased content keywords (stopword-filtered,
 * punctuation-stripped, whitespace-normalized).
 */
export function tokenizeKeywords(text: string): string[] {
  const tokens = normalizeEntityMatchText(text)
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  return Array.from(new Set(tokens));
}

/**
 * Propose entity candidates from a sentence using regex heuristics
 * (capitalized multi-word phrases with title folding, 4-digit years, dates).
 */
export function detectEntityCandidates(sentence: string): string[] {
  const candidates = new Set<string>();

  const capRegex = /\b([A-Z][a-zA-Z0-9'-]*(?:\s+(?:of|in|the|and|for)?\s*[A-Z][a-zA-Z0-9'-]*)*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = capRegex.exec(sentence)) !== null) {
    const val = foldEntityTitle(m[1]);
    if (val.length >= 2 && !STOPWORDS.has(val.toLowerCase())) {
      candidates.add(val);
    }
  }

  const yearRegex = /\b(1\d{3}|20\d{2})\b/g;
  while ((m = yearRegex.exec(sentence)) !== null) {
    candidates.add(m[1]);
  }

  return Array.from(candidates);
}
