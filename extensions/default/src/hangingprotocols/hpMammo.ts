import { RCC, LCC, RLateral, LLateral } from './utils/mammoDisplaySetSelector';
import { leftDisplayArea, rightDisplayArea } from './utils/mammoViewportOptions';
import i18n from 'i18next';

const leftViewport = {
  toolGroupId: 'default',
  allowUnmatchedView: true,
  displayArea: {
    custom: 'mammoDisplayArea',
    viewportSide: 'left',
    defaultValue: leftDisplayArea,
  },
  flipHorizontal: {
    custom: 'mammoFlipHorizontal',
    viewportSide: 'left',
    defaultValue: false,
  },
};

const rightViewport = {
  toolGroupId: 'default',
  allowUnmatchedView: true,
  displayArea: {
    custom: 'mammoDisplayArea',
    viewportSide: 'right',
    defaultValue: rightDisplayArea,
  },
  flipHorizontal: {
    custom: 'mammoFlipHorizontal',
    viewportSide: 'right',
    defaultValue: false,
  },
};

const twoByTwo = {
  type: 'grid',
  layoutType: 'grid',
  properties: {
    rows: 2,
    columns: 2,
  },
};

const oneByTwo = {
  type: 'grid',
  layoutType: 'grid',
  properties: {
    rows: 1,
    columns: 2,
  },
};

function mammoViewport(base, viewportId) {
  return {
    ...base,
    // Stable ids so switching patients updates these viewports in place.
    // A new id on every hang remounts the WebGL viewport; a few patients
    // exhaust the browser context limit and the tab reloads.
    viewportId,
  };
}

const hpMammography = {
  id: '@ohif/hpMammo',
  hasUpdatedPriorsInformation: false,
  name: i18n.t('Hps:Mammography Breast Screening'),
  protocolMatchingRules: [
    {
      id: 'Mammography',
      weight: 150,
      attribute: 'ModalitiesInStudy',
      constraint: {
        contains: 'MG',
      },
      required: true,
    },
    {
      id: 'numberOfImages',
      attribute: 'numberOfDisplaySetsWithImages',
      constraint: {
        greaterThan: 2,
      },
      required: true,
    },
  ],
  toolGroupIds: ['default'],
  displaySetSelectors: {
    RCC,
    LCC,
    RLateral,
    LLateral,
  },
  stages: [
    {
      id: 'cc-ml',
      name: i18n.t('Hps:CC/ML'),
      viewportStructure: twoByTwo,
      viewports: [
        {
          viewportOptions: mammoViewport(leftViewport, 'mammo-r-lateral'),
          displaySets: [{ id: 'RLateral' }],
        },
        {
          viewportOptions: mammoViewport(rightViewport, 'mammo-l-lateral'),
          displaySets: [{ id: 'LLateral' }],
        },
        {
          viewportOptions: mammoViewport(leftViewport, 'mammo-rcc'),
          displaySets: [{ id: 'RCC' }],
        },
        {
          viewportOptions: mammoViewport(rightViewport, 'mammo-lcc'),
          displaySets: [{ id: 'LCC' }],
        },
      ],
    },
    {
      id: 'cc',
      name: i18n.t('Hps:CC'),
      viewportStructure: oneByTwo,
      viewports: [
        {
          viewportOptions: mammoViewport(leftViewport, 'mammo-rcc'),
          displaySets: [{ id: 'RCC' }],
        },
        {
          viewportOptions: mammoViewport(rightViewport, 'mammo-lcc'),
          displaySets: [{ id: 'LCC' }],
        },
      ],
    },
    {
      id: 'ml',
      name: i18n.t('Hps:ML'),
      viewportStructure: oneByTwo,
      viewports: [
        {
          viewportOptions: mammoViewport(leftViewport, 'mammo-r-lateral'),
          displaySets: [{ id: 'RLateral' }],
        },
        {
          viewportOptions: mammoViewport(rightViewport, 'mammo-l-lateral'),
          displaySets: [{ id: 'LLateral' }],
        },
      ],
    },
  ],
  numberOfPriorsReferenced: 0,
};

export default hpMammography;
