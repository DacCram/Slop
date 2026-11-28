import type { SVGProps } from 'react';
import { cx } from '../lib/util';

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
      className={cx('menu-icon menu-icon-cards', className)}
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient id="brand-specular" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.10" />
        </linearGradient>
      </defs>

      {/* Back Index Card (adapts dynamically to active surface & accent tokens) */}
      <g className="brand-logo-card-back">
        <rect
          x="5"
          y="7"
          width="16"
          height="20"
          rx="5"
          fill="var(--surface-elevated)"
        />
        <rect
          x="5"
          y="7"
          width="16"
          height="20"
          rx="5"
          fill="var(--accent)"
          fillOpacity="0.28"
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <line x1="8.5" y1="12" x2="17.5" y2="12" stroke="var(--text-primary)" strokeOpacity="0.32" strokeWidth="1" strokeLinecap="round" />
        <line x1="8.5" y1="15" x2="14.5" y2="15" stroke="var(--text-primary)" strokeOpacity="0.18" strokeWidth="1" strokeLinecap="round" />
      </g>

      {/* Front Index Card (adapts dynamically to active accent & accent-foreground) */}
      <g className="brand-logo-card-front">
        <rect
          x="11"
          y="6.2"
          width="16"
          height="20"
          rx="5"
          fill="#000000"
          fillOpacity="0.24"
        />
        <rect
          x="11"
          y="5"
          width="16"
          height="20"
          rx="5"
          fill="var(--accent)"
          stroke="url(#brand-specular)"
          strokeWidth="1"
        />
        <line x1="14.2" y1="9.5" x2="23.8" y2="9.5" stroke="var(--accent-foreground)" strokeOpacity="0.92" strokeWidth="1.35" strokeLinecap="round" />
        <line x1="14.2" y1="13" x2="22.6" y2="13" stroke="var(--accent-foreground)" strokeOpacity="0.62" strokeWidth="1.2" strokeLinecap="round" />
        <line x1="14.2" y1="16" x2="19.8" y2="16" stroke="var(--accent-foreground)" strokeOpacity="0.36" strokeWidth="1.1" strokeLinecap="round" />
      </g>

      {/* Editorial 4-Point Spark */}
      <g className="brand-logo-spark">
        <path
          d="M22.2 18.2 L22.85 19.75 L24.4 20.4 L22.85 21.05 L22.2 22.6 L21.55 21.05 L20.0 20.4 L21.55 19.75 Z"
          fill="var(--accent-foreground)"
          fillOpacity="0.92"
        />
      </g>
    </svg>
  );
}
