export interface AnswerKeySchema {
  accepted?: string[];
  answer?: string | string[];
  caseSensitive?: boolean;
}

const CONTRACTION_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcan't\b/gi, 'cannot'],
  [/\bwon't\b/gi, 'will not'],
  [/\bshan't\b/gi, 'shall not'],
  [/\bdon't\b/gi, 'do not'],
  [/\bdoesn't\b/gi, 'does not'],
  [/\bdidn't\b/gi, 'did not'],
  [/\bisn't\b/gi, 'is not'],
  [/\baren't\b/gi, 'are not'],
  [/\bwasn't\b/gi, 'was not'],
  [/\bweren't\b/gi, 'were not'],
  [/\bhaven't\b/gi, 'have not'],
  [/\bhasn't\b/gi, 'has not'],
  [/\bhadn't\b/gi, 'had not'],
  [/\bcouldn't\b/gi, 'could not'],
  [/\bwouldn't\b/gi, 'would not'],
  [/\bshouldn't\b/gi, 'should not'],
  [/\bmustn't\b/gi, 'must not'],
  [/\bit's\b/gi, 'it is'],
  [/\bthat's\b/gi, 'that is'],
  [/\bthere's\b/gi, 'there is'],
  [/\bwhat's\b/gi, 'what is'],
  [/\blet's\b/gi, 'let us'],
  [/\bi'm\b/gi, 'i am'],
  [/\byou're\b/gi, 'you are'],
  [/\bwe're\b/gi, 'we are'],
  [/\bthey're\b/gi, 'they are'],
];

/**
 * Canonical UK -> US dictionary for irregular IELTS spelling pairs so both
 * US and UK answers compare identically after normalization.
 */
const UK_TO_US_WORD_MAP: Readonly<Record<string, string>> = {
  colour: 'color',
  colours: 'colors',
  coloured: 'colored',
  favour: 'favor',
  favours: 'favors',
  favourite: 'favorite',
  favourites: 'favorites',
  behaviour: 'behavior',
  behaviours: 'behaviors',
  neighbour: 'neighbor',
  neighbours: 'neighbors',
  neighbourhood: 'neighborhood',
  neighbourhoods: 'neighborhoods',
  labour: 'labor',
  labours: 'labors',
  honour: 'honor',
  honours: 'honors',
  humour: 'humor',
  flavour: 'flavor',
  flavours: 'flavors',
  harbour: 'harbor',
  harbours: 'harbors',
  centre: 'center',
  centres: 'centers',
  theatre: 'theater',
  theatres: 'theaters',
  metre: 'meter',
  metres: 'meters',
  kilometre: 'kilometer',
  kilometres: 'kilometers',
  centimetre: 'centimeter',
  centimetres: 'centimeters',
  litre: 'liter',
  litres: 'liters',
  travelling: 'traveling',
  travelled: 'traveled',
  traveller: 'traveler',
  travellers: 'travelers',
  cancelling: 'canceling',
  cancelled: 'canceled',
  modelling: 'modeling',
  modelled: 'modeled',
  labelled: 'labeled',
  labelling: 'labeling',
  counsellor: 'counselor',
  counsellors: 'counselors',
  jewellery: 'jewelry',
  defence: 'defense',
  offence: 'offense',
  pretence: 'pretense',
  licence: 'license',
  practise: 'practice',
  analyse: 'analyze',
  analysed: 'analyzed',
  analysing: 'analyzing',
  paralyse: 'paralyze',
  catalogue: 'catalog',
  catalogues: 'catalogs',
  dialogue: 'dialog',
  dialogues: 'dialogs',
  programme: 'program',
  programmes: 'programs',
  cheque: 'check',
  cheques: 'checks',
  grey: 'gray',
  plough: 'plow',
  tyre: 'tire',
  tyres: 'tires',
  aluminium: 'aluminum',
  sceptical: 'skeptical',
  enrolment: 'enrollment',
  fulfil: 'fulfill',
  fulfilment: 'fulfillment',
  skilful: 'skillful',
};

function sanitizeBaseText(raw: string): string {
  return raw
    .replace(/[\u2018\u2019\u201B`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .trim()
    .replace(/[.,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalizeSpellingToken(token: string): string {
  const mapped = UK_TO_US_WORD_MAP[token];
  if (mapped) return mapped;

  // Normalize common -isation/-ization and -ise/-ize suffixes (minimum length guard prevents mangling short words like "rise" / "wise")
  if (token.length >= 7 && token.endsWith('isation')) {
    return `${token.slice(0, -7)}ization`;
  }
  if (token.length >= 8 && token.endsWith('isations')) {
    return `${token.slice(0, -8)}izations`;
  }
  if (token.length >= 7 && token.endsWith('ising') && !token.endsWith('rising')) {
    return `${token.slice(0, -5)}izing`;
  }
  if (
    token.length >= 6 &&
    token.endsWith('ise') &&
    !['advise', 'devise', 'revise', 'supervise', 'comprise', 'surprise', 'exercise', 'promise', 'compromise', 'enterprise', 'disguise', 'franchise', 'merchandise', 'otherwise', 'clockwise', 'likewise'].includes(token)
  ) {
    return `${token.slice(0, -3)}ize`;
  }

  return token;
}

export function normalizeAnswerText(
  input: string,
  options?: { caseSensitive?: boolean; canonicalizeVariants?: boolean },
): string {
  let text = sanitizeBaseText(input);
  if (!text) return '';

  const caseSensitive = options?.caseSensitive === true;
  if (!caseSensitive) {
    text = text.toLowerCase();
  }

  if (!caseSensitive && options?.canonicalizeVariants !== false) {
    for (const [pattern, replacement] of CONTRACTION_MAP) {
      text = text.replace(pattern, replacement);
    }
    text = text
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map((word) => canonicalizeSpellingToken(word))
      .join(' ');
  }

  return text;
}

/**
 * Expands optional parenthetical segments in IELTS answer keys.
 * Example: "(the) urban allotment(s)" ->
 *   ["urban allotment", "urban allotments", "the urban allotment", "the urban allotments"]
 */
export function expandParentheticalVariants(template: string): string[] {
  const match = /\(([^()]+)\)/.exec(template);
  if (!match || match.index === undefined) {
    const cleaned = template.replace(/\s+/g, ' ').trim();
    return cleaned ? [cleaned] : [];
  }

  const before = template.slice(0, match.index);
  const optionalContent = match[1] ?? '';
  const after = template.slice(match.index + match[0].length);

  const withoutOptional = expandParentheticalVariants(`${before}${after}`);
  const withOptional = expandParentheticalVariants(`${before}${optionalContent}${after}`);

  return Array.from(new Set([...withoutOptional, ...withOptional]));
}

/**
 * Grades a student's answer against a Question's `answerKey` JSON payload.
 */
export function gradeObjectiveAnswer(
  userAnswer: string | null | undefined,
  rawAnswerKey: unknown,
): boolean {
  if (userAnswer === null || userAnswer === undefined) {
    return false;
  }

  if (!rawAnswerKey || typeof rawAnswerKey !== 'object') {
    return false;
  }

  const answerKey = rawAnswerKey as AnswerKeySchema;
  const rawAccepted = Array.isArray(answerKey.accepted)
    ? answerKey.accepted
    : Array.isArray(answerKey.answer)
      ? answerKey.answer
      : typeof answerKey.answer === 'string'
        ? [answerKey.answer]
        : [];
  const acceptedList = rawAccepted.filter((item): item is string => typeof item === 'string');
  if (acceptedList.length === 0) {
    return false;
  }

  const caseSensitive = answerKey.caseSensitive === true;
  const normalizedUserStrict = normalizeAnswerText(userAnswer, {
    caseSensitive,
    canonicalizeVariants: false,
  });

  if (!normalizedUserStrict) {
    return false;
  }

  const normalizedUserCanonical = normalizeAnswerText(userAnswer, {
    caseSensitive,
    canonicalizeVariants: !caseSensitive,
  });

  for (const candidate of acceptedList) {
    if (typeof candidate !== 'string') continue;
    const expandedCandidates = expandParentheticalVariants(candidate);

    for (const variant of expandedCandidates) {
      const targetStrict = normalizeAnswerText(variant, {
        caseSensitive,
        canonicalizeVariants: false,
      });
      if (normalizedUserStrict === targetStrict) {
        return true;
      }

      if (!caseSensitive) {
        const targetCanonical = normalizeAnswerText(variant, {
          caseSensitive: false,
          canonicalizeVariants: true,
        });
        if (normalizedUserCanonical === targetCanonical) {
          return true;
        }
        // Also compare hyphen/punctuation-relaxed tokens (compatible with ielts-web scoring.ts)
        const relax = (val: string) =>
          val
            .replace(/[.,;:!?"'’‘“”]/g, '')
            .replace(/[-–—]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (relax(normalizedUserCanonical) === relax(targetCanonical)) {
          return true;
        }
      }
    }
  }

  return false;
}
