/**
 * Rule-Based Fact & Entity Extractor with Coreference Resolution & Per-Sentence Logging.
 *
 * Classical-AI Technique: Deterministic template-based triple extraction
 * (Subject, Predicate, Object) over segmented sentences, simple pronoun
 * coreference resolution across ordered document sentences, title-variant
 * folding, canonical predicate normalization, and heuristic entity typing.
 */
import type { EntityType, TextSegmentRow } from '../db/models.ts';
import {
  EXTRACTION_TEMPLATES,
  canonicalizePredicate,
  classifyEntityType,
  detectEntityCandidates,
  foldEntityTitle,
  normalizeText,
  type ExtractedTripleCandidate,
} from './patterns.ts';

export interface CoreferenceContext {
  lastPerson: string | null;
  lastNonPerson: string | null;
  lastPlural: string | null;
  lastAny: string | null;
  knownEntitiesByLastName: Map<string, string>;
}

export function createCoreferenceContext(): CoreferenceContext {
  return {
    lastPerson: null,
    lastNonPerson: null,
    lastPlural: null,
    lastAny: null,
    knownEntitiesByLastName: new Map(),
  };
}

function updateCorefContext(
  ctx: CoreferenceContext,
  entities: { name: string; entity_type: EntityType }[],
  triples: { subject: string; subject_type: EntityType; object: string; object_type: EntityType | null }[],
): void {
  if (triples.length > 1) {
    // List emission -> remember plural list subjects if distinct
    const uniqueSubjs = Array.from(new Set(triples.map((t) => t.subject)));
    if (uniqueSubjs.length > 1) {
      ctx.lastPlural = uniqueSubjs[0];
    }
  }

  // Prefer triple subjects first as the salient discourse antecedent
  for (const t of triples) {
    ctx.lastAny = t.subject;
    if (t.subject_type === 'person') {
      ctx.lastPerson = t.subject;
      const parts = t.subject.split(/\s+/);
      if (parts.length >= 2) {
        ctx.knownEntitiesByLastName.set(parts[parts.length - 1].toLowerCase(), t.subject);
      }
    } else {
      ctx.lastNonPerson = t.subject;
    }
  }

  for (const ent of entities) {
    if (!ctx.lastAny) ctx.lastAny = ent.name;
    if (ent.entity_type === 'person') {
      if (!ctx.lastPerson) ctx.lastPerson = ent.name;
      const parts = ent.name.split(/\s+/);
      if (parts.length >= 2) {
        ctx.knownEntitiesByLastName.set(parts[parts.length - 1].toLowerCase(), ent.name);
      }
    } else if (!ctx.lastNonPerson) {
      ctx.lastNonPerson = ent.name;
    }
  }
}

/**
 * Resolve leading pronouns ("He", "She", "It", "Its", "His", "Her", "They", "Their")
 * and title+surname shorthand ("Dr. Curie" -> "Marie Curie") using prior sentence context.
 */
export function resolveCoreferences(sentence: string, ctx: CoreferenceContext): string {
  let working = sentence.trim();
  if (!working) return working;

  // Fold title + last-name to full previously known person ("Dr. Curie" -> "Marie Curie")
  working = working.replace(
    /\b(?:Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+([A-Z][a-zA-Z'-]+)\b/g,
    (full, surname: string) => {
      const fullPerson = ctx.knownEntitiesByLastName.get(surname.toLowerCase());
      return fullPerson || foldEntityTitle(full);
    },
  );

  // Leading possessive pronouns ("Its battery..." -> "Horizon X1's battery...")
  if (/^Its\s+/i.test(working)) {
    const target = ctx.lastNonPerson || ctx.lastAny;
    if (target) working = working.replace(/^Its\s+/i, `${target}'s `);
  } else if (/^(?:His|Her)\s+/i.test(working)) {
    const target = ctx.lastPerson || ctx.lastAny;
    if (target) working = working.replace(/^(?:His|Her)\s+/i, `${target}'s `);
  } else if (/^Their\s+/i.test(working)) {
    const target = ctx.lastPlural || ctx.lastNonPerson || ctx.lastAny;
    if (target) working = working.replace(/^Their\s+/i, `${target}'s `);
  }

  // Leading subject pronouns ("She discovered radium." -> "Marie Curie discovered radium.")
  if (/^(?:He|She)\b/i.test(working)) {
    const target = ctx.lastPerson || ctx.lastAny;
    if (target) working = working.replace(/^(?:He|She)\b/i, target);
  } else if (/^It\b/i.test(working)) {
    const target = ctx.lastNonPerson || ctx.lastAny;
    if (target) working = working.replace(/^It\b/i, target);
  } else if (/^They\b/i.test(working)) {
    const target = ctx.lastPlural || ctx.lastNonPerson || ctx.lastAny;
    if (target) working = working.replace(/^They\b/i, target);
  }

  // Mid-sentence pronoun after causal connective ("... because it ..." / "... because she ...")
  working = working.replace(
    /\b(because|due to|since)\s+(it|he|she|they)\b/gi,
    (full, conn: string, pron: string) => {
      const p = pron.toLowerCase();
      const target =
        p === 'he' || p === 'she'
          ? ctx.lastPerson || ctx.lastAny
          : p === 'they'
            ? ctx.lastPlural || ctx.lastNonPerson || ctx.lastAny
            : ctx.lastNonPerson || ctx.lastAny;
      return target ? `${conn} ${target}` : full;
    },
  );

  return working;
}

export interface SegmentExtractionOutput {
  segment_id: number;
  template_fired: string | null;
  entities: { name: string; entity_type: EntityType }[];
  triples: (ExtractedTripleCandidate & {
    subject_type: EntityType;
    object_type: EntityType | null;
  })[];
}

export function extractFromSentence(
  sentence: string,
  corefCtx?: CoreferenceContext,
): {
  templateFired: string | null;
  entities: { name: string; entity_type: EntityType }[];
  triples: (ExtractedTripleCandidate & {
    subject_type: EntityType;
    object_type: EntityType | null;
  })[];
} {
  const resolvedSentence = corefCtx ? resolveCoreferences(sentence, corefCtx) : sentence;
  const entityMap = new Map<string, EntityType>();
  const triples: (ExtractedTripleCandidate & {
    subject_type: EntityType;
    object_type: EntityType | null;
  })[] = [];
  let templateFired: string | null = null;

  // 1. Heuristic entity candidates
  for (const cand of detectEntityCandidates(resolvedSentence)) {
    const folded = foldEntityTitle(cand);
    if (folded) {
      entityMap.set(folded, classifyEntityType(folded, resolvedSentence));
    }
  }

  // 2. Match regex extraction templates strictly in priority order
  for (const template of EXTRACTION_TEMPLATES) {
    const match = resolvedSentence.match(template.regex);
    if (!match) continue;

    const extracted = template.extract(match);
    if (extracted.length === 0) continue;

    templateFired = template.name;

    for (const rawTriple of extracted) {
      const subject = foldEntityTitle(rawTriple.subject);
      const object = rawTriple.objectIsLiteral
        ? rawTriple.object.trim()
        : foldEntityTitle(rawTriple.object);
      const predicate = canonicalizePredicate(rawTriple.predicate);
      if (!subject || !object || normalizeText(subject) === normalizeText(object)) continue;
      if (
        predicate === 'is' &&
        /(?:^|\s)(?:by|with|for|in|on|at|from|to|of|as|under|over)$/i.test(object)
      ) {
        continue;
      }

      let subjHint: EntityType | undefined;
      let objHint: EntityType | undefined = rawTriple.objectTypeHint;

      if (predicate === 'located_in' || predicate === 'part_of') {
        objHint = 'location';
      } else if (predicate === 'born_in' || predicate === 'headquartered_in') {
        objHint = 'location';
      } else if (
        predicate === 'born_year' ||
        predicate === 'founded_in' ||
        predicate === 'awarded_in' ||
        predicate === 'launched_in' ||
        predicate === 'occurred_in'
      ) {
        if (/^\d{4}$/.test(object)) objHint = 'date';
      } else if (predicate === 'role_of' || predicate === 'subsidiary_of') {
        objHint = 'organization';
      } else if (predicate === 'studied_at' || predicate === 'works_at') {
        subjHint = 'person';
        objHint = 'organization';
      } else if (predicate === 'studies' || predicate === 'teaches') {
        subjHint = 'person';
        objHint = 'concept';
      } else if (predicate === 'has_year') {
        subjHint = 'person';
      } else if (predicate === 'won_award' || predicate === 'discovered' || predicate === 'invented') {
        subjHint = 'person';
        objHint = 'concept';
      } else if (predicate === 'developed') {
        objHint = 'concept';
      }

      const subjectType = classifyEntityType(subject, resolvedSentence, subjHint);
      entityMap.set(subject, subjectType);

      let objectType: EntityType | null = null;
      if (!rawTriple.objectIsLiteral) {
        objectType = classifyEntityType(object, resolvedSentence, objHint);
        entityMap.set(object, objectType);
      }

      triples.push({
        ...rawTriple,
        subject,
        predicate,
        object,
        subject_type: subjectType,
        object_type: objectType,
      });
    }

    if (triples.length > 0) {
      break;
    }
  }

  const entities = Array.from(entityMap.entries()).map(([name, entity_type]) => ({
    name,
    entity_type,
  }));

  if (corefCtx) {
    updateCorefContext(corefCtx, entities, triples);
  }

  if (triples.length === 0 && sentence.trim().length > 0) {
    console.debug(`[KnowledgeVault Extractor] template=NONE | sentence="${sentence.trim()}"`);
  } else if (triples.length > 0) {
    console.debug(
      `[KnowledgeVault Extractor] template=${templateFired} (${triples.length} triple(s)) | sentence="${sentence.trim()}"`,
    );
  }

  return {
    templateFired,
    entities,
    triples,
  };
}

export function extractFromSegments(segments: TextSegmentRow[]): SegmentExtractionOutput[] {
  const corefCtx = createCoreferenceContext();
  let totalTriples = 0;

  const outputs = segments.map((seg) => {
    const { templateFired, entities, triples } = extractFromSentence(seg.text, corefCtx);
    totalTriples += triples.length;
    return {
      segment_id: seg.id,
      template_fired: templateFired,
      entities,
      triples,
    };
  });

  if (segments.length > 0) {
    const avg = (totalTriples / segments.length).toFixed(2);
    console.info(
      `[KnowledgeVault Extractor] Summary: ${totalTriples} triples across ${segments.length} sentences (avg ${avg}/sentence)`,
    );
  }

  return outputs;
}
