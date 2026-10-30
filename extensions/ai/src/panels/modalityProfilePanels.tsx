import React from 'react';

import { MODALITY_PROFILE_IDS, type ModalityProfileId } from '../logic/modalityProfiles';
import ClassicConstructorPanel from './classic/ClassicConstructorPanel';
import ModalitySlotPlaceholder from './ModalitySlotPlaceholder';

export type ModalityProfilePanels = {
  id: ModalityProfileId;
  ai: { Panel: React.ComponentType };
  constructor: { Panel: React.ComponentType };
};

function createSlotPanel(profileId: ModalityProfileId, slot: 'ai' | 'constructor') {
  function SlotPanel() {
    return <ModalitySlotPlaceholder profileId={profileId} slot={slot} />;
  }

  SlotPanel.displayName = `${profileId}${slot === 'ai' ? 'Ai' : 'Constructor'}Panel`;
  return SlotPanel;
}

function createProfilePanels(id: ModalityProfileId): ModalityProfilePanels {
  return {
    id,
    ai: { Panel: createSlotPanel(id, 'ai') },
    constructor: { Panel: createSlotPanel(id, 'constructor') },
  };
}

export const MODALITY_PROFILES: Record<ModalityProfileId, ModalityProfilePanels> = {
  [MODALITY_PROFILE_IDS.CLASSIC]: {
    id: MODALITY_PROFILE_IDS.CLASSIC,
    ai: { Panel: createSlotPanel(MODALITY_PROFILE_IDS.CLASSIC, 'ai') },
    constructor: { Panel: ClassicConstructorPanel },
  },
  [MODALITY_PROFILE_IDS.MAMMO]: createProfilePanels(MODALITY_PROFILE_IDS.MAMMO),
  [MODALITY_PROFILE_IDS.CBCT]: createProfilePanels(MODALITY_PROFILE_IDS.CBCT),
};

export function getModalityProfile(profileId: ModalityProfileId): ModalityProfilePanels {
  return MODALITY_PROFILES[profileId] ?? MODALITY_PROFILES[MODALITY_PROFILE_IDS.CLASSIC];
}
