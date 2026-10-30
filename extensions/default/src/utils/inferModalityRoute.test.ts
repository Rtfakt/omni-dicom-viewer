import { inferModalityRouteFromStudies } from './inferModalityRoute';

function study(options: {
  modality: string;
  studyDescription?: string;
  seriesDescription?: string;
}) {
  return {
    StudyDescription: options.studyDescription,
    series: [
      {
        Modality: options.modality,
        SeriesDescription: options.seriesDescription,
        instances: [
          {
            Modality: options.modality,
            SeriesDescription: options.seriesDescription,
            StudyDescription: options.studyDescription,
          },
        ],
      },
    ],
  };
}

describe('inferModalityRouteFromStudies', () => {
  test('opens mammography when a study has MG', () => {
    expect(inferModalityRouteFromStudies([study({ modality: 'MG' })])).toBe('mammo');
  });

  test('prefers mammography over a CBCT hint', () => {
    expect(
      inferModalityRouteFromStudies([
        study({ modality: 'MG' }),
        study({ modality: 'CT', studyDescription: 'CBCT mandible' }),
      ])
    ).toBe('mammo');
  });

  test('opens CBCT when CT descriptions mention cone beam', () => {
    expect(
      inferModalityRouteFromStudies([study({ modality: 'CT', seriesDescription: 'Cone beam volume' })])
    ).toBe('cbct');
    expect(inferModalityRouteFromStudies([study({ modality: 'CT', studyDescription: 'КЛКТ' })])).toBe(
      'cbct'
    );
    expect(
      inferModalityRouteFromStudies([study({ modality: 'CT', seriesDescription: 'конусно-лучевая' })])
    ).toBe('cbct');
  });

  test('keeps ordinary CT in classic', () => {
    expect(
      inferModalityRouteFromStudies([study({ modality: 'CT', studyDescription: 'Chest CT' })])
    ).toBe('viewer');
  });

  test('defaults to classic when nothing matches', () => {
    expect(inferModalityRouteFromStudies([study({ modality: 'CR' })])).toBe('viewer');
    expect(inferModalityRouteFromStudies([])).toBe('viewer');
  });
});
