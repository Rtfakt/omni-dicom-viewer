import defaultWindowLevelPresets from '../components/WindowLevelActionMenu/defaultWindowLevelPresets';
import { XRAY_WINDOW_LEVEL_PRESETS } from './xrayWindowLevelPresets';

/**
 * Presets by modality. X-ray modalities are added here rather than in the shared
 * default file so the change stays local to this fork's customizations and is
 * visible in one place.
 */
const windowLevelPresets = {
  ...defaultWindowLevelPresets,
  ...XRAY_WINDOW_LEVEL_PRESETS,
};

export default {
  'cornerstone.windowLevelPresets': windowLevelPresets,
};
