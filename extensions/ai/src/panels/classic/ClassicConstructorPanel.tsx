import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icons } from '@ohif/ui-next';

import BodyRegionPicker from './BodyRegionPicker';
import { REGION_REGISTRY, type BodyRegionId } from './regionRegistry';

/**
 * Classic-profile report constructor: a body region picker that hands off to
 * the selected region's own constructor. The navigation shell (this file)
 * owns the back button; region constructors stay unaware of each other.
 */
export default function ClassicConstructorPanel() {
  const { t } = useTranslation('AI');
  const [regionId, setRegionId] = useState<BodyRegionId | null>(null);

  if (!regionId) {
    return <BodyRegionPicker onSelectRegion={setRegionId} />;
  }

  const { Constructor } = REGION_REGISTRY[regionId];

  return (
    <div className="flex flex-1 flex-col">
      <div className="border-input border-b px-2 py-1">
        <Button variant="ghost" size="sm" onClick={() => setRegionId(null)}>
          <Icons.ArrowLeftBold className="h-4 w-4" />
          {t('BackToRegions')}
        </Button>
      </div>
      <Constructor />
    </div>
  );
}
