import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icons } from '@ohif/ui-next';

import { useActivePatientKey } from '../../logic';
import BodyRegionPicker from './BodyRegionPicker';
import RegionSideSelector from './RegionSideSelector';
import { sideButtonOrder, type BodySide } from './bodySide';
import { isPairedRegion, REGION_REGISTRY, type BodyRegionId } from './regionRegistry';

type RegionSelection = {
  /** Patient the region was chosen for; unset until the viewer names one. */
  patientKey?: string;
  regionId: BodyRegionId;
  /** Side of a paired region picked on the silhouette; null for midline. */
  pickedSide: BodySide | null;
};

/**
 * Classic-profile report constructor: a body region picker that hands off to
 * the selected region's own constructor. The navigation shell (this file)
 * owns the back button; region constructors stay unaware of each other.
 *
 * The selection belongs to the patient being read, so it is stored next to the
 * key of the patient it was made for. Selecting another patient changes that
 * key and the stored selection is dropped, so the panel falls back to the
 * region picker — every patient starts at the picker instead of inheriting the
 * previous patient's report constructor.
 */
export default function ClassicConstructorPanel() {
  const { t } = useTranslation('AI');
  const patientKey = useActivePatientKey();
  const [selection, setSelection] = useState<RegionSelection | null>(null);
  const [sides, setSides] = useState<BodySide[]>([]);

  useEffect(() => {
    if (!selection) {
      return;
    }

    // A region can be picked before the viewer reports its patient; adopt the
    // first key that shows up rather than treating it as a patient switch.
    if (!selection.patientKey) {
      if (patientKey) {
        setSelection({ ...selection, patientKey });
      }
      return;
    }

    // Another patient is being read now, so start over from the picker. Dropping
    // the selection rather than only hiding it also means returning to a patient
    // read earlier opens the picker again: that is a new reading session, not a
    // resume of the old one.
    if (patientKey && selection.patientKey !== patientKey) {
      setSelection(null);
    }
  }, [patientKey, selection]);

  const onSelectRegion = useCallback(
    ({ regionId, side }: { regionId: BodyRegionId; side?: BodySide }) => {
      const pickedSide = isPairedRegion(regionId) ? (side ?? 'right') : null;
      // The side tapped on the silhouette is the one the report starts with.
      setSides(pickedSide ? [pickedSide] : []);
      setSelection({ patientKey, regionId, pickedSide });
    },
    [patientKey]
  );

  const onBackToRegions = useCallback(() => {
    setSides([]);
    setSelection(null);
  }, []);

  const regionId = selection?.regionId ?? null;

  // Fixed for as long as the region is open: turning the second side on must not
  // move the button the reader just pressed.
  const sideOrder = useMemo(
    () => sideButtonOrder(selection?.pickedSide ?? null),
    [selection?.pickedSide]
  );

  if (!regionId) {
    return <BodyRegionPicker onSelectRegion={onSelectRegion} />;
  }

  const { Constructor } = REGION_REGISTRY[regionId];

  return (
    <div className="flex flex-1 flex-col">
      <div className="border-input border-b px-2 py-1">
        <Button variant="ghost" size="sm" onClick={onBackToRegions}>
          <Icons.ArrowLeftBold className="h-4 w-4" />
          {t('BackToRegions')}
        </Button>
      </div>
      {isPairedRegion(regionId) ? (
        <div className="px-4 pt-3">
          <p className="text-muted-foreground mb-1 text-xs">{t('SelectSide')}</p>
          <RegionSideSelector sides={sides} order={sideOrder} onChange={setSides} />
        </div>
      ) : null}
      <Constructor sides={sides} />
    </div>
  );
}
