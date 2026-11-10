import React from 'react';
import i18n from 'i18next';

import AiChatWorkspacePanel from './panels/AiChatWorkspacePanel';
import AiConstructorPanel from './panels/AiConstructorPanel';
import XrayHarnessPanel from './panels/xray/XrayHarnessPanel';

/**
 * Right-panel tabs.
 *
 * The AI workspace is two tabs, not one toggle: the chat and the report
 * constructor are used in alternation, and a tab is the panel's own way of
 * saying "one of these at a time". The right-panel header names them in words
 * instead of drawing icons — see `AiRightPanelHeader`.
 */
function getPanelModule({ servicesManager }: withAppTypes) {
  function BoundAiChatWorkspacePanel() {
    return <AiChatWorkspacePanel servicesManager={servicesManager} />;
  }

  function BoundAiConstructorPanel() {
    return <AiConstructorPanel servicesManager={servicesManager} />;
  }

  function BoundXrayHarnessPanel() {
    return <XrayHarnessPanel servicesManager={servicesManager} />;
  }

  return [
    {
      name: 'aiChat',
      iconName: 'tool-annotate',
      iconLabel: i18n.t('AI:ChatButton'),
      label: i18n.t('AI:ChatButton'),
      component: BoundAiChatWorkspacePanel,
    },
    {
      name: 'aiConstructor',
      iconName: 'tool-capture',
      iconLabel: i18n.t('AI:ConclusionsButton'),
      label: i18n.t('AI:ConclusionsButton'),
      component: BoundAiConstructorPanel,
    },
    {
      name: 'xrayHarness',
      // `tool-capture` is the closest existing icon; the icon set has no export glyph.
      iconName: 'tool-capture',
      iconLabel: i18n.t('AI:HarnessExport'),
      label: i18n.t('AI:HarnessExport'),
      component: BoundXrayHarnessPanel,
    },
  ];
}

export default getPanelModule;
