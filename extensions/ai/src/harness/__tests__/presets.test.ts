import { XRAY_WINDOW_LEVEL_PRESETS } from '../../../../cornerstone/src/customizations/xrayWindowLevelPresets';

/**
 * The presets are data, but the shape is a contract with
 * `setWindowLevelPreset`, which passes `window`/`level` straight into
 * `setViewportWindowLevel` as strings.
 */
describe('XRAY_WINDOW_LEVEL_PRESETS', () => {
  const modalities = Object.keys(XRAY_WINDOW_LEVEL_PRESETS);

  it('covers every plain radiography modality', () => {
    expect(modalities.sort()).toEqual(['CR', 'DX', 'MG', 'PX', 'RF', 'XA']);
  });

  it('gives every modality at least two presets, including a full range one', () => {
    modalities.forEach(modality => {
      const presets = XRAY_WINDOW_LEVEL_PRESETS[modality];

      expect(presets.length).toBeGreaterThanOrEqual(2);
      expect(presets.some(preset => /full range/i.test(preset.description))).toBe(true);
    });
  });

  it('has unique ids, positive window and numeric level', () => {
    modalities.forEach(modality => {
      const ids = XRAY_WINDOW_LEVEL_PRESETS[modality].map(preset => preset.id);

      expect(new Set(ids).size).toBe(ids.length);

      XRAY_WINDOW_LEVEL_PRESETS[modality].forEach(preset => {
        expect(Number(preset.window)).toBeGreaterThan(0);
        expect(Number.isFinite(Number(preset.level))).toBe(true);
        expect(typeof preset.window).toBe('string');
        expect(typeof preset.level).toBe('string');
      });
    });
  });
});
