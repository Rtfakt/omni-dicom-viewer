import React from 'react';
import i18n from 'i18next';

import AiWorkspacePanel from './panels/AiWorkspacePanel';

function getPanelModule({ servicesManager }: withAppTypes) {
  function BoundAiWorkspacePanel() {
    return <AiWorkspacePanel servicesManager={servicesManager} />;
  }

  return [
    {
      name: 'aiWorkspace',
      iconName: 'tool-annotate',
      iconLabel: i18n.t('AI:Workspace'),
      label: i18n.t('AI:Workspace'),
      component: BoundAiWorkspacePanel,
    },
  ];
}

export default getPanelModule;
