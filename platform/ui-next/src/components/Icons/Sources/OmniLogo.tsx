import React from 'react';
import type { IconProps } from '../types';

const ACCENT = '#5acce6';

/** Compact header wordmark: ring + OMNI VIEWER. */
export const OmniLogo = (props: IconProps) => (
  <svg
    width="108"
    height="28"
    viewBox="0 0 108 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Omni Viewer logo"
    {...props}
  >
    <circle
      cx="14"
      cy="14"
      r="10"
      stroke={ACCENT}
      strokeWidth="1.75"
    />
    <circle
      cx="14"
      cy="14"
      r="3.75"
      fill={ACCENT}
    />
    <text
      x="32"
      y="13"
      fill="#FFFFFF"
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      fontSize="13"
      fontWeight="600"
      letterSpacing="1.4"
    >
      OMNI
    </text>
    <text
      x="32"
      y="24"
      fill={ACCENT}
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      fontSize="8"
      fontWeight="600"
      letterSpacing="1.6"
    >
      VIEWER
    </text>
  </svg>
);

export default OmniLogo;
