import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { BODY_REGION_HITS } from './bodyRegionHits';
import { REGION_REGISTRY, type BodyRegionId } from './regionRegistry';

type BodyRegionPickerProps = {
  onSelectRegion: (regionId: BodyRegionId) => void;
};

/**
 * Front-facing human silhouette with one flat layer of region buttons.
 * The silhouette itself is inert; only the buttons are interactive.
 */
function BodySilhouette() {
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
    </svg>
  );
}

export default function BodyRegionPicker({ onSelectRegion }: BodyRegionPickerProps) {
  const { t } = useTranslation('AI');
  const [hoveredId, setHoveredId] = useState<BodyRegionId | null>(null);

  return (
    <div className="flex flex-col gap-1 p-4">
      <h3 className="text-foreground text-base font-medium">{t('SelectBodyRegion')}</h3>
      <p className="text-primary min-h-5 text-sm">
        {hoveredId ? t(REGION_REGISTRY[hoveredId].labelKey) : '\u00a0'}
      </p>
      <div
        className="relative mx-auto mt-2 w-full max-w-[230px]"
        style={{ aspectRatio: '200 / 440' }}
      >
        <BodySilhouette />
        {BODY_REGION_HITS.map(hit => (
          <button
            key={`${hit.id}-${hit.left}`}
            type="button"
            aria-label={t(REGION_REGISTRY[hit.id].labelKey)}
            className="bg-primary/10 ring-primary/30 hover:bg-primary/40 focus-visible:bg-primary/40 absolute rounded ring-1 transition-colors"
            style={{
              top: `${hit.top}%`,
              left: `${hit.left}%`,
              width: `${hit.width}%`,
              height: `${hit.height}%`,
              zIndex: hit.zIndex ?? 1,
            }}
            onMouseEnter={() => setHoveredId(hit.id)}
            onMouseLeave={() => setHoveredId(null)}
            onFocus={() => setHoveredId(hit.id)}
            onBlur={() => setHoveredId(null)}
            onClick={() => onSelectRegion(hit.id)}
          />
        ))}
      </div>
    </div>
  );
}
