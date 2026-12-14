/**
 * Rule-Based Question Classifier (Section 8.1).
 *
 * Classical-AI Technique: Deterministic regex/keyword-trigger classification
 * mapping natural-language questions into one of 8 symbolic query categories:
 * DEFINITION, ATTRIBUTE, RELATIONSHIP, TEMPORAL, LOCATION, CAUSAL, YES_NO, LIST.
 */
import type { QuestionType } from '../db/models.ts';
import { normalizeText } from '../extraction/patterns.ts';

export interface QuestionClassificationRule {
  name: string;
  question_type: QuestionType;
  regex: RegExp;
  description: string;
  examples: string[];
  disambiguate?: (normalizedQuestion: string) => {
    question_type: QuestionType;
    rule_suffix: string;
  };
}

export const QUESTION_CLASSIFICATION_PATTERNS: QuestionClassificationRule[] = [
  {
    name: 'list_triggers',
    question_type: 'LIST',
    regex: /^(?:list\b|list all\b|what are (?:the|all)\b|name all\b|which\b.*\ball\b)/,
    description: 'Matches enumeration / list-all prompts.',
    examples: ["List all of Marie Curie's awards.", 'What are all the discoveries of Marie Curie?'],
  },
  {
    name: 'causal_prefix_why',
    question_type: 'CAUSAL',
    regex: /^(?:why\b|what caused\b|what led to\b|what triggered\b|what resulted in\b|how did .* happen)/,
    description: 'Matches direct causal questions starting with why / what caused / what led to.',
    examples: ["Why did Acme Corp's revenue grow?", 'What caused faster delivery times?'],
  },
  {
    name: 'causal_embedded',
    question_type: 'CAUSAL',
    regex: /\b(?:why\s+(?:did|does|is|was)|what\s+(?:did|does|will)\s+.+\s+(?:cause|trigger|lead to))\b/,
    description: 'Matches embedded causal phrasing such as "What did X cause?".',
    examples: ['What did Supply chain automation cause?'],
  },
  {
    name: 'temporal_triggers',
    question_type: 'TEMPORAL',
    regex: /^(?:when\b|what year\b|in what year\b|which year\b|since when\b|(?:what|which\s+[a-z]+)\s+(?:happened|occurred|took\s+place|started|began)\s+(?:before|after|in|during)\b)/,
    description: 'Matches time/year and temporal-ordering questions.',
    examples: ['When was Marie Curie born?', 'When was Acme Corp founded?', 'What happened before the finals?'],
  },
  {
    name: 'location_triggers',
    question_type: 'LOCATION',
    regex: /^(?:where\b|in which (?:city|country|state|region|place)\b|(?:which|what) (?:city|country|state|region|place)\s+(?:is|was)\b)/,
    description: 'Matches spatial/location questions including "Where..." and "Which city/country...".',
    examples: ['Where was Marie Curie born?', 'Where is Acme Corp headquartered?'],
  },
  {
    name: 'relationship_triggers',
    question_type: 'RELATIONSHIP',
    regex: /(?:^how (?:are|is) .+ (?:related|connected)\b|\b(?:related to|connected to|relationship between|connection between|belongs to|part of)\b)/,
    description: 'Matches entity-relationship and containment questions.',
    examples: ['How are Acme Robotics and Acme Corp related?', 'Is Poland part of Central Europe?'],
  },
  {
    name: 'definition_and_summary_triggers',
    question_type: 'DEFINITION',
    regex: /^(?:who is\b|who was\b|what is\b|what was\b|define\b|what (?:information|facts) (?:is|are) (?:available|known) about\b|tell me about\b)/,
    description: 'Matches entity summaries and definitions, disambiguating birthplace/location, possessives, and attribute nouns.',
    examples: ['Who is Marie Curie?', 'What is Acme Corp?', 'What facts are known about Ravi?'],
    disambiguate: (q) => {
      if (/\b(?:birthplace|headquarters|location|situated|located)\b/.test(q)) {
        return { question_type: 'LOCATION', rule_suffix: ':disambiguated_location' };
      }
      if (
        /'s\s+[a-z0-9]/.test(q) ||
        /\b(?:role|color|age|nationality|price|cost|weight|size|year|battery|duration|temperature|speed|height|length|width|score|capacity|ingredients?|tallest|largest|longest|oldest|smallest|fastest|highest|cheapest|lightest|heaviest)\b/.test(
          q,
        )
      ) {
        return { question_type: 'ATTRIBUTE', rule_suffix: ':disambiguated_attribute' };
      }
      return { question_type: 'DEFINITION', rule_suffix: '' };
    },
  },
  {
    name: 'attribute_who_which_what_triggers',
    question_type: 'ATTRIBUTE',
    regex: /^(?:who\s+(?:studies|studied|invented|discovered|uncovered|identified|developed|created|designed|produces|manufactures|launched|released|founded|established|works|worked|serves|attends|enrolled|graduated|teaches|instructs|won|received|earned|defeated|beat|scored|uses|makes|bakes)\b|which\s+(?:university|institution|school|year|organization|company|city|country|award|prize|product|team|device|ingredient|model|laptop|mountain|river)\b|which\b.*\b(?:won|discovered|invented|developed|produces|launched|costs|weighs|measures|lasts|defeated|beat|scored|studies|attends|teaches)\b|how (?:many|old|much|long|heavy|tall|fast|hot|cold|often)\b|what (?:color|did|does|awards?|prizes?|products?|role|year|subjects?|ingredients?|score|temperature|weight|price|cost)\b)/,
    description: 'Matches reverse-entity and specific attribute/quantity/predicate queries.',
    examples: [
      'What did Marie Curie discover?',
      'Who studies Artificial Intelligence?',
      'Which university does Ravi attend?',
      'How much does the Falcon X1 weigh?',
    ],
  },
  {
    name: 'yes_no_triggers',
    question_type: 'YES_NO',
    regex: /^(?:is|are|was|were|did|does|do|can|could|has|have|had)\b/,
    description: 'Matches boolean verification questions.',
    examples: [
      "Is Marie Curie's birthplace in Poland?",
      'Did Marie Curie study in France?',
      'Is Acme Robotics affiliated with United States?',
    ],
  },
  {
    name: 'attribute_keyword_fallback',
    question_type: 'ATTRIBUTE',
    regex: /\b(?:discovered|uncovered|produces|manufactures|launched|released|role|nationality|studies|attends|invented|developed|created|received|earned|costs|weighs|measures|lasts|defeated|scored|contains|includes|requires)\b/,
    description: 'Fallback trigger when an attribute/action verb appears inside the question.',
    examples: ['Marie Curie discovered what?'],
  },
];

export function getQuestionClassificationPatternsMetadata(): {
  name: string;
  question_type: QuestionType;
  pattern: string;
  flags: string;
  description: string;
  examples: string[];
}[] {
  return QUESTION_CLASSIFICATION_PATTERNS.map((rule) => ({
    name: rule.name,
    question_type: rule.question_type,
    pattern: rule.regex.source,
    flags: rule.regex.flags,
    description: rule.description,
    examples: rule.examples,
  }));
}

export function classifyQuestionWithDetail(questionText: string): {
  question_type: QuestionType;
  matched_rule: string;
  matched_pattern: string;
  normalized_question: string;
} {
  const q = normalizeText(questionText);

  for (const rule of QUESTION_CLASSIFICATION_PATTERNS) {
    if (rule.regex.test(q)) {
      if (rule.disambiguate) {
        const res = rule.disambiguate(q);
        return {
          question_type: res.question_type,
          matched_rule: `${rule.name}${res.rule_suffix}`,
          matched_pattern: rule.regex.source,
          normalized_question: q,
        };
      }
      return {
        question_type: rule.question_type,
        matched_rule: rule.name,
        matched_pattern: rule.regex.source,
        normalized_question: q,
      };
    }
  }

  return {
    question_type: 'DEFINITION',
    matched_rule: 'default_definition_fallback',
    matched_pattern: '',
    normalized_question: q,
  };
}

export function classifyQuestion(questionText: string): QuestionType {
  return classifyQuestionWithDetail(questionText).question_type;
}
