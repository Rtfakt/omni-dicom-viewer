import type React from 'react';

import type { BodySide } from './bodySide';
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
import SinusesConstructor from './regions/SinusesConstructor';
import ThoracicSpineConstructor from './regions/ThoracicSpineConstructor';
import WristConstructor from './regions/WristConstructor';

export type RegionConstructorProps = {
  /**
   * Sides the report covers. Only paired regions receive a non-empty list;
   * midline regions always get an empty one. A constructor that words its
   * report per side reads this instead of holding its own side state.
   */
  sides: readonly BodySide[];
};

export type RegionDefinition = {
  labelKey: string;
  /** A paired region exists on both sides and is read side by side. */
  paired?: boolean;
  Constructor: React.ComponentType<RegionConstructorProps>;
};

/**
 * The only place a body region id is bound to its constructor component.
 * Region constructors are intentionally independent of each other: replacing
 * one region's UI means editing its file only.
 */
export const REGION_REGISTRY = {
  head: { labelKey: 'RegionHead', Constructor: HeadConstructor },
  // Paranasal sinuses are read off a skull radiograph, so the zone sits on the
  // head. Midline: only the maxillary sinuses are per side, and that side is
  // chosen inside the constructor, next to the finding it belongs to.
  sinuses: { labelKey: 'RegionSinuses', Constructor: SinusesConstructor },
  cervicalSpine: { labelKey: 'RegionCervicalSpine', Constructor: CervicalSpineConstructor },
  lungs: { labelKey: 'RegionLungs', Constructor: LungsConstructor },
  thoracicSpine: { labelKey: 'RegionThoracicSpine', Constructor: ThoracicSpineConstructor },
  abdomen: { labelKey: 'RegionAbdomen', Constructor: AbdomenConstructor },
  lumbarSpine: { labelKey: 'RegionLumbarSpine', Constructor: LumbarSpineConstructor },
  pelvis: { labelKey: 'RegionPelvis', Constructor: PelvisConstructor },
  shoulder: { labelKey: 'RegionShoulder', paired: true, Constructor: ShoulderConstructor },
  elbow: { labelKey: 'RegionElbow', paired: true, Constructor: ElbowConstructor },
  wrist: { labelKey: 'RegionWrist', paired: true, Constructor: WristConstructor },
  hand: { labelKey: 'RegionHand', paired: true, Constructor: HandConstructor },
  hip: { labelKey: 'RegionHip', paired: true, Constructor: HipConstructor },
  knee: { labelKey: 'RegionKnee', paired: true, Constructor: KneeConstructor },
  ankle: { labelKey: 'RegionAnkle', paired: true, Constructor: AnkleConstructor },
  foot: { labelKey: 'RegionFoot', paired: true, Constructor: FootConstructor },
} as const satisfies Record<string, RegionDefinition>;

export type BodyRegionId = keyof typeof REGION_REGISTRY;

export function isPairedRegion(regionId: BodyRegionId): boolean {
  return 'paired' in REGION_REGISTRY[regionId] && REGION_REGISTRY[regionId].paired === true;
}
