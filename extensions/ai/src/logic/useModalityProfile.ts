import { useEffect, useState } from 'react';

import {
  DEFAULT_MODALITY_PROFILE_ID,
  MODALITY_PROFILE_CUSTOMIZATION_ID,
  resolveModalityProfileId,
  type ModalityProfileId,
} from './modalityProfiles';

function readProfileId(customizationService): ModalityProfileId {
  return resolveModalityProfileId(
    customizationService?.getCustomization?.(MODALITY_PROFILE_CUSTOMIZATION_ID)
  );
}

export function useModalityProfile(servicesManager) {
  const customizationService = servicesManager?.services?.customizationService;
  const [profileId, setProfileId] = useState<ModalityProfileId>(() =>
    readProfileId(customizationService)
  );

  useEffect(() => {
    if (!customizationService) {
      return;
    }

    setProfileId(readProfileId(customizationService));

    const { unsubscribe } = customizationService.subscribe(
      customizationService.EVENTS.MODE_CUSTOMIZATION_MODIFIED,
      () => {
        setProfileId(readProfileId(customizationService));
      }
    );

    return () => {
      unsubscribe();
    };
  }, [customizationService]);

  return profileId ?? DEFAULT_MODALITY_PROFILE_ID;
}
