export const MODALITY_PROFILE_CUSTOMIZATION_ID = 'ai.modalityProfile';

export const MODALITY_PROFILE_IDS = {
  CLASSIC: 'classic',
  MAMMO: 'mammo',
  CBCT: 'cbct',
  XRAY: 'xray',
} as const;

export type ModalityProfileId = (typeof MODALITY_PROFILE_IDS)[keyof typeof MODALITY_PROFILE_IDS];

export const DEFAULT_MODALITY_PROFILE_ID: ModalityProfileId = MODALITY_PROFILE_IDS.CLASSIC;

export function isModalityProfileId(value: unknown): value is ModalityProfileId {
  return (
    value === MODALITY_PROFILE_IDS.CLASSIC ||
    value === MODALITY_PROFILE_IDS.MAMMO ||
    value === MODALITY_PROFILE_IDS.CBCT ||
    value === MODALITY_PROFILE_IDS.XRAY
  );
}

export function resolveModalityProfileId(value: unknown): ModalityProfileId {
  return isModalityProfileId(value) ? value : DEFAULT_MODALITY_PROFILE_ID;
}
