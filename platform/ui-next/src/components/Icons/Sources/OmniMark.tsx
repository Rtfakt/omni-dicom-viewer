import React from 'react';
import type { IconProps } from '../types';

const ACCENT = '#5acce6';

/** Viewport-ring mark used for loading, favicon, and compact branding. */
export const OmniMark = ({ stroke = ACCENT, ...props }: IconProps & { stroke?: string }) => (
  <svg
    width="32"
    height="32"
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <circle
      cx="16"
      cy="16"
      r="11.25"
      stroke={stroke}
      strokeWidth="2"
    />
    <circle
      cx="16"
      cy="16"
      r="4.25"
      fill={stroke}
    />
  </svg>
);

export default OmniMark;
