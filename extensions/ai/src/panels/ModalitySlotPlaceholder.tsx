import React from 'react';
import { useTranslation } from 'react-i18next';

import type { ModalityProfileId } from '../logic/modalityProfiles';
import { useDescriptionSheetStore } from '../stores';

type Slot = 'ai' | 'constructor';

type ModalitySlotPlaceholderProps = {
  profileId: ModalityProfileId;
  slot: Slot;
};

const PROFILE_LABEL_KEYS: Record<ModalityProfileId, string> = {
  classic: 'ProfileClassic',
  mammo: 'ProfileMammo',
  cbct: 'ProfileCbct',
};

export default function ModalitySlotPlaceholder({
  profileId,
  slot,
}: ModalitySlotPlaceholderProps) {
  const { t } = useTranslation('AI');
  const peek = useDescriptionSheetStore(state => state.peek);
  const isConstructor = slot === 'constructor';

  return (
    <div
      className="flex flex-1 flex-col gap-2 p-4"
      onClick={isConstructor ? peek : undefined}
    >
      <h3 className="text-foreground text-base font-medium">
        {isConstructor ? t('ConclusionsButton') : t('AiButton')}
      </h3>
      <p className="text-foreground text-sm font-medium">{t(PROFILE_LABEL_KEYS[profileId])}</p>
      <p className="text-muted-foreground text-sm">
        {isConstructor ? t('ConclusionsPlaceholder') : t('AiPlaceholder')}
      </p>
    </div>
  );
}
