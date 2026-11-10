import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ToggleGroup, ToggleGroupItem } from '@ohif/ui-next';

import {
  BODY_SIDE_LABEL_KEYS,
  BODY_SIDE_MARKERS,
  resolveBodySides,
  type BodySide,
} from './bodySide';

type RegionSideSelectorProps = {
  /** Sides currently in the report. */
  sides: readonly BodySide[];
  /** Button order: the side picked on the silhouette first. */
  order: readonly BodySide[];
  onChange: (sides: BodySide[]) => void;
};

/**
 * Side buttons of a paired region, laid out the way a radiograph is marked: the
 * patient's right side is the one the image puts on the left. The side picked on
 * the silhouette is already active and keeps its place for as long as the region
 * stays open, with the opposite side next to it. Both buttons are toggles, so
 * turning the second one on reads both sides.
 */
export default function RegionSideSelector({ sides, order, onChange }: RegionSideSelectorProps) {
  const { t } = useTranslation('AI');

  const onValueChange = useCallback(
    (values: string[]) => onChange(resolveBodySides(sides, values)),
    [onChange, sides]
  );

  return (
    <ToggleGroup
      type="multiple"
      value={[...sides]}
      onValueChange={onValueChange}
      variant="outline"
      className="w-full"
    >
      {order.map(side => (
        <ToggleGroupItem
          key={side}
          value={side}
          aria-label={t(BODY_SIDE_LABEL_KEYS[side])}
          className="h-7 flex-1 gap-1 px-3 text-sm"
        >
          <span className="font-semibold">{BODY_SIDE_MARKERS[side]}</span>
          <span>{t(BODY_SIDE_LABEL_KEYS[side])}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
