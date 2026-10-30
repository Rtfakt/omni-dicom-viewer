import React from 'react';
import type { IconProps } from '../types';

const ACCENT = '#5acce6';

/** Wide wordmark: ring + OMNI with DICOM VIEWER stacked under the name. */
export const OmniLogoHorizontal = (props: IconProps) => (
  <svg
    width="168"
    height="28"
    viewBox="0 0 168 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Omni DICOM Viewer logo"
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
      y="14"
      fill="#FFFFFF"
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      fontSize="15"
      fontWeight="600"
      letterSpacing="2.2"
    >
      OMNI
    </text>
    <text
      x="32"
      y="24.5"
      fill={ACCENT}
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      fontSize="7.5"
      fontWeight="500"
      letterSpacing="1.8"
    >
      DICOM VIEWER
    </text>
  </svg>
);

export default OmniLogoHorizontal;
