import React from 'react';
import { useTranslation } from 'react-i18next';

import { describeSideMarkers, type BodySide } from '../bodySide';

type RegionHeadingProps = {
  labelKey: string;
  /** Sides in the report, marked R/L as on a radiograph; empty for midline. */
  sides?: readonly BodySide[];
};

/**
 * Region title of a constructor. Paired regions append the radiograph side
 * markers, so the open constructor reads "Knee — R" or "Knee — R, L" depending
 * on what the side buttons hold.
 */
export default function RegionHeading({ labelKey, sides = [] }: RegionHeadingProps) {
  const { t } = useTranslation('AI');
  const markers = describeSideMarkers(sides);

  return (
    <h3 className="text-foreground text-base font-medium">
      {markers ? `${t(labelKey)} — ${markers}` : t(labelKey)}
    </h3>
  );
}
