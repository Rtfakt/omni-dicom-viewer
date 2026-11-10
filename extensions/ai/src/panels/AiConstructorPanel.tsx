import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@ohif/ui-next';

import { useModalityProfile } from '../logic';
import { useDescriptionSheetStore } from '../stores';
import { getModalityProfile } from './modalityProfilePanels';
import DescriptionSheet from '../components/DescriptionSheet';

/**
 * The report constructor, as its own side-panel tab.
 *
 * The body is the study constructor for the modality profile — the body region
 * picker for classic and plain-film (X-ray) studies, a placeholder elsewhere.
 * It never touches the AI harness: the export panel is a separate tab, and the
 * constructor has to work for a reader who does not use AI at all.
 *
 * The description sheet is rendered here because it belongs to the
 * constructor: it shows the text this tab produced.
 */
export default function AiConstructorPanel({ servicesManager }: withAppTypes) {
  const { t } = useTranslation('AI');
  const profileId = useModalityProfile(servicesManager);
  const profile = getModalityProfile(profileId);
  const setActive = useDescriptionSheetStore(state => state.setActive);
  const setText = useDescriptionSheetStore(state => state.setText);

  const Panel = profile.constructor.Panel;

  // The sheet is a viewport overlay, not a panel child: it stays on while this
  // tab is open and folds away when the reader switches to the chat.
  useEffect(() => {
    setActive(true);

    return () => {
      setActive(false);
    };
  }, [setActive]);

  useEffect(() => {
    if (useDescriptionSheetStore.getState().protocol) {
      return;
    }

    setText(t('DescriptionText'));
  }, [setText, t]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <Panel />
      </ScrollArea>
      <DescriptionSheet />
    </div>
  );
}
