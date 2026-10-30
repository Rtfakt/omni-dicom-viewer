import { getMammoViewKey, getMammoLaterality, getMammoViewPosition } from './mammoViewKey';
import { RLateral, LLateral } from './mammoDisplaySetSelector';
import hpMammo from '../hpMammo';
import {
  getChestWallImageSide,
  getMammoPresentation,
  leftDisplayArea,
  rightDisplayArea,
} from './mammoViewportOptions';

function displaySet(instance, extra = {}) {
  return {
    SeriesDescription: instance.SeriesDescription,
    images: [instance],
    ...extra,
  };
}

describe('getMammoViewKey', () => {
  test('does not treat MLO ViewPosition as ML', () => {
    expect(
      getMammoViewKey(
        displaySet({
          ImageLaterality: 'R',
          ViewPosition: 'MLO',
        })
      )
    ).toBe('R-MLO');
    expect(
      getMammoViewPosition(
        displaySet({
          ImageLaterality: 'R',
          ViewPosition: 'MLO',
        })
      )
    ).toBe('MLO');
  });

  test('reads exact ML ViewPosition', () => {
    expect(
      getMammoViewKey(
        displaySet({
          ImageLaterality: 'L',
          ViewPosition: 'ML',
        })
      )
    ).toBe('L-ML');
  });

  test('parses compact and spaced series descriptions', () => {
    expect(getMammoViewKey(displaySet({ SeriesDescription: 'RML' }))).toBe('R-ML');
    expect(getMammoViewKey(displaySet({ SeriesDescription: 'L CC' }))).toBe('L-CC');
    expect(getMammoViewKey(displaySet({ SeriesDescription: 'RCC' }))).toBe('R-CC');
    expect(getMammoViewKey(displaySet({ SeriesDescription: 'RMLO' }))).toBe('R-MLO');
    expect(getMammoViewKey(displaySet({ SeriesDescription: 'L-ML' }))).toBe('L-ML');
  });

  test('does not parse MLO series description as ML', () => {
    expect(getMammoViewPosition(displaySet({ SeriesDescription: 'Right MLO' }))).toBe('MLO');
    expect(getMammoViewKey(displaySet({ SeriesDescription: 'RMLO' }))).not.toBe('R-ML');
  });

  test('uses ImageLaterality and ViewCodeSequence', () => {
    expect(
      getMammoViewKey(
        displaySet({
          ImageLaterality: 'R',
          ViewCodeSequence: [
            {
              CodingSchemeDesignator: 'SCT',
              CodeValue: '399162004',
            },
          ],
        })
      )
    ).toBe('R-CC');
    expect(
      getMammoViewKey(
        displaySet({
          ImageLaterality: 'L',
          ViewCodeSequence: [
            {
              CodingSchemeDesignator: 'SCT',
              CodeValue: '399260004',
            },
          ],
        })
      )
    ).toBe('L-ML');
  });

  test('prefers ImageLaterality over series description', () => {
    expect(
      getMammoLaterality(
        displaySet({
          ImageLaterality: 'L',
          SeriesDescription: 'RCC',
        })
      )
    ).toBe('L');
  });
});

describe('mammography hanging layout', () => {
  test('opens as MLO over CC, and CC/ML buttons are side-by-side pairs', () => {
    const [initial, cc, ml] = hpMammo.stages;
    const ids = stage => stage.viewports.map(viewport => viewport.displaySets[0].id);

    expect(initial.id).toBe('cc-ml');
    expect(initial.viewportStructure.properties).toEqual({ rows: 2, columns: 2 });
    expect(ids(initial)).toEqual(['RLateral', 'LLateral', 'RCC', 'LCC']);

    expect(cc.id).toBe('cc');
    expect(cc.viewportStructure.properties).toEqual({ rows: 1, columns: 2 });
    expect(ids(cc)).toEqual(['RCC', 'LCC']);

    expect(ml.id).toBe('ml');
    expect(ml.viewportStructure.properties).toEqual({ rows: 1, columns: 2 });
    expect(ids(ml)).toEqual(['RLateral', 'LLateral']);

    const viewportId = viewport => viewport.viewportOptions.viewportId;
    expect(initial.viewports.map(viewportId)).toEqual([
      'mammo-r-lateral',
      'mammo-l-lateral',
      'mammo-rcc',
      'mammo-lcc',
    ]);
    expect(cc.viewports.map(viewportId)).toEqual(['mammo-rcc', 'mammo-lcc']);
    expect(ml.viewports.map(viewportId)).toEqual(['mammo-r-lateral', 'mammo-l-lateral']);
  });

  test('lateral slots prefer MLO and still accept a straight ML', () => {
    expect(RLateral.seriesMatchingRules[0].constraint.includes).toEqual(['R-MLO', 'R-ML']);
    expect(RLateral.seriesMatchingRules[0].required).toBe(true);
    expect(RLateral.seriesMatchingRules[1].constraint.equals).toBe('R-MLO');
    expect(RLateral.seriesMatchingRules[1].weight).toBeGreaterThan(
      RLateral.seriesMatchingRules[0].weight
    );
    expect(LLateral.seriesMatchingRules[0].constraint.includes).toEqual(['L-MLO', 'L-ML']);
  });
});

describe('mammography chest-wall alignment', () => {
  test('fills the viewport and defaults chest wall toward the midline', () => {
    expect(leftDisplayArea.imageArea).toEqual([1, 1]);
    expect(rightDisplayArea.imageArea).toEqual([1, 1]);

    const rcc = displaySet({ ImageLaterality: 'R', ViewPosition: 'CC' });
    const lcc = displaySet({ ImageLaterality: 'L', ViewPosition: 'CC' });

    expect(getMammoPresentation(rcc, 'left')).toEqual({
      flipHorizontal: false,
      displayArea: leftDisplayArea,
    });
    expect(getMammoPresentation(lcc, 'right')).toEqual({
      flipHorizontal: false,
      displayArea: rightDisplayArea,
    });
  });

  test('flips and uses the opposite anchor when the chest wall is on the outer edge', () => {
    const rccChestWallLeft = displaySet({
      ImageLaterality: 'R',
      ViewPosition: 'CC',
      PatientOrientation: ['A', 'R'],
    });
    const lccChestWallRight = displaySet({
      ImageLaterality: 'L',
      ViewPosition: 'CC',
      PatientOrientation: ['P', 'L'],
    });

    expect(getChestWallImageSide(rccChestWallLeft)).toBe('left');
    expect(getMammoPresentation(rccChestWallLeft, 'left')).toEqual({
      flipHorizontal: true,
      displayArea: rightDisplayArea,
    });

    expect(getChestWallImageSide(lccChestWallRight)).toBe('right');
    expect(getMammoPresentation(lccChestWallRight, 'right')).toEqual({
      flipHorizontal: true,
      displayArea: leftDisplayArea,
    });
  });

  test('keeps RCC against the midline and mirrors LCC when both are stored posterior-right', () => {
    const rcc = displaySet({
      ImageLaterality: 'R',
      ViewPosition: 'CC',
      PatientOrientation: 'P\\L',
    });
    const lcc = displaySet({
      ImageLaterality: 'L',
      ViewPosition: 'CC',
      PatientOrientation: 'P\\R',
    });

    expect(getMammoPresentation(rcc, 'left')).toEqual({
      flipHorizontal: false,
      displayArea: leftDisplayArea,
    });
    expect(getMammoPresentation(lcc, 'right')).toEqual({
      flipHorizontal: true,
      displayArea: leftDisplayArea,
    });
  });

  test('anchors ML chest wall to the midline from PatientOrientation', () => {
    const rml = displaySet({
      ImageLaterality: 'R',
      ViewPosition: 'ML',
      PatientOrientation: ['P', 'F'],
    });
    const lml = displaySet({
      ImageLaterality: 'L',
      ViewPosition: 'ML',
      PatientOrientation: ['A', 'F'],
    });

    expect(getChestWallImageSide(rml)).toBe('right');
    expect(getMammoPresentation(rml, 'left').flipHorizontal).toBe(false);
    expect(getMammoPresentation(rml, 'left').displayArea).toBe(leftDisplayArea);

    expect(getChestWallImageSide(lml)).toBe('left');
    expect(getMammoPresentation(lml, 'right').flipHorizontal).toBe(false);
    expect(getMammoPresentation(lml, 'right').displayArea).toBe(rightDisplayArea);
  });
});
