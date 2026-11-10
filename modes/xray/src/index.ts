import i18n from 'i18next';
import {
  extensionDependencies,
  initToolGroups,
  longitudinalRoute,
  mode as longitudinalMode,
  modeInstance as longitudinalModeInstance,
  toolbarSectionsWithPrimary,
} from '@ohif/mode-longitudinal';
import { XRAY_PRIMARY_TOOLBAR } from './toolbar';
import { id } from './id';

/**
 * X-ray mode: a study is a small set of projections, not a stack.
 *
 * Everything else is inherited from `longitudinal` on purpose — the hanging
 * protocol engine, the services and the layout machinery are the same, and only
 * the route, the modality list, the profile and the toolbar differ. Copying the
 * mode would mean maintaining two copies of a 400-line file.
 */
export const xrayRoute = {
  ...longitudinalRoute,
  path: 'xray',
};

export const modeInstance = {
  ...longitudinalModeInstance,
  id,
  routeName: 'xray',
  displayName: i18n.t('Modes:XRay'),
  modalityProfile: 'xray',
  hangingProtocol: 'xrayTwoViews',
  excludedModalities: [],
  modeModalities: ['CR', 'DX', 'XA', 'RF', 'PX'],
  toolbarSections: toolbarSectionsWithPrimary(XRAY_PRIMARY_TOOLBAR),
  routes: [xrayRoute],
  extensions: extensionDependencies,
};

const mode = {
  ...longitudinalMode,
  id,
  modeInstance,
  extensionDependencies,
};

export default mode;
export { initToolGroups };
