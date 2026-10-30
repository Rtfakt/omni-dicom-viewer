import React from 'react';
import type { IconProps } from '../types';

const ACCENT = '#5acce6';

/** Large dropzone wordmark for the local-files screen. */
export const OmniLogoColorDarkBackground = (props: IconProps) => (
  <svg
    width="280"
    height="72"
    viewBox="0 0 280 72"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Omni DICOM Viewer logo"
    {...props}
  >
    <circle
      cx="36"
      cy="36"
      r="24"
      stroke={ACCENT}
      strokeWidth="3.5"
    />
    <circle
      cx="36"
      cy="36"
      r="9"
      fill={ACCENT}
    />
    <text
      x="76"
      y="36"
      fill="#FFFFFF"
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      fontSize="32"
      fontWeight="600"
      letterSpacing="4.5"
    >
      OMNI
    </text>
    <text
      x="76"
      y="56"
      fill={ACCENT}
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      fontSize="13"
      fontWeight="500"
      letterSpacing="3.2"
    >
      DICOM VIEWER
    </text>
  </svg>
);

export default OmniLogoColorDarkBackground;
