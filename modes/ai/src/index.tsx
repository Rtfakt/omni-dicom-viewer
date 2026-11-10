import i18n from 'i18next';
import { id } from './id';
import {
  basicLayout,
  basicRoute,
  extensionDependencies as basicDependencies,
  initToolGroups,
  mode as basicMode,
  modeInstance as basicModeInstance,
} from '@ohif/mode-basic';

export const ai = {
  // The AI mode opens on the chat; the constructor is its own tab next to it.
  chat: '@ohif/extension-ai.panelModule.aiChat',
  constructor: '@ohif/extension-ai.panelModule.aiConstructor',
};

export const extensionDependencies = {
  ...basicDependencies,
  '@ohif/extension-ai': '^3.0.0',
};

export const aiLayout = {
  ...basicLayout,
  props: {
    ...basicLayout.props,
    leftPanelClosed: true,
    rightPanels: [ai.chat, ai.constructor],
    rightPanelClosed: false,
  },
};

export const aiRoute = {
  ...basicRoute,
  path: 'ai',
  layoutInstance: aiLayout,
};

export const modeInstance = {
  ...basicModeInstance,
  id,
  routeName: 'ai',
  displayName: i18n.t('Modes:AI'),
  hide: false,
  routes: [aiRoute],
  extensions: extensionDependencies,
};

const mode = {
  ...basicMode,
  id,
  modeInstance,
  extensionDependencies,
};

export default mode;
export { initToolGroups };
