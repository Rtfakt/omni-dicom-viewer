import { id } from './id';
import getPanelModule from './getPanelModule';
import getCustomizationModule from './getCustomizationModule';
import { AiChatService } from './services/AiChatService';
import { AiHarnessService } from './services/AiHarnessService';

export default {
  id,
  getPanelModule,
  getCustomizationModule,
  /**
   * Registered eagerly so the panel, the commands module and the E2E test all use
   * one instance: a bundle built twice must have one `bundleId`, not two.
   */
  preRegistration: ({ servicesManager }: withAppTypes) => {
    servicesManager.registerService(AiHarnessService.REGISTRATION as never);
    // The chat reads the harness, so it is registered after it. Both are
    // registered here rather than in `onModeEnter`: a mode can be re-entered,
    // and a second chat service would lose the request it was streaming.
    servicesManager.registerService(AiChatService.REGISTRATION as never);
  },
};
