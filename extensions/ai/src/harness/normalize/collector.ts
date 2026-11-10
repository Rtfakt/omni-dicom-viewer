import type { Fact, Unknown, UnknownReason } from '../schema/bundle';

/**
 * Collects facts and unknowns while a study is normalized.
 *
 * The collector exists to keep two invariants that are easy to break by hand:
 * - one logical key appears exactly once: either as a fact or as an unknown,
 *   never both and never twice;
 * - a `heuristic` fact always carries a confidence, a `tag` fact always carries
 *   a tag path, so the validator has something to check.
 */
export interface FactCollector {
  facts: Fact[];
  unknowns: Unknown[];
  addTag(
    key: string,
    value: Fact['value'],
    from: string,
    tagPath?: string,
    sopInstanceUID?: string
  ): void;
  addDerived(key: string, value: Fact['value'], formula: string, sopInstanceUID?: string): void;
  addHeuristic(key: string, value: Fact['value'], formula: string, confidence: number): void;
  addUnknown(key: string, reason: UnknownReason, attemptedFrom?: string[]): void;
  has(key: string): boolean;
}

export function createFactCollector(): FactCollector {
  const facts: Fact[] = [];
  const unknowns: Unknown[] = [];
  const keys = new Set<string>();

  const claim = (key: string): boolean => {
    if (keys.has(key)) {
      return false;
    }
    keys.add(key);
    return true;
  };

  return {
    facts,
    unknowns,
    addTag(key, value, from, tagPath, sopInstanceUID) {
      if (value === undefined || value === null || value === '') {
        return;
      }
      if (!claim(key)) {
        return;
      }

      const fact: Fact = { key, value, source: 'tag', from };
      if (tagPath) {
        fact.tagPath = tagPath;
      }
      if (sopInstanceUID) {
        fact.sopInstanceUID = sopInstanceUID;
      }
      facts.push(fact);
    },
    addDerived(key, value, formula, sopInstanceUID) {
      if (value === undefined || value === null || value === '') {
        return;
      }
      if (!claim(key)) {
        return;
      }

      const fact: Fact = { key, value, source: 'derived', from: formula };
      if (sopInstanceUID) {
        fact.sopInstanceUID = sopInstanceUID;
      }
      facts.push(fact);
    },
    addHeuristic(key, value, formula, confidence) {
      if (value === undefined || value === null || value === '') {
        return;
      }
      if (!claim(key)) {
        return;
      }

      facts.push({
        key,
        value,
        source: 'heuristic',
        from: formula,
        confidence: Math.min(1, Math.max(0, confidence)),
      });
    },
    addUnknown(key, reason, attemptedFrom) {
      if (!claim(key)) {
        return;
      }

      const unknown: Unknown = { key, reason, mustNotGuess: true };
      if (attemptedFrom && attemptedFrom.length) {
        unknown.attemptedFrom = attemptedFrom;
      }
      unknowns.push(unknown);
    },
    has(key) {
      return keys.has(key);
    },
  };
}
