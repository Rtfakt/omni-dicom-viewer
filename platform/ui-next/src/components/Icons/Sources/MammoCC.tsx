import React from 'react';
import type { IconProps } from '../types';

export const MammoCC = (props: IconProps) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect
      x="2.5"
      y="5.5"
      width="19"
      height="13"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="M12 5.5V18.5"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="M11 8.5C8.5 8.5 6.5 10.2 6.5 12C6.5 13.8 8.5 15.5 11 15.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path
      d="M13 8.5C15.5 8.5 17.5 10.2 17.5 12C17.5 13.8 15.5 15.5 13 15.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export default MammoCC;
