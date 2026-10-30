import type React from 'react';

import AbdomenConstructor from './regions/AbdomenConstructor';
import AnkleConstructor from './regions/AnkleConstructor';
import CervicalSpineConstructor from './regions/CervicalSpineConstructor';
import ElbowConstructor from './regions/ElbowConstructor';
import FootConstructor from './regions/FootConstructor';
import HandConstructor from './regions/HandConstructor';
import HeadConstructor from './regions/HeadConstructor';
import HipConstructor from './regions/HipConstructor';
import KneeConstructor from './regions/KneeConstructor';
import LumbarSpineConstructor from './regions/LumbarSpineConstructor';
import LungsConstructor from './regions/LungsConstructor';
import PelvisConstructor from './regions/PelvisConstructor';
import ShoulderConstructor from './regions/ShoulderConstructor';
import ThoracicSpineConstructor from './regions/ThoracicSpineConstructor';
import WristConstructor from './regions/WristConstructor';

export type RegionDefinition = {
  labelKey: string;
  Constructor: React.ComponentType;
};

/**
 * The only place a body region id is bound to its constructor component.
 * Region constructors are intentionally independent of each other: replacing
 * one region's UI means editing its file only.
 */
export const REGION_REGISTRY = {
  head: { labelKey: 'RegionHead', Constructor: HeadConstructor },
  cervicalSpine: { labelKey: 'RegionCervicalSpine', Constructor: CervicalSpineConstructor },
  lungs: { labelKey: 'RegionLungs', Constructor: LungsConstructor },
  thoracicSpine: { labelKey: 'RegionThoracicSpine', Constructor: ThoracicSpineConstructor },
  abdomen: { labelKey: 'RegionAbdomen', Constructor: AbdomenConstructor },
  lumbarSpine: { labelKey: 'RegionLumbarSpine', Constructor: LumbarSpineConstructor },
  pelvis: { labelKey: 'RegionPelvis', Constructor: PelvisConstructor },
  shoulder: { labelKey: 'RegionShoulder', Constructor: ShoulderConstructor },
  elbow: { labelKey: 'RegionElbow', Constructor: ElbowConstructor },
  wrist: { labelKey: 'RegionWrist', Constructor: WristConstructor },
  hand: { labelKey: 'RegionHand', Constructor: HandConstructor },
  hip: { labelKey: 'RegionHip', Constructor: HipConstructor },
  knee: { labelKey: 'RegionKnee', Constructor: KneeConstructor },
  ankle: { labelKey: 'RegionAnkle', Constructor: AnkleConstructor },
  foot: { labelKey: 'RegionFoot', Constructor: FootConstructor },
} as const satisfies Record<string, RegionDefinition>;

export type BodyRegionId = keyof typeof REGION_REGISTRY;
