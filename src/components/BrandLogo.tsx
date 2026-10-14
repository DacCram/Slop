import type { SVGProps } from 'react';

interface BrandLogoProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

export function BrandLogo({ size = 28, className, ...props }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient id="brand-grad-back" x1="4" y1="6" x2="24" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id="brand-grad-front" x1="8" y1="4" x2="28" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818cf8" stopOpacity="0.95" />
          <stop offset="50%" stopColor="#6366f1" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id="brand-specular" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.15" />
        </linearGradient>
        <filter id="brand-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#6366f1" floodOpacity="0.35" />
        </filter>
      </defs>

      {/* Back Glass Card (Tilted counter-clockwise) */}
      <g transform="rotate(-9 13 17)">
        <rect
          x="5"
          y="7"
          width="16"
          height="20"
          rx="5"
          fill="url(#brand-grad-back)"
          stroke="url(#brand-specular)"
          strokeWidth="1"
        />
        {/* Subtle horizontal card index line */}
        <line x1="8.5" y1="12" x2="17.5" y2="12" stroke="#ffffff" strokeOpacity="0.3" strokeWidth="1" strokeLinecap="round" />
        <line x1="8.5" y1="15" x2="14.5" y2="15" stroke="#ffffff" strokeOpacity="0.2" strokeWidth="1" strokeLinecap="round" />
      </g>

      {/* Front Glass Prism Card (Tilted clockwise) */}
      <g transform="rotate(7 19 15)" filter="url(#brand-glow)">
        <rect
          x="11"
          y="5"
          width="16"
          height="20"
          rx="5"
          fill="url(#brand-grad-front)"
          stroke="url(#brand-specular)"
          strokeWidth="1"
        />
        {/* Luminous Card Face Lines */}
        <line x1="14.5" y1="10" x2="23.5" y2="10" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="14.5" y1="13.5" x2="20.5" y2="13.5" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1" strokeLinecap="round" />
      </g>

      {/* Intersection Spark Node */}
      <circle cx="15.5" cy="15.5" r="1.75" fill="#ffffff" />
      <circle cx="15.5" cy="15.5" r="3.5" fill="#ffffff" fillOpacity="0.25" />
    </svg>
  );
}
