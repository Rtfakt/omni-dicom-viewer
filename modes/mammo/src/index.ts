import i18n from 'i18next';
import { id } from './id';
import {
  extensionDependencies,
  initToolGroups,
  longitudinalRoute,
  mode as longitudinalMode,
  modeInstance as longitudinalModeInstance,
  toolbarSectionsWithPrimary,
} from '@ohif/mode-longitudinal';
import { MAMMO_PRIMARY_TOOLBAR } from './toolbar';

export const mammoRoute = {
  ...longitudinalRoute,
  path: 'mammo',
};

export const modeInstance = {
  ...longitudinalModeInstance,
  id,
  routeName: 'mammo',
  displayName: i18n.t('Modes:Mammography'),
  modalityProfile: 'mammo',
  hangingProtocol: '@ohif/hpMammo',
  excludedModalities: [],
  modeModalities: ['MG'],
  toolbarSections: toolbarSectionsWithPrimary(MAMMO_PRIMARY_TOOLBAR),
  routes: [mammoRoute],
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
