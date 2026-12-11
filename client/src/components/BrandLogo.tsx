import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_MAP = {
  sm: 'w-9 h-9',
  md: 'w-14 h-14',
  lg: 'w-16 h-16',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md' }) => {
  return (
    <svg
      viewBox="0 0 120 120"
      className={`${SIZE_MAP[size]} select-none shrink-0`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="liyu-bg-grad" x1="12" y1="8" x2="108" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#58A6FF" />
          <stop offset="100%" stopColor="#2C73F2" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="112" height="112" rx="28" fill="url(#liyu-bg-grad)" />
      {/* Leaf & stem */}
      <path
        d="M59 35C59.5 29 61 24 62 21"
        stroke="#E4F2FF"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <ellipse
        cx="70"
        cy="26"
        rx="9"
        ry="4.8"
        transform="rotate(24 70 26)"
        fill="#D8F7FF"
      />
      {/* Pear-shaped chat bubble */}
      <path
        d="M60 35C48 35 42 43 40.5 52C38.5 60 31 64 31 74C31 85.5 39 93 52 94.5L36 96.5C33.5 96.8 32 94.2 33.4 92L37.5 85.5C33.4 82 31 77.6 31 73C31 63.5 38.5 59.5 40.5 51.5C42 42.5 48 35 60 35Z"
        fill="#FFFFFF"
      />
      <path
        d="M60 35C72 35 78 43 79.5 52C81.5 60 89 64 89 74C89 86.5 78.5 95 60 95C53 95 47 93.2 42.5 90.2L34.2 94.6C32.4 95.5 30.8 93.8 31.8 92.1L35.4 85.2C32.5 81.8 31 78 31 74C31 64 38.5 60 40.5 52C42 43 48 35 60 35Z"
        fill="#FFFFFF"
      />
      <circle cx="53.5" cy="68.5" r="3.6" fill="#3B82F6" />
      <circle cx="66.5" cy="68.5" r="3.6" fill="#3B82F6" />
    </svg>
  );
};
