import React from 'react';

import { MODALITY_PROFILE_IDS, type ModalityProfileId } from '../logic/modalityProfiles';
import ClassicConstructorPanel from './classic/ClassicConstructorPanel';
import ModalitySlotPlaceholder from './ModalitySlotPlaceholder';

export type ModalityProfilePanels = {
  id: ModalityProfileId;
  constructor: { Panel: React.ComponentType };
};

function createSlotPanel(profileId: ModalityProfileId) {
  function SlotPanel() {
    return <ModalitySlotPlaceholder profileId={profileId} />;
  }

  SlotPanel.displayName = `${profileId}ConstructorPanel`;
  return SlotPanel;
}

function createProfilePanels(id: ModalityProfileId): ModalityProfilePanels {
  return {
    id,
    constructor: { Panel: createSlotPanel(id) },
  };
}

export const MODALITY_PROFILES: Record<ModalityProfileId, ModalityProfilePanels> = {
  [MODALITY_PROFILE_IDS.CLASSIC]: {
    id: MODALITY_PROFILE_IDS.CLASSIC,
    constructor: { Panel: ClassicConstructorPanel },
  },
  [MODALITY_PROFILE_IDS.MAMMO]: createProfilePanels(MODALITY_PROFILE_IDS.MAMMO),
  [MODALITY_PROFILE_IDS.CBCT]: createProfilePanels(MODALITY_PROFILE_IDS.CBCT),
  // A radiograph is still read by body region: the study constructor is the
  // region picker, not the harness that prepares images for a model. The export
  // panel is a separate AI tab and must never be mounted in this slot again —
  // the constructor is used without AI.
  [MODALITY_PROFILE_IDS.XRAY]: {
    id: MODALITY_PROFILE_IDS.XRAY,
    constructor: { Panel: ClassicConstructorPanel },
  },
};

export function getModalityProfile(profileId: ModalityProfileId): ModalityProfilePanels {
  return MODALITY_PROFILES[profileId] ?? MODALITY_PROFILES[MODALITY_PROFILE_IDS.CLASSIC];
}
