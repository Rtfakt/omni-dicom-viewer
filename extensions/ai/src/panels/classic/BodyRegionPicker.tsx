import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { BODY_SIDE_LABEL_KEYS, type BodySide } from './bodySide';
import { BODY_REGION_HITS, type BodyRegionHit } from './bodyRegionHits';
import { REGION_REGISTRY, type BodyRegionId } from './regionRegistry';

type RegionPick = {
  regionId: BodyRegionId;
  /** Side of a paired region the zone stands for; absent on midline regions. */
  side?: BodySide;
};

type BodyRegionPickerProps = {
  onSelectRegion: (pick: RegionPick) => void;
};

/**
 * Front-facing human silhouette with one flat layer of region buttons.
 * The silhouette itself is inert; only the buttons are interactive.
 *
 * A frontal view is read the way a radiograph is read: the patient's right side
 * falls on the left of the image, so the zones on the left of the screen are the
 * patient's right side. The R/L markers repeat that at a glance.
 */
function BodySilhouette() {
  const { t } = useTranslation('AI');
  const markerClass = 'fill-current text-[10px] font-semibold';

  return (
    <svg
      viewBox="0 0 200 440"
      className="text-muted-foreground/40 absolute inset-0 h-full w-full"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="currentColor">
        {/* Head and neck */}
        <ellipse cx="100" cy="28" rx="20" ry="25" />
        <rect x="90" y="46" width="20" height="20" />
        {/* Torso */}
        <path d="M62 68 Q100 56 138 68 L132 185 L136 245 L100 254 L64 245 L68 185 Z" />
        {/* Arms */}
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="16"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="60,82 42,162 34,228" />
          <polyline points="140,82 158,162 166,228" />
        </g>
        {/* Hands */}
        <ellipse cx="31" cy="250" rx="9" ry="13" />
        <ellipse cx="169" cy="250" rx="9" ry="13" />
        {/* Legs */}
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="24"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="81,250 83,325 81,400" />
          <polyline points="119,250 117,325 119,400" />
        </g>
        {/* Feet */}
        <ellipse cx="77" cy="416" rx="14" ry="10" />
        <ellipse cx="123" cy="416" rx="14" ry="10" />
      </g>
      {/* Radiograph markers: the patient's right side is the image's left one. */}
      <g className="fill-current">
        <text x="6" y="14" className={markerClass}>
          {t('SideMarkerRight')}
        </text>
        <text x="186" y="14" className={markerClass}>
          {t('SideMarkerLeft')}
        </text>
      </g>
    </svg>
  );
}

function hitKey(hit: BodyRegionHit): string {
  return hit.side ? `${hit.id}-${hit.side}` : hit.id;
}

export default function BodyRegionPicker({ onSelectRegion }: BodyRegionPickerProps) {
  const { t } = useTranslation('AI');
  const [hoveredHit, setHoveredHit] = useState<BodyRegionHit | null>(null);

  const hoveredLabel = hoveredHit
    ? [
        t(REGION_REGISTRY[hoveredHit.id].labelKey),
        hoveredHit.side && t(BODY_SIDE_LABEL_KEYS[hoveredHit.side]),
      ]
        .filter(Boolean)
        .join(', ')
    : null;

  return (
    <div className="flex flex-col gap-1 p-4">
      <h3 className="text-foreground text-base font-medium">{t('SelectBodyRegion')}</h3>
      <p className="text-primary min-h-5 text-sm">{hoveredLabel ?? '\u00a0'}</p>
      <div
        className="relative mx-auto mt-2 w-full max-w-[230px]"
        style={{ aspectRatio: '200 / 440' }}
      >
        <BodySilhouette />
        {BODY_REGION_HITS.map(hit => (
          <button
            key={hitKey(hit)}
            type="button"
            aria-label={
              hit.side
                ? `${t(REGION_REGISTRY[hit.id].labelKey)} — ${t(BODY_SIDE_LABEL_KEYS[hit.side])}`
                : t(REGION_REGISTRY[hit.id].labelKey)
            }
            className="bg-primary/10 ring-primary/30 hover:bg-primary/40 focus-visible:bg-primary/40 absolute flex items-center justify-center rounded ring-1 transition-colors"
            style={{
              top: `${hit.top}%`,
              left: `${hit.left}%`,
              width: `${hit.width}%`,
              height: `${hit.height}%`,
              zIndex: hit.zIndex ?? 1,
            }}
            onMouseEnter={() => setHoveredHit(hit)}
            onMouseLeave={() => setHoveredHit(null)}
            onFocus={() => setHoveredHit(hit)}
            onBlur={() => setHoveredHit(null)}
            onClick={() => onSelectRegion({ regionId: hit.id, side: hit.side })}
          >
            {hit.captionKey ? (
              // Zones are otherwise blank, so a zone stacked on another one is
              // invisible; the caption is what makes it findable.
              <span className="text-foreground/80 pointer-events-none select-none text-[9px] font-semibold leading-none">
                {t(hit.captionKey)}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}
