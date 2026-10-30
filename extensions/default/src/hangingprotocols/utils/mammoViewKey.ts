const VIEW_CODE_VALUES = {
  CC: '399162004',
  ML: '399260004',
  MLO: '399368009',
  LM: '399352003',
} as const;

const KNOWN_VIEWS = new Set(['CC', 'ML', 'MLO', 'LM']);

function getInstance(displaySet) {
  return displaySet?.images?.[0] ?? displaySet?.instance ?? displaySet;
}

function firstSequenceItem(sequence) {
  if (!sequence) {
    return undefined;
  }
  return Array.isArray(sequence) ? sequence[0] : sequence;
}

function normalizeToken(value) {
  return String(value ?? '')
    .toUpperCase()
    .trim();
}

function normalizeLaterality(value) {
  const token = normalizeToken(value);
  if (token === 'R' || token === 'RIGHT') {
    return 'R';
  }
  if (token === 'L' || token === 'LEFT') {
    return 'L';
  }
  return undefined;
}

function normalizeView(value) {
  const token = normalizeToken(value);
  return KNOWN_VIEWS.has(token) ? token : undefined;
}

function compactDescription(description) {
  return normalizeToken(description).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function parseDescription(description) {
  const spaced = compactDescription(description);
  const compact = spaced.replace(/\s+/g, '');
  let view;

  if (compact.includes('MLO') || /\bMLO\b/.test(spaced)) {
    view = 'MLO';
  } else if (/\bCC\b/.test(spaced) || /[RL]CC\b/.test(compact)) {
    view = 'CC';
  } else if (/\bLM\b/.test(spaced) || /[RL]LM\b/.test(compact)) {
    view = 'LM';
  } else if (/\bML\b/.test(spaced) || /[RL]ML\b/.test(compact)) {
    view = 'ML';
  }

  const lateralityMatch =
    spaced.match(/\b([RL])(?:\s+)(?:CC|MLO|ML|LM)\b/) ||
    compact.match(/^([RL])(?:CC|MLO|ML|LM)\b/) ||
    spaced.match(/\b([RL])(CC|MLO|ML|LM)\b/);

  return {
    laterality: lateralityMatch ? lateralityMatch[1] : undefined,
    view,
  };
}

function getViewCodeValue(displaySet) {
  const instance = getInstance(displaySet);
  const viewCode = firstSequenceItem(instance?.ViewCodeSequence);
  const codeValue = viewCode?.CodeValue;
  return codeValue ? String(codeValue) : undefined;
}

function viewFromCode(codeValue) {
  if (!codeValue) {
    return undefined;
  }
  const value = String(codeValue);
  return (Object.keys(VIEW_CODE_VALUES) as Array<keyof typeof VIEW_CODE_VALUES>).find(
    view => VIEW_CODE_VALUES[view] === value || value.endsWith(VIEW_CODE_VALUES[view])
  );
}

export function getMammoLaterality(displaySet) {
  const instance = getInstance(displaySet);
  const fromTags =
    normalizeLaterality(instance?.ImageLaterality) ||
    normalizeLaterality(instance?.Laterality) ||
    normalizeLaterality(displaySet?.ImageLaterality) ||
    normalizeLaterality(displaySet?.Laterality);

  if (fromTags) {
    return fromTags;
  }

  const frameAnatomy = firstSequenceItem(
    firstSequenceItem(instance?.SharedFunctionalGroupsSequence)?.FrameAnatomySequence
  );
  const fromFrame = normalizeLaterality(frameAnatomy?.FrameLaterality);
  if (fromFrame) {
    return fromFrame;
  }

  return parseDescription(displaySet?.SeriesDescription ?? instance?.SeriesDescription).laterality;
}

export function getMammoViewPosition(displaySet) {
  const instance = getInstance(displaySet);
  const fromTag = normalizeView(instance?.ViewPosition ?? displaySet?.ViewPosition);
  if (fromTag) {
    return fromTag;
  }

  const fromCode = viewFromCode(getViewCodeValue(displaySet));
  if (fromCode) {
    return fromCode;
  }

  return parseDescription(displaySet?.SeriesDescription ?? instance?.SeriesDescription).view;
}

export function getMammoViewKey(displaySet) {
  const laterality = getMammoLaterality(displaySet);
  const view = getMammoViewPosition(displaySet);
  if (!laterality || !view) {
    return undefined;
  }
  return `${laterality}-${view}`;
}

export default getMammoViewKey;
