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
      inferModalityRouteFromStudies([
        study({ modality: 'CT', seriesDescription: 'Cone beam volume' }),
      ])
    ).toBe('cbct');
    expect(
      inferModalityRouteFromStudies([study({ modality: 'CT', studyDescription: 'КЛКТ' })])
    ).toBe('cbct');
    expect(
      inferModalityRouteFromStudies([
        study({ modality: 'CT', seriesDescription: 'конусно-лучевая' }),
      ])
    ).toBe('cbct');
  });

  test('keeps ordinary CT in classic', () => {
    expect(
      inferModalityRouteFromStudies([study({ modality: 'CT', studyDescription: 'Chest CT' })])
    ).toBe('viewer');
  });

  test('defaults to classic when nothing matches', () => {
    expect(inferModalityRouteFromStudies([study({ modality: 'MR' })])).toBe('viewer');
    expect(inferModalityRouteFromStudies([])).toBe('viewer');
  });

  test('opens the x-ray mode for plain radiography', () => {
    // A radiograph in the CT layout has no working slice scroll, so the route is
    // what makes the viewer usable at all for these modalities.
    expect(inferModalityRouteFromStudies([study({ modality: 'CR' })])).toBe('xray');
    expect(inferModalityRouteFromStudies([study({ modality: 'DX' })])).toBe('xray');
    expect(inferModalityRouteFromStudies([study({ modality: 'RF' })])).toBe('xray');
    expect(inferModalityRouteFromStudies([study({ modality: 'XA' })])).toBe('xray');
  });

  test('keeps mammography ahead of the x-ray mode', () => {
    expect(
      inferModalityRouteFromStudies([
        { StudyDescription: 'Mixed', series: [{ Modality: 'MG' }, { Modality: 'CR' }] },
      ])
    ).toBe('mammo');
  });

  test('does not route a CT with a scout image to x-ray', () => {
    // The CT branch is checked first, so a scout CR inside a CT study cannot
    // redirect the whole study to the radiography layout.
    expect(
      inferModalityRouteFromStudies([
        { StudyDescription: 'Chest CT', series: [{ Modality: 'CT' }, { Modality: 'CR' }] },
      ])
    ).toBe('viewer');
  });
});
