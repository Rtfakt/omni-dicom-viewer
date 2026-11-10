import i18n from 'i18next';

/**
 * Two-view radiograph protocol: an AP/PA pair next to each other.
 *
 * A CR/DX study is usually "chest AP + chest lateral" or "knee AP + knee lateral",
 * and the reader compares them side by side. The volumetric protocols
 * (`fourUp`, `mpr`, `primary3D`) all assume a stack and either collapse a
 * two-image study into one viewport or produce an empty second one.
 *
 * Matching is by modality rather than by description: `ViewPosition` is missing
 * in a large share of real studies, and a protocol that fails to match leaves the
 * reader in the wrong layout with no explanation.
 */
export const xrayTwoViews = {
  id: 'xrayTwoViews',
  locked: true,
  name: i18n.t('Hps:XRayTwoViews'),
  icon: 'layout-advanced-2x1',
  isPreset: true,
  createdDate: '2026-11-05T00:00:00.000Z',
  modifiedDate: '2026-11-05T00:00:00.000Z',
  availableTo: {},
  editableBy: {},
  protocolMatchingRules: [
    {
      id: 'xrayModality',
      weight: 100,
      attribute: 'ModalitiesInStudy',
      constraint: {
        containsIn: {
          value: ['CR', 'DX', 'XA', 'RF', 'PX'],
        },
      },
      required: true,
    },
    {
      id: 'notACtStudy',
      weight: 1,
      attribute: 'ModalitiesInStudy',
      constraint: {
        containsIn: {
          value: ['CT', 'MR', 'PT'],
        },
      },
      required: false,
      // A thoracic CT also contains a scout; it must not be read as a radiograph.
      forbidden: true,
    },
  ],
  imageLoadStrategy: 'interleaveCenter',
  // `default` is the first stage; a second stage exists for studies with more
  // than two projections (RF runs, trauma series).
  numberOfPriorsReferenced: -1,
  displaySetSelectors: {
    firstProjection: {
      seriesMatchingRules: [
        {
          weight: 1,
          attribute: 'Modality',
          constraint: { equals: { value: 'CR' } },
          required: false,
        },
      ],
      // One display set per projection, ordered by series number so the frontal
      // view is on the left, which is how a radiograph is read.
      sortBy: [{ attribute: 'SeriesNumber', direction: 'ascending' }],
    },
  },
  stages: [
    {
      id: 'xrayTwoViewsStage',
      name: 'two views',
      stageActivation: {
        enabled: true,
        // Two images side by side, and the layout collapses to one when the
        // study has a single projection.
        viewportStructure: {
          layoutType: 'grid',
          properties: {
            rows: 1,
            columns: 2,
          },
        },
      },
      viewportStructure: {
        layoutType: 'grid',
        properties: {
          rows: 1,
          columns: 2,
        },
      },
      viewports: [
        {
          viewportOptions: {
            toolGroupId: 'default',
            viewportType: 'stack',
            // The first display set of the first series.
            initialImageOptions: { preset: 'first' },
          },
          displaySets: [{ id: 'firstProjection', matchedIndex: 0 }],
        },
        {
          viewportOptions: {
            toolGroupId: 'default',
            viewportType: 'stack',
            initialImageOptions: { preset: 'first' },
          },
          // The second projection; when only one series exists the engine leaves
          // this viewport empty and the grid shows a single image.
          displaySets: [{ id: 'firstProjection', matchedIndex: 1 }],
        },
      ],
    },
  ],
};
