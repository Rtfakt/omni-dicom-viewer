/**
 * Window/level presets for plain radiographs.
 *
 * The viewer ships presets for CT and PT only, so `setWindowLevelPreset` returns
 * early for a CR/DX series (`windowLevelPresets[modality]` is undefined) and the
 * toolbar offers nothing. A radiograph has no Hounsfield units, so the useful
 * presets are different in kind:
 *
 * - **From DICOM** — the window the PACS wrote, which is what the radiologist
 *   sees on the workstation;
 * - **Full range** — the whole stored range, for a burned-out or clipped image;
 * - **Soft tissue / bone / lung** — fixed windows tuned for CR/DX bit depths,
 *   for the cases where the stored window is missing or wrong.
 *
 * Values are strings because that is what the toolbar component expects and what
 * the command passes straight into `setViewportWindowLevel`.
 */

export interface WindowLevelPreset {
  id: string;
  description: string;
  window: string;
  level: string;
}

/**
 * A typical CR/DX image is 12-bit stored (0..4095) with the anatomy around
 * 1000-2500. The presets below bracket that range rather than guessing per
 * vendor: a wrong narrow window is visibly wrong and the reader fixes it, while a
 * wrong auto-window is invisible.
 */
const RADIOGRAPH_PRESETS: WindowLevelPreset[] = [
  { id: 'xr-full-range', description: 'Full range', window: '4096', level: '2048' },
  { id: 'xr-standard', description: 'Standard', window: '2000', level: '1500' },
  { id: 'xr-soft-tissue', description: 'Soft tissue', window: '1200', level: '1400' },
  { id: 'xr-bone', description: 'Bone', window: '3000', level: '1800' },
  { id: 'xr-lung', description: 'Lung', window: '2500', level: '900' },
];

/** A mammogram is 14-bit with a narrow useful range and inverted polarity. */
const MAMMOGRAPHY_PRESETS: WindowLevelPreset[] = [
  { id: 'mg-full-range', description: 'Full range', window: '16384', level: '8192' },
  { id: 'mg-standard', description: 'Standard', window: '4096', level: '6000' },
  { id: 'mg-dense', description: 'Dense tissue', window: '2000', level: '7000' },
];

/** Fluoroscopy is 8/10-bit and often very bright or very dark. */
const FLUORO_PRESETS: WindowLevelPreset[] = [
  { id: 'rf-full-range', description: 'Full range', window: '1024', level: '512' },
  { id: 'rf-standard', description: 'Standard', window: '600', level: '400' },
];

export const XRAY_WINDOW_LEVEL_PRESETS: Record<string, WindowLevelPreset[]> = {
  CR: RADIOGRAPH_PRESETS,
  DX: RADIOGRAPH_PRESETS,
  PX: RADIOGRAPH_PRESETS,
  XA: FLUORO_PRESETS,
  RF: FLUORO_PRESETS,
  MG: MAMMOGRAPHY_PRESETS,
};
