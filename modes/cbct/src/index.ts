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
import { CBCT_PRIMARY_TOOLBAR } from './toolbar';

export const cbctRoute = {
  ...longitudinalRoute,
  path: 'cbct',
};

export const modeInstance = {
  ...longitudinalModeInstance,
  id,
  routeName: 'cbct',
  displayName: i18n.t('Modes:CBCT'),
  modalityProfile: 'cbct',
  hangingProtocol: 'default',
  excludedModalities: [],
  modeModalities: ['CT'],
  toolbarSections: toolbarSectionsWithPrimary(CBCT_PRIMARY_TOOLBAR),
  routes: [cbctRoute],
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
