import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea, ToggleGroup, ToggleGroupItem } from '@ohif/ui-next';

import DescriptionSheet from '../components/DescriptionSheet';
import {
  useModalityProfile,
  useWorkspaceView,
  WORKSPACE_VIEW_IDS,
  WORKSPACE_VIEWS,
} from '../logic';
import { useDescriptionSheetStore } from '../stores';
import { getModalityProfile } from './modalityProfilePanels';

export default function AiWorkspacePanel({ servicesManager }: withAppTypes) {
  const { t } = useTranslation('AI');
  const { view, setView } = useWorkspaceView();
  const profileId = useModalityProfile(servicesManager);
  const profile = getModalityProfile(profileId);
  const setActive = useDescriptionSheetStore(state => state.setActive);
  const setText = useDescriptionSheetStore(state => state.setText);
  const isConclusions = view === WORKSPACE_VIEW_IDS.CONCLUSIONS;
  const Panel = isConclusions ? profile.constructor.Panel : profile.ai.Panel;

  useEffect(() => {
    setActive(isConclusions);

    return () => {
      setActive(false);
    };
  }, [isConclusions, setActive]);

  useEffect(() => {
    if (!isConclusions || useDescriptionSheetStore.getState().protocol) {
      return;
    }

    setText(t('DescriptionText'));
  }, [isConclusions, setText, t]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-input border-b p-2">
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={setView}
          variant="outline"
          size="lg"
          className="w-full"
        >
          {WORKSPACE_VIEWS.map(workspaceView => (
            <ToggleGroupItem
              key={workspaceView.id}
              value={workspaceView.id}
              className="flex-1 px-3 text-sm"
            >
              {t(workspaceView.labelKey)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <ScrollArea className="flex-1">
        <Panel />
      </ScrollArea>
      {isConclusions && <DescriptionSheet />}
    </div>
  );
}
