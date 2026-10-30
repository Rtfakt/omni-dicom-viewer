const priorStudyMatchingRules = [
  {
    attribute: 'studyInstanceUIDsIndex',
    from: 'options',
    required: true,
    constraint: {
      equals: { value: 1 },
    },
  },
];

const currentStudyMatchingRules = [
  {
    attribute: 'studyInstanceUIDsIndex',
    from: 'options',
    required: true,
    constraint: {
      equals: { value: 0 },
    },
  },
];

function viewKeyRules(viewKey: string) {
  return [
    {
      weight: 20,
      attribute: 'MammoViewKey',
      required: true,
      constraint: {
        equals: viewKey,
      },
    },
  ];
}

/**
 * Screening lateral pair: MLO when present, otherwise a straight ML.
 * `includes` keeps unrelated views out; the extra MLO rule wins on score.
 */
function lateralViewKeyRules(laterality: 'R' | 'L') {
  return [
    {
      weight: 10,
      attribute: 'MammoViewKey',
      required: true,
      constraint: {
        includes: [`${laterality}-MLO`, `${laterality}-ML`],
      },
    },
    {
      weight: 20,
      attribute: 'MammoViewKey',
      constraint: {
        equals: `${laterality}-MLO`,
      },
    },
  ];
}

const RCC = {
  seriesMatchingRules: viewKeyRules('R-CC'),
  studyMatchingRules: currentStudyMatchingRules,
};

const RCCPrior = {
  seriesMatchingRules: viewKeyRules('R-CC'),
  studyMatchingRules: priorStudyMatchingRules,
};

const LCC = {
  seriesMatchingRules: viewKeyRules('L-CC'),
  studyMatchingRules: currentStudyMatchingRules,
};

const LCCPrior = {
  seriesMatchingRules: viewKeyRules('L-CC'),
  studyMatchingRules: priorStudyMatchingRules,
};

const RML = {
  seriesMatchingRules: viewKeyRules('R-ML'),
  studyMatchingRules: currentStudyMatchingRules,
};

const RMLPrior = {
  seriesMatchingRules: viewKeyRules('R-ML'),
  studyMatchingRules: priorStudyMatchingRules,
};

const LML = {
  seriesMatchingRules: viewKeyRules('L-ML'),
  studyMatchingRules: currentStudyMatchingRules,
};

const LMLPrior = {
  seriesMatchingRules: viewKeyRules('L-ML'),
  studyMatchingRules: priorStudyMatchingRules,
};

const RMLO = {
  seriesMatchingRules: viewKeyRules('R-MLO'),
  studyMatchingRules: currentStudyMatchingRules,
};

const RMLOPrior = {
  seriesMatchingRules: viewKeyRules('R-MLO'),
  studyMatchingRules: priorStudyMatchingRules,
};

const LMLO = {
  seriesMatchingRules: viewKeyRules('L-MLO'),
  studyMatchingRules: currentStudyMatchingRules,
};

const LMLOPrior = {
  seriesMatchingRules: viewKeyRules('L-MLO'),
  studyMatchingRules: priorStudyMatchingRules,
};

const RLateral = {
  seriesMatchingRules: lateralViewKeyRules('R'),
  studyMatchingRules: currentStudyMatchingRules,
};

const LLateral = {
  seriesMatchingRules: lateralViewKeyRules('L'),
  studyMatchingRules: currentStudyMatchingRules,
};

export {
  RCC,
  LCC,
  RML,
  LML,
  RMLO,
  LMLO,
  RLateral,
  LLateral,
  RCCPrior,
  LCCPrior,
  RMLPrior,
  LMLPrior,
  RMLOPrior,
  LMLOPrior,
};
