import i18n from 'i18next';
import { id } from './id';
import {
  initToolGroups,
  ohif,
  cornerstone,
  basicLayout,
  basicRoute,
  extensionDependencies as basicDependencies,
  mode as basicMode,
  modeInstance as basicModeInstance,
} from '@ohif/mode-basic';
import { CLASSIC_PRIMARY_TOOLBAR, toolbarSectionsWithPrimary } from './toolbarSections';

export const tracked = {
  measurements: '@ohif/extension-measurement-tracking.panelModule.trackedMeasurements',
  thumbnailList: '@ohif/extension-measurement-tracking.panelModule.seriesList',
  viewport: '@ohif/extension-measurement-tracking.viewportModule.cornerstone-tracked',
};

export const ai = {
  // Two tabs, not one: the chat and the report constructor are separate panel
  // headers now, and the panel strip names them instead of drawing icons.
  chat: '@ohif/extension-ai.panelModule.aiChat',
  constructor: '@ohif/extension-ai.panelModule.aiConstructor',
  // The model export is an AI tool, not part of the report constructor. It is
  // its own tab so the constructor stays usable with no AI configured.
  harness: '@ohif/extension-ai.panelModule.xrayHarness',
};

export const extensionDependencies = {
  // Can derive the versions at least process.env.from npm_package_version
  ...basicDependencies,
  '@ohif/extension-measurement-tracking': '^3.0.0',
  '@ohif/extension-ai': '^3.0.0',
};

export const longitudinalInstance = {
  ...basicLayout,
  id: ohif.layout,
  props: {
    ...basicLayout.props,
    // Literal panel lists; the mode route seeds them into the standard
    // `leftPanels` / `rightPanels` customizations so `mode` phase
    // blocks and global customizations can modify them.
    leftPanels: [tracked.thumbnailList],
    rightPanels: [
      ai.chat,
      ai.constructor,
      ai.harness,
      cornerstone.segmentation,
      tracked.measurements,
    ],
    rightPanelClosed: false,
    viewports: [
      {
        namespace: tracked.viewport,
        // Re-use the display sets from basic
        displaySetsToDisplay: basicLayout.props.viewports[0].displaySetsToDisplay,
      },
      ...basicLayout.props.viewports,
    ],
  },
};

export const longitudinalRoute = {
  ...basicRoute,
  path: 'longitudinal',
  /*init: ({ servicesManager, extensionManager }) => {
          //defaultViewerRouteInit
        },*/
  layoutInstance: longitudinalInstance,
};

export function onModeEnter(ctx: withAppTypes) {
  const { customizationService } = ctx.servicesManager.services;
  customizationService.setCustomizations({
    'ai.modalityProfile': this.modalityProfile ?? 'classic',
  });
  basicModeInstance.onModeEnter.call(this, ctx);
}

export const modeInstance = {
  ...basicModeInstance,
  // TODO: We're using this as a route segment
  // We should not be.
  id,
  routeName: 'viewer',
  displayName: i18n.t('Modes:Classic'),
  modalityProfile: 'classic',
  excludedModalities: ['MG'],
  toolbarSections: toolbarSectionsWithPrimary(CLASSIC_PRIMARY_TOOLBAR),
  routes: [longitudinalRoute],
  extensions: extensionDependencies,
  onModeEnter,
};

export const mode = {
  ...basicMode,
  id,
  modeInstance,
  extensionDependencies,
};

export default mode;
export { initToolGroups, CLASSIC_PRIMARY_TOOLBAR, toolbarSectionsWithPrimary };
