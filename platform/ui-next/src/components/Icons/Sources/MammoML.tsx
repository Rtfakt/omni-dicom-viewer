import React from 'react';
import type { IconProps } from '../types';

export const MammoML = (props: IconProps) => (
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
      d="M11 7.5C8.2 8.2 6.5 10 6.5 12.2C6.5 14.8 8.6 16.5 11 16.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path
      d="M13 7.5C15.8 8.2 17.5 10 17.5 12.2C17.5 14.8 15.4 16.5 13 16.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export default MammoML;
