import {
  buildModeSwitchLocation,
  getCurrentModeRoute,
  getDataSourceFromPath,
  getModeFallbackLabelKey,
} from './modeSwitchPath';

describe('modeSwitchPath', () => {
  test('treats the empty viewer start as classic', () => {
    expect(getCurrentModeRoute('/')).toBe('viewer');
    expect(getDataSourceFromPath('/')).toBe('dicomlocal');
  });

  test('reads the mode and data source from the path', () => {
    expect(getCurrentModeRoute('/mammo/dicomweb')).toBe('mammo');
    expect(getDataSourceFromPath('/mammo/dicomweb')).toBe('dicomweb');
    expect(getDataSourceFromPath('/viewer')).toBe('dicomlocal');
  });

  test('keeps StudyInstanceUIDs and drops hanging-protocol overrides', () => {
    const next = buildModeSwitchLocation(
      '/viewer/dicomlocal',
      '?StudyInstanceUIDs=1.2.3&hangingProtocolId=hpMammo&stageId=2&theme=dark',
      'mammo'
    );

    expect(next.pathname).toBe('/mammo/dicomlocal');
    expect(next.search).toContain('StudyInstanceUIDs=1.2.3');
    expect(next.search).toContain('theme=dark');
    expect(next.search).not.toMatch(/hangingProtocolId/i);
    expect(next.search).not.toMatch(/stageId/i);
  });

  test('falls back to known mode names', () => {
    expect(getModeFallbackLabelKey('viewer')).toBe('Classic');
    expect(getModeFallbackLabelKey('mammo')).toBe('Mammography');
    expect(getModeFallbackLabelKey('cbct')).toBe('CBCT');
    expect(getModeFallbackLabelKey('xray')).toBe('XRay');
  });
});
