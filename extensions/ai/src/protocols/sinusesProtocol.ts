/**
 * Paranasal sinuses (ППН) report, built from the findings a reader marks in the
 * constructor: lowered transparency of one or both maxillary sinuses, darkening
 * of the frontal sinuses, and a deviated nasal septum.
 *
 * Three rules shape the wording:
 * - Only the maxillary sinuses carry a side. The frontal sinuses are reported
 *   as a pair and the nasal septum is one midline structure, so their phrases
 *   never name a side.
 * - With no finding marked the report is the plain normal one, word for word.
 * - A marked finding replaces only the sentence about that structure, so any
 *   combination of findings still reads as a whole report.
 *
 * Wording stays Russian regardless of the UI language, like the other text
 * protocols.
 */

import { toBodySides, type BodySide } from '../panels/classic/bodySide';
import type { TextProtocol } from './textProtocol';

/** How a maxillary sinus looks when its transparency drops. */
export const SINUS_DARKENING_TYPES = [
  'mural',
  'subtotal',
  'total',
  'cystic',
  'horizontal',
] as const;

export type SinusDarkeningType = (typeof SINUS_DARKENING_TYPES)[number];

export const DEFAULT_SINUS_DARKENING: SinusDarkeningType = 'mural';

/**
 * What follows "понижение прозрачности в виде …". The four patterns name the
 * shadow itself; the horizontal level names what produces it, which is why it
 * is the one pattern that reads as an exudate in the conclusion.
 */
const DARKENING_DESCRIPTION: Record<SinusDarkeningType, string> = {
  mural: 'пристеночного затемнения',
  subtotal: 'субтотального затемнения',
  total: 'тотального затемнения',
  cystic: 'кистовидного затемнения',
  horizontal: 'горизонтального уровня жидкости',
};

/** Prepositional feminine, agreeing with "пазуха". */
const MAXILLARY_SIDE_ADJECTIVE: Record<BodySide, string> = {
  right: 'правой',
  left: 'левой',
};

/** Genitive, agreeing with "признаки … синусита". */
const SINUSITIS_SIDE_ADJECTIVE: Record<BodySide, string> = {
  right: 'правостороннего',
  left: 'левостороннего',
};

/** Adverb the "Рентген-картина …" sentence needs: "синусита справа". */
const EXUDATIVE_SIDE_ADVERB: Record<BodySide, string> = {
  right: 'справа',
  left: 'слева',
};

export type SinusesFindings = {
  /** Sides whose maxillary sinus transparency is lowered; empty means normal. */
  maxillarySides: readonly BodySide[];
  /** Pattern of the maxillary darkening; ignored while no side is marked. */
  maxillaryDarkening: SinusDarkeningType;
  /** Darkening of the frontal sinuses — frontitis in the conclusion. */
  frontalDarkening: boolean;
  /** Deviated nasal septum. */
  septalDeviation: boolean;
};

/** Everything off: the report reads as the plain normal one. */
export const NORMAL_SINUSES: SinusesFindings = {
  maxillarySides: [],
  maxillaryDarkening: DEFAULT_SINUS_DARKENING,
  frontalDarkening: false,
  septalDeviation: false,
};

/**
 * The untouched report. It is kept as a literal rather than assembled from the
 * sentences below, because this is the wording radiologists expect to see and
 * copy. The double space after the colon matches the other protocols.
 */
export const SINUSES_NORMAL_PROTOCOL: TextProtocol = {
  region: 'Ro придаточных пазух носа:',
  paragraphs: [
    'На Ro-грамме ППН костной патологии не выявлено. Лобные и верхнечелюстные пазухи воздушные. Носовая перегородка не искривлена.',
  ],
  conclusion: 'ЗАКЛЮЧЕНИЕ:  Патологии не выявлено.',
};

export function isNormalSinuses(findings: SinusesFindings): boolean {
  return (
    toBodySides(findings.maxillarySides).length === 0 &&
    !findings.frontalDarkening &&
    !findings.septalDeviation
  );
}

/** "A", "A и B", "A, B и C" — the way Russian joins a short list. */
function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }

  return `${items.slice(0, -1).join(', ')} и ${items[items.length - 1]}`;
}

function describeMaxillary(
  sides: readonly BodySide[],
  darkening: SinusDarkeningType
): string | null {
  const pattern = `понижение прозрачности в виде ${DARKENING_DESCRIPTION[darkening]}`;

  if (sides.length === 2) {
    return `В обеих верхнечелюстных пазухах определяется ${pattern}`;
  }

  if (sides.length === 1) {
    return `В ${MAXILLARY_SIDE_ADJECTIVE[sides[0]]} верхнечелюстной пазухе определяется ${pattern}`;
  }

  return null;
}

function describeFrontal(darkening: boolean): string {
  return darkening ? 'В лобных пазухах определяется затемнение' : 'Лобные пазухи воздушные';
}

function describeSeptum(deviation: boolean): string {
  return deviation ? 'Носовая перегородка искривлена' : 'Носовая перегородка не искривлена';
}

function buildDescription(findings: SinusesFindings): string {
  const maxillarySides = toBodySides(findings.maxillarySides);

  // Nothing marked: keep the familiar combined sentence rather than splitting
  // it into "лобные" and "верхнечелюстные" halves.
  if (!maxillarySides.length && !findings.frontalDarkening) {
    return `На Ro-грамме ППН костной патологии не выявлено. Лобные и верхнечелюстные пазухи воздушные. ${describeSeptum(findings.septalDeviation)}.`;
  }

  const sentences = [
    'На Ro-грамме ППН костной патологии не выявлено',
    describeFrontal(findings.frontalDarkening),
    describeMaxillary(maxillarySides, findings.maxillaryDarkening) ??
      'Верхнечелюстные пазухи воздушные',
    describeSeptum(findings.septalDeviation),
  ];

  return `${sentences.join('. ')}.`;
}

/**
 * Maxillary conclusion. A horizontal fluid level is an exudate, so it is worded
 * as a picture rather than as a list of signs: "Рентген-картина экссудативного
 * синусита справа". The other patterns stay signs of sinusitis, which lets them
 * share one "Рентген признаки …" sentence with frontitis.
 */
function buildConclusion(findings: SinusesFindings): string {
  const maxillarySides = toBodySides(findings.maxillarySides);
  const sentences: string[] = [];
  const isExudative = findings.maxillaryDarkening === 'horizontal';

  if (isExudative && maxillarySides.length) {
    sentences.push(
      maxillarySides.length === 2
        ? 'Рентген-картина экссудативного синусита с обеих сторон.'
        : `Рентген-картина экссудативного синусита ${EXUDATIVE_SIDE_ADVERB[maxillarySides[0]]}.`
    );
  }

  const signs: string[] = [];

  if (maxillarySides.length && !isExudative) {
    signs.push(
      maxillarySides.length === 2
        ? 'двустороннего синусита'
        : `${SINUSITIS_SIDE_ADJECTIVE[maxillarySides[0]]} синусита`
    );
  }

  if (findings.frontalDarkening) {
    signs.push('фронтита');
  }

  if (signs.length) {
    sentences.push(`Рентген признаки ${joinWithAnd(signs)}.`);
  }

  if (findings.septalDeviation) {
    sentences.push('Искривление носовой перегородки.');
  }

  if (!sentences.length) {
    return SINUSES_NORMAL_PROTOCOL.conclusion ?? '';
  }

  return `ЗАКЛЮЧЕНИЕ:  ${sentences.join(' ')}`;
}

export function buildSinusesProtocol(findings: SinusesFindings): TextProtocol {
  if (isNormalSinuses(findings)) {
    return SINUSES_NORMAL_PROTOCOL;
  }

  return {
    region: SINUSES_NORMAL_PROTOCOL.region,
    paragraphs: [buildDescription(findings)],
    conclusion: buildConclusion(findings),
  };
}
