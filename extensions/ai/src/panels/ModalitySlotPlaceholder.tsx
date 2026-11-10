import React from 'react';
import { useTranslation } from 'react-i18next';

import type { ModalityProfileId } from '../logic/modalityProfiles';
import { useDescriptionSheetStore } from '../stores';

type ModalitySlotPlaceholderProps = {
  profileId: ModalityProfileId;
};

const PROFILE_LABEL_KEYS: Record<ModalityProfileId, string> = {
  classic: 'ProfileClassic',
  mammo: 'ProfileMammo',
  cbct: 'ProfileCbct',
  xray: 'ProfileXray',
};

export default function ModalitySlotPlaceholder({ profileId }: ModalitySlotPlaceholderProps) {
  const { t } = useTranslation('AI');
  const peek = useDescriptionSheetStore(state => state.peek);

  return (
    <div className="flex flex-1 flex-col gap-2 p-4" onClick={peek}>
      <h3 className="text-foreground text-base font-medium">{t('ConclusionsButton')}</h3>
      <p className="text-foreground text-sm font-medium">{t(PROFILE_LABEL_KEYS[profileId])}</p>
      <p className="text-muted-foreground text-sm">{t('ConclusionsPlaceholder')}</p>
    </div>
  );
}
