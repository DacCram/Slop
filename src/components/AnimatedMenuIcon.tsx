import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../lib/util';

export type MenuIconType =
  | 'folder'
  | 'brain'
  | 'test'
  | 'gear'
  | 'settings'
  | 'shuffle'
  | 'theme'
  | 'sparkles'
  | 'home'
  | 'library'
  | 'learn'
  | 'gamepad'
  | 'plus'
  | 'dots'
  | 'search'
  | 'zap'
  | 'layers'
  | 'calendar'
  | 'rocket'
  | 'flame'
  | 'mend'
  | 'clock'
  | 'keyboard'
  | 'cloud'
  | 'bell'
  | 'gauge'
  | 'shutter'
  | 'sync'
  | 'download'
  | 'upload'
  | 'panel'
  | 'panel-open'
  | 'reverse'
  | 'cards'
  | 'document'
  | 'book'
  | 'edit'
  | 'table'
  | 'spreadsheet'
  | 'pencil'
  | 'sprout'
  | 'lightbulb'
  | 'check'
  | 'phone'
  | 'target'
  | 'paintbrush'
  | 'palette'
  | 'falling'
  | 'exit'
  | 'back'
  | 'focus'
  | 'wind'
  | 'chevron'
  | 'runner'
  | 'endless'
  | 'watch'
  | 'due'
  | 'match'
  | 'eye'
  | 'undo'
  | 'skip'
  | 'heatmap'
  | 'ecg'
  | 'stock'
  | 'burndown'
  | 'weakspot'
  | 'dedupe'
  | 'todo'
  | 'trash'
  | 'repeat'
  | 'tag'
  | 'sliders'
  | 'note'
  | 'play'
  | 'flag'
  | 'subtask'
  | 'default';

export interface AnimatedMenuIconProps extends React.HTMLAttributes<HTMLSpanElement> {
  type?: MenuIconType;
  icon?: LucideIcon | React.ComponentType<React.SVGProps<SVGSVGElement>>;
  className?: string;
  size?: number;
  children?: React.ReactNode;
}

/* ============================================================================================== */
/* 1. THE PEEK - Folder icon with hinged rotating lid AND peeking flashcard                       */
/* ============================================================================================== */
export function AnimatedFolderIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-folder shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* 1. Folder Back Body Pocket */}
      <rect
        x="3"
        y="9"
        width="18"
        height="11"
        rx="2"
        className="menu-folder-back"
      />
      {/* 2. Peeking Study Flashcard (tucked inside, slides up on hover/focus/tap) */}
      <g className="menu-folder-peek-card">
        <rect
          x="6.5"
          y="8"
          width="11"
          height="8"
          rx="1.5"
          className="menu-folder-card-body"
          fill="var(--surface-card, #181d27)"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <line x1="9" y1="11" x2="15" y2="11" strokeWidth="1.2" />
        <line x1="9" y1="13.5" x2="13" y2="13.5" strokeWidth="1.2" />
      </g>
      {/* 3. Front Pocket Cover (occludes lower half of sliding card so it is physically inside) */}
      <path
        d="M3 11h18v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7Z"
        fill="var(--surface-base, #11151e)"
        stroke="currentColor"
        strokeWidth="2"
        className="menu-folder-front"
      />
      {/* 4. Hinged Top Lid / Flap (rotates open upward on left hinge x=3, y=9) */}
      <path
        d="M3 9V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"
        className="menu-folder-flap"
      />
    </svg>
  );
}

/* ============================================================================================== */
/* 2. THE LIVING CEREBRUM - Anatomical brain with progressive cerebrum build-up & neural synapses */
/* ============================================================================================== */
export function AnimatedBrainIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-brain shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Anatomical Cerebrum Outline (Bilateral hemispheres with central fissure) */}
      <g className="menu-brain-frame">
        {/* Left Cerebrum Hemisphere Contour */}
        <path
          d="M12 4.5a3.2 3.2 0 0 0-3.2 2.2 3.8 3.8 0 0 0-2.8 5.6 3.8 3.8 0 0 0 .6 6.2A3.5 3.5 0 0 0 12 19.5"
          className="menu-brain-contour-left"
        />
        {/* Right Cerebrum Hemisphere Contour */}
        <path
          d="M12 4.5a3.2 3.2 0 0 1 3.2 2.2 3.8 3.8 0 0 1 2.8 5.6 3.8 3.8 0 0 1-.6 6.2A3.5 3.5 0 0 1 12 19.5"
          className="menu-brain-contour-right"
        />
        {/* Longitudinal Fissure */}
        <line x1="12" y1="4.5" x2="12" y2="19.5" className="menu-brain-fissure" strokeWidth="1.8" />
      </g>

      {/* Internal Cerebrum Gyri / Sulci (Builds up progressively on interaction) */}
      <g className="menu-cerebrum-build">
        <path
          d="M12 8.5c-1.8 0-3.2.8-3.2 2s1.4 2 3.2 2"
          className="menu-cerebrum-gyrus menu-cerebrum-l1"
          strokeWidth="1.7"
        />
        <path
          d="M12 14.5c-1.5 0-2.6.7-2.6 1.7s1.1 1.7 2.6 1.7"
          className="menu-cerebrum-gyrus menu-cerebrum-l2"
          strokeWidth="1.7"
        />
        <path
          d="M12 8.5c1.8 0 3.2.8 3.2 2s-1.4 2-3.2 2"
          className="menu-cerebrum-gyrus menu-cerebrum-r1"
          strokeWidth="1.7"
        />
        <path
          d="M12 14.5c1.5 0 2.6.7 2.6 1.7s-1.1 1.7-2.6 1.7"
          className="menu-cerebrum-gyrus menu-cerebrum-r2"
          strokeWidth="1.7"
        />
      </g>

      {/* Neural Synapse Nodes (Illuminate and pulse during cerebrum build-up) */}
      <circle cx="8.8" cy="10.5" r="1.3" className="menu-brain-synapse menu-brain-synapse-1" fill="#f59e0b" stroke="none" />
      <circle cx="15.2" cy="10.5" r="1.3" className="menu-brain-synapse menu-brain-synapse-2" fill="#f59e0b" stroke="none" />
      <circle cx="12" cy="12.5" r="1.4" className="menu-brain-synapse menu-brain-synapse-3" fill="#f59e0b" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 3. THE TICK - Clipboard Check drawing stroke-by-stroke with glowing board                      */
/* ============================================================================================== */
export function AnimatedClipboardCheckIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-test shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect x="4" y="4" width="16" height="17" rx="2" className="menu-tick-board" />
      <path d="M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1Z" className="menu-tick-clip" />
      {/* Checkmark that draws itself stroke by stroke */}
      <path d="M9 13.5l2 2 4.5-4.5" className="menu-tick-path" />
    </svg>
  );
}

/* ============================================================================================== */
/* 4. THE QUARTER TURN - Gear with 90° rotation and asymmetric glint tooth                        */
/* ============================================================================================== */
export function AnimatedGearIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-settings shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-gear-rotor">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        {/* Asymmetric glint tooth at 12 o'clock (shifts to 3 o'clock on 90° rotation) */}
        <circle cx="12" cy="2.5" r="1.5" className="menu-gear-glint" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 5. THE SWAP - Shuffle arrows that visibly trade places and cross over each other               */
/* ============================================================================================== */
export function AnimatedShuffleIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-shuffle shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Arrow 1: starts at y=15, curves up to y=9. Arrowhead at (21, 9) pointing right */}
      <g className="menu-shuffle-arrow-1">
        <path d="M3 15h4c1.5 0 2.8-.7 3.6-1.8l2.8-3.4c.8-1.1 2.1-1.8 3.6-1.8H21" />
        <polyline points="18 6 21 9 18 12" />
      </g>
      {/* Arrow 2: starts at y=9, curves down to y=15. Arrowhead at (21, 15) pointing right */}
      <g className="menu-shuffle-arrow-2">
        <path d="M3 9h4c1.5 0 2.8.7 3.6 1.8l2.8 3.4c.8 1.1 2.1 1.8 3.6 1.8H21" />
        <polyline points="18 12 21 15 18 18" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 6. THE PHASES - Theme Moon waxing with soft glow and twinkling sparkles                        */
/* ============================================================================================== */
export function AnimatedThemeIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-theme shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="7.5" className="menu-theme-wax-disc" />
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" className="menu-theme-moon" />
      <path d="M19 4v3m1.5-1.5h-3" className="menu-theme-star-1" strokeWidth="1.5" />
      <path d="M5 18v2m1-1H4" className="menu-theme-star-2" strokeWidth="1.5" />
    </svg>
  );
}

/* ============================================================================================== */
/* 7. THE OPEN DOOR - Home house with hinged swinging door and spilling warm light               */
/* ============================================================================================== */
export function AnimatedHomeIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-home shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" className="menu-home-frame" />
      <rect x="9" y="12" width="6" height="10" className="menu-home-light" />
      <rect x="9" y="12" width="6" height="10" className="menu-home-door" />
    </svg>
  );
}

/* ============================================================================================== */
/* 8. THE SLIDING BOOK - Bookshelf where the middle volume slides out and tilts                   */
/* ============================================================================================== */
export function AnimatedLibraryIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-library shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <line x1="3" y1="20" x2="21" y2="20" strokeWidth="2" />
      <rect x="4" y="6" width="4" height="14" rx="1" />
      <g className="menu-library-book-sliding">
        <rect x="10" y="5" width="4" height="15" rx="1" />
        <line x1="12" y1="8" x2="12" y2="17" strokeWidth="1.5" strokeDasharray="1 2" />
      </g>
      <path d="m16 6 3 14" strokeWidth="2" />
    </svg>
  );
}

/* ============================================================================================== */
/* 9. THE TOSS - Graduation cap tossed in celebration, tassel swinging wide                       */
/* ============================================================================================== */
export function AnimatedCapIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-learn shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-cap-rotor">
        <path d="M22 10v6M2 10l10-5 10 5-10 5z" className="menu-cap-board" />
        <path d="M6 12v5c0 2 3 3 6 3s6-1 6-3v-5" className="menu-cap-base" />
        <path d="M22 10v6" className="menu-cap-tassel" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 10. THE WIGGLE - Gamepad controller with tilting D-pad and depressing button                   */
/* ============================================================================================== */
export function AnimatedGamepadIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-gamepad shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M2 16l2-8a4 4 0 0 1 4-3h8a4 4 0 0 1 4 3l2 8a3 3 0 0 1-4 3l-2-2H8l-2 2a3 3 0 0 1-4-3Z" />
      <g className="menu-gamepad-dpad">
        <line x1="6" y1="12" x2="10" y2="12" strokeWidth="2.5" />
        <line x1="8" y1="10" x2="8" y2="14" strokeWidth="2.5" />
      </g>
      <circle cx="16" cy="12" r="1.5" className="menu-gamepad-btn-1" />
      <circle cx="19" cy="12" r="1.5" className="menu-gamepad-btn-2" />
    </svg>
  );
}

/* ============================================================================================== */
/* 11. THE BLOOM - Plus that rotates cleanly on interaction                                       */
/* ============================================================================================== */
export function AnimatedPlusIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-plus shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <line x1="5" y1="12" x2="19" y2="12" className="menu-plus-h" strokeDasharray="14" />
      <line x1="12" y1="5" x2="12" y2="19" className="menu-plus-v" strokeDasharray="14" />
    </svg>
  );
}

/* ============================================================================================== */
/* 12. THE WAVE - 3 Dots that bounce in sequence left-to-right (⋮ and …)                          */
/* ============================================================================================== */
export function AnimatedWaveIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-dots shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="5" cy="12" r="1.8" className="menu-wave-dot menu-wave-dot-1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.8" className="menu-wave-dot menu-wave-dot-2" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.8" className="menu-wave-dot menu-wave-dot-3" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 13. THE ZOOM - Magnifying glass smoothly zooming in into sharp focus                           */
/* ============================================================================================== */
export function AnimatedSearchIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-search shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-search-glass">
        <circle cx="11" cy="11" r="7" className="menu-search-lens" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" className="menu-search-handle" strokeWidth="2.2" />
        {/* Subtle focal reticle at center of lens that zooms into sharp focus */}
        <circle cx="11" cy="11" r="1.4" className="menu-search-reticle" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 14. THE CRACKLE - Lightning bolt energy pulse with jumping spark (20-Card Sprint)              */
/* ============================================================================================== */
export function AnimatedZapIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-zap shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" className="menu-zap-bolt" />
      <circle cx="11" cy="22" r="1.5" className="menu-zap-spark" fill="currentColor" />
    </svg>
  );
}

/* ============================================================================================== */
/* 15. THE FAN - Stacked deck layers spreading outward (Mixed Review, Combine)                    */
/* ============================================================================================== */
export function AnimatedLayersIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-layers shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <polygon points="12 2 2 7 12 12 22 7 12 2" className="menu-layers-top" />
      <path d="m2 12 10 5 10-5" className="menu-layers-mid" />
      <path d="m2 17 10 5 10-5" className="menu-layers-bot" />
    </svg>
  );
}

/* ============================================================================================== */
/* 16. THE FLARE - Flame flaring tall with rising ember particle (Warm-Up, Streak)                */
/* ============================================================================================== */
export function AnimatedFlameIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-flame shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path
        d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
        className="menu-flame-body"
      />
      <circle cx="12" cy="4" r="1.3" className="menu-flame-ember" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 17. THE IGNITION - Lightbulb unlit outline -> lit amber filament with warm halo                */
/* ============================================================================================== */
export function AnimatedLightbulbIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-lightbulb shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="9.5" r="7" className="menu-lightbulb-glow" />
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      {/* Muse-style cursive filament loop: invisible at rest, lights in warm amber on hover/active */}
      <path d="M10.5 14 C10.5 11 10 9 12 7.5 C13.8 6.5 14.5 9.5 12 10.5 C10.5 11.2 11.5 12.5 13.5 14" className="menu-lightbulb-filament" />
      <path d="M9 18h6" />
      <path d="M10 22h4" />
    </svg>
  );
}

/* ============================================================================================== */
/* 18. THE MEND - Arrow darts forward, tip blooms into check, hairline crack seals (Weak Spots)   */
/* ============================================================================================== */
export function AnimatedMendIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-mend shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M4 8l2.5 4-2.5 4" className="menu-mend-crack" strokeWidth="1.5" strokeDasharray="2 2" />
      <g className="menu-mend-arrow">
        <line x1="4" y1="12" x2="16" y2="12" />
        <polyline points="11 7 16 12 11 17" />
      </g>
      <polyline points="15 11 17.5 13.5 21.5 8" className="menu-mend-check" stroke="#10b981" strokeWidth="2.5" />
    </svg>
  );
}

/* ============================================================================================== */
/* 19. THE PAGE TURN - Calendar page peeling over to the next day (Set Date, Exam Countdown)      */
/* ============================================================================================== */
export function AnimatedCalendarIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-calendar shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <g className="menu-cal-page">
        <rect x="7" y="13" width="10" height="6" rx="1" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 20. THE LIFTOFF - Rocket lifts with bursting thruster flame (10-Card Sprint, Roadster)         */
/* ============================================================================================== */
export function AnimatedRocketIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-rocket shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-rocket-body">
        <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
        <circle cx="15" cy="9" r="1.3" fill="currentColor" stroke="none" />
      </g>
      <path d="M9 15l-3.5 3.5m1.5-4.5l-2.5 2.5m4-1l-2.5 2.5" className="menu-rocket-flame" stroke="#f97316" strokeWidth="2.5" />
      <circle cx="4.5" cy="19.5" r="1.5" className="menu-rocket-smoke" fill="rgba(249, 115, 22, 0.5)" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 21. THE SWEEP - Clock hand sweeping a quarter-turn (Due count, Scheduling)                     */
/* ============================================================================================== */
export function AnimatedClockIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-clock shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="6" x2="12" y2="12" strokeWidth="2" />
      <line x1="12" y1="12" x2="16.5" y2="12" className="menu-clock-hand" strokeWidth="2" />
    </svg>
  );
}

/* ============================================================================================== */
/* 22. THE TYPING - Keys depressing in sequential order (Type-In, Type Rush, Shortcuts)           */
/* ============================================================================================== */
export function AnimatedKeyboardIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-keyboard shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <line x1="6" y1="8" x2="6.01" y2="8" strokeWidth="2.5" className="menu-key menu-key-1" />
      <line x1="10" y1="8" x2="10.01" y2="8" strokeWidth="2.5" className="menu-key menu-key-2" />
      <line x1="14" y1="8" x2="14.01" y2="8" strokeWidth="2.5" className="menu-key menu-key-3" />
      <line x1="18" y1="8" x2="18.01" y2="8" strokeWidth="2.5" className="menu-key menu-key-4" />
      <line x1="7" y1="16" x2="17" y2="16" strokeWidth="2" className="menu-key menu-key-space" />
    </svg>
  );
}

/* ============================================================================================== */
/* 23. THE CLOUD - Clean empty cloud at rest that reveals sync pulse on interaction              */
/* ============================================================================================== */
export function AnimatedCloudIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-cloud shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* 1. Pure empty cloud outline at rest */}
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" className="menu-cloud-body" />
      {/* 2. Interaction sync arrow: hidden at rest, activates on hover/focus/tap */}
      <g className="menu-cloud-sync">
        <line x1="12" y1="14.5" x2="12" y2="9.5" strokeWidth="2" />
        <polyline points="9.5 12 12 9.5 14.5 12" strokeWidth="2" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 24. THE RING - Bell swinging with sound wave arcs (Alerts & Tools)                             */
/* ============================================================================================== */
export function AnimatedBellIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-bell shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-bell-rotor">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" className="menu-bell-body" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" className="menu-bell-clapper" />
      </g>
      <path d="M19 5a4 4 0 0 1 0 6" className="menu-bell-wave-r" strokeWidth="1.5" />
      <path d="M5 5a4 4 0 0 0 0 6" className="menu-bell-wave-l" strokeWidth="1.5" />
    </svg>
  );
}

/* ============================================================================================== */
/* 25. THE GAUGE - Needle sweeping up to high performance (Optimizer)                             */
/* ============================================================================================== */
export function AnimatedGaugeIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-gauge shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M12 14v-4m-7.07 7.07A10 10 0 1 1 19.07 17" />
      <circle cx="12" cy="14" r="1.5" fill="currentColor" />
      <line x1="12" y1="14" x2="16" y2="8" className="menu-gauge-needle" strokeWidth="2.2" />
    </svg>
  );
}

/* ============================================================================================== */
/* 26. THE SHUTTER - Aperture iris blinks with bright flash (Snapshots)                           */
/* ============================================================================================== */
export function AnimatedShutterIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-shutter shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m14.31 8 5.74 9.94M9.69 8h11.48M7.38 12l5.74-9.94M9.69 16 3.95 6.06M14.31 16H2.83m13.79-4-5.74 9.94" className="menu-shutter-iris" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="2" className="menu-shutter-flash" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 27. THE SYNC - Empty cloud outline at rest with interaction sync rotor loop                     */
/* ============================================================================================== */
export function AnimatedSyncIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-sync shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* 1. Pure empty cloud outline at rest */}
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" className="menu-sync-cloud-body" />
      {/* 2. Interaction sync rotor: hidden at rest, spins smoothly on interaction/sync */}
      <g className="menu-sync-cloud-rotor">
        <path d="M10.8 11.2a2.4 2.4 0 1 1 2.4 2.4" strokeWidth="1.8" />
        <polyline points="13.2 13.6 13.2 11.2 15.6 11.2" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 28. THE DROP - Arrow drops into tray beneath it (Export JSON Backup)                           */
/* ============================================================================================== */
export function AnimatedDownloadIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-download shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <g className="menu-download-arrow">
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 29. THE RISE - Arrow rises out of tray (Import Gemini CSV)                                     */
/* ============================================================================================== */
export function AnimatedUploadIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-upload shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <g className="menu-upload-arrow">
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 30. THE FOLD - Panel shutter folds inward (Collapse sidebar)                                   */
/* ============================================================================================== */
export function AnimatedPanelIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-panel shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" className="menu-panel-shutter" />
      <path d="m14 9-3 3 3 3" className="menu-panel-arrow" />
    </svg>
  );
}

/* ============================================================================================== */
/* 30B. THE UNFOLD - Panel shutter opens outward (Expand sidebar)                                 */
/* ============================================================================================== */
export function AnimatedPanelOpenIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-panel-open shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" className="menu-panel-open-shutter" />
      <path d="m14 9 3 3-3 3" className="menu-panel-open-arrow" />
    </svg>
  );
}

/* ============================================================================================== */
/* 31. THE SWAP - Reverse dual horizontal arrows trade vertical positions (⇄)                     */
/* ============================================================================================== */
export function AnimatedReverseIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-reverse shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Top arrow pointing right at y=8 */}
      <g className="menu-reverse-top">
        <path d="M4 8h16" />
        <polyline points="15 4 19 8 15 12" />
      </g>
      {/* Bottom arrow pointing left at y=16 */}
      <g className="menu-reverse-bot">
        <path d="M20 16H4" />
        <polyline points="9 12 5 16 9 20" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 31B. THE WATCH - Watch with smoothly ticking and rotating hands (Due / Watch)                  */
/* ============================================================================================== */
export function AnimatedWatchIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-watch shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Top watch strap */}
      <path d="M9 2h6v4H9z" strokeWidth="1.5" className="menu-watch-strap" />
      {/* Bottom watch strap */}
      <path d="M9 18h6v4H9z" strokeWidth="1.5" className="menu-watch-strap" />
      {/* Watch circular case / bezel */}
      <circle cx="12" cy="12" r="7" className="menu-watch-case" />
      {/* Watch side crown button */}
      <path d="M19 11v2" strokeWidth="2" className="menu-watch-crown" />
      {/* Watch hour hand (shorter) - pivot strictly fixed at (12, 12) */}
      <g className="menu-watch-hour" style={{ transformOrigin: '12px 12px', transformBox: 'view-box' }}>
        <circle cx="12" cy="12" r="6" fill="transparent" stroke="currentColor" strokeOpacity="0.001" strokeWidth="0.01" pointerEvents="none" />
        <line x1="12" y1="12" x2="12" y2="8.5" strokeWidth="2" strokeLinecap="round" />
      </g>
      {/* Watch minute hand (longer, rotates with time) - pivot strictly fixed at (12, 12) */}
      <g className="menu-watch-minute" style={{ transformOrigin: '12px 12px', transformBox: 'view-box' }}>
        <circle cx="12" cy="12" r="6" fill="transparent" stroke="currentColor" strokeOpacity="0.001" strokeWidth="0.01" pointerEvents="none" />
        <line x1="12" y1="12" x2="15.5" y2="12" strokeWidth="1.5" strokeLinecap="round" />
      </g>
      {/* Center pivot */}
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </svg>
  );
}

/* ============================================================================================== */
/* 31D. THE FALLING FIGURE - Human tumbling downward under gravity with wind streaks (Falling)    */
/* ============================================================================================== */
export function AnimatedFallingFigureIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-falling shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Upward rushing air speed streaks */}
      <g className="menu-falling-streaks" opacity="0.65">
        <line x1="5" y1="15" x2="5" y2="9" strokeWidth="1.5" className="menu-streak-1" />
        <line x1="19" y1="17" x2="19" y2="10" strokeWidth="1.5" className="menu-streak-2" />
        <line x1="12" y1="22" x2="12" y2="19" strokeWidth="1.5" className="menu-streak-3" />
      </g>
      {/* Skydiver figure tumbling downward under gravity */}
      <g className="menu-falling-person">
        <circle cx="12" cy="14" r="2.2" className="menu-falling-head" />
        <line x1="12" y1="11.8" x2="12" y2="6.5" className="menu-falling-torso" />
        <path d="M7 10.5 12 9.5 17 10.5" className="menu-falling-arms" strokeWidth="1.8" />
        <path d="M9.5 3 12 6.5 14.5 3" className="menu-falling-legs" strokeWidth="1.8" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 31C. THE MARATHON RUNNER - Runner striding forward continuously (Endless Mode)                 */
/* ============================================================================================== */
/**
 * Endless review: an infinity loop with a light that keeps tracing it. The trace runs while the
 * control is hovered/focused or switched on (aria-pressed / accent background) and rests otherwise.
 */
export function AnimatedInfinityIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  const d = 'M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-infinity shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      <path d={d} opacity="0.4" />
      <path d={d} pathLength={100} strokeDasharray="22 78" className="menu-infinity-trace" />
    </svg>
  );
}

export function AnimatedRunnerIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-runner shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Head */}
      <circle cx="15.5" cy="4.5" r="2" className="menu-runner-head" />
      {/* Torso & spine */}
      <path d="M13.5 7.5l-2.5 5.5l2 1" className="menu-runner-torso" />
      {/* Arms in running stride */}
      <path d="M10 8.5l3.5 1.5l2.5-1.5" className="menu-runner-arm-back" strokeWidth="1.75" />
      <path d="M13.5 8l-2.5 2.5l-3-1" className="menu-runner-arm-front" strokeWidth="2" />
      {/* Forward Leg */}
      <path d="M13 14l2 3.5l3-.5" className="menu-runner-leg-front" strokeWidth="2" />
      {/* Trailing Leg */}
      <path d="M11 13l-3.5 1.5l-1 4" className="menu-runner-leg-back" strokeWidth="1.75" />
      {/* Ground motion speed dashes */}
      <path d="M3 20h6" strokeWidth="1.5" strokeDasharray="3 3" className="menu-runner-ground" />
    </svg>
  );
}

/* ============================================================================================== */
/* 31D. THE MATCH SNAP - Two interlocking cards/puzzle tiles sliding together & matching (Match) */
/* ============================================================================================== */
export function AnimatedMatchIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-match shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Left card/puzzle half */}
      <path d="M4 4h6a2 2 0 0 1 2 2v2a1.5 1.5 0 0 0 0 3v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" className="menu-match-left" />
      {/* Right card/puzzle half with matching notch */}
      <path d="M20 9h-6a2 2 0 0 0-2 2v2a1.5 1.5 0 0 1 0 3v2a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2z" className="menu-match-right" />
      {/* Central connection spark / match pulse */}
      <circle cx="12" cy="12" r="1.5" className="menu-match-spark" fill="var(--accent, currentColor)" />
    </svg>
  );
}

/* ============================================================================================== */
/* 32. THE FLIP - Document card stack matching Muse reference (Deck cards, docs)                  */
/* ============================================================================================== */
export function AnimatedDocumentFlipIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-cards shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Back document sheet (offset behind) */}
      <rect x="4" y="3" width="13" height="17" rx="2.5" className="menu-doc-back" strokeWidth="1.6" opacity="0.6" />
      {/* Front document sheet with lines matching Muse */}
      <g className="menu-doc-flip-card">
        <rect x="7" y="5" width="13" height="17" rx="2.5" fill="var(--surface-base)" strokeWidth="2" />
        <line x1="10.5" y1="9.5" x2="16.5" y2="9.5" strokeWidth="1.8" />
        <line x1="10.5" y1="13" x2="14" y2="13" strokeWidth="1.8" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 33. THE SPROUT - Tiny green leaf sprout shoots up (New card breakdown)                         */
/* ============================================================================================== */
export function AnimatedSproutIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-sprout shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M4 20h16" strokeWidth="2" />
      <path d="M12 20V10c0-3 2-5 5-5m-5 5c0-3-2-5-5-5" className="menu-sprout-body" strokeWidth="2.2" />
    </svg>
  );
}

/* ============================================================================================== */
/* 34. THE PHONE - Smartphone with selfie camera punch-hole matching Muse reference (PWA, Install) */
/* ============================================================================================== */
export function AnimatedPhoneIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-phone shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect x="6" y="2.5" width="12" height="19" rx="3" strokeWidth="2" />
      <circle cx="9" cy="5.5" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 35. THE SPREADSHEET - 2x2 table grid matching original spreadsheet editor (Edit / Table2)      */
/* ============================================================================================== */
export function AnimatedSpreadsheetIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-edit menu-icon-table menu-icon-spreadsheet shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="2" className="menu-table-frame" />
      <line x1="3" y1="9" x2="21" y2="9" className="menu-table-row" strokeWidth="1.75" />
      <line x1="9" y1="3" x2="9" y2="21" className="menu-table-col" strokeWidth="1.75" />
      {/* 4 Interactive Changing Excel Cells */}
      <rect x="4.5" y="4.5" width="3" height="3" rx="0.5" className="menu-cell menu-cell-1" stroke="none" />
      <rect x="10.5" y="4.5" width="9" height="3" rx="0.5" className="menu-cell menu-cell-2" stroke="none" />
      <rect x="4.5" y="10.5" width="3" height="9" rx="0.5" className="menu-cell menu-cell-3" stroke="none" />
      <rect x="10.5" y="10.5" width="9" height="9" rx="0.5" className="menu-cell menu-cell-4" stroke="none" />
    </svg>
  );
}

/* ============================================================================================== */
/* 36. THE STROKE - Distinct pencil glyph drawing underline stroke                                */
/* ============================================================================================== */
export function AnimatedPencilIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-edit shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-pencil-body">
        <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
        <path d="m15 5 4 4" />
      </g>
      <path d="M2 22h6" className="menu-pencil-stroke" strokeWidth="2" strokeDasharray="6" strokeDashoffset="6" />
    </svg>
  );
}

/* ============================================================================================== */
/* 36. THE TWINKLE - 4-Point star sparkle rotating 20deg with secondary sparkles (OLED & Themes) */
/* ============================================================================================== */
export function AnimatedSparklesIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-sparkles shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-sparkle-star">
        <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
      </g>
      <path d="M5 3v4M3 5h4" strokeWidth="1.5" className="menu-sparkle-mini-1" />
      <path d="M19 17v4m-2-2h4" strokeWidth="1.5" className="menu-sparkle-mini-2" />
    </svg>
  );
}

/* ============================================================================================== */
/* 37. THE ARROW SHOT - Target concentric rings with arrow flying in & impact pulse (Bounce Match) */
/* ============================================================================================== */
export function AnimatedTargetIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-target shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-target-rings">
        <circle cx="12" cy="12" r="9" className="menu-target-ring-outer" />
        <circle cx="12" cy="12" r="5" className="menu-target-ring-mid" />
        <circle cx="12" cy="12" r="1.5" className="menu-target-bullseye" fill="currentColor" />
      </g>
      <g className="menu-target-arrow">
        <line x1="2" y1="12" x2="11.5" y2="12" strokeWidth="2" />
        <polyline points="8 9 11.5 12 8 15" strokeWidth="2" />
        <path d="M2 9.5l2.5 2.5L2 14.5" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 38. THE ARTIST'S PALETTE - Classic Palette with sweeping paintbrush & illuminating pigment dots*/
/* ============================================================================================== */
export function AnimatedPaletteIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-palette shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Classic Lucide Artist Palette Board outline with thumb hole */}
      <path
        d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"
        className="menu-palette-board"
      />
      {/* 4 Pigment Spots (illuminate in amber, rose, emerald, sky as paintbrush sweeps over them) */}
      <circle cx="8.5" cy="7.5" r="1.3" className="menu-palette-dot menu-palette-dot-1" fill="currentColor" />
      <circle cx="13.5" cy="6.5" r="1.3" className="menu-palette-dot menu-palette-dot-2" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r="1.3" className="menu-palette-dot menu-palette-dot-3" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r="1.3" className="menu-palette-dot menu-palette-dot-4" fill="currentColor" />
      {/* Miniature Paintbrush that sweeps and dips onto the colors */}
      <g className="menu-palette-brush" style={{ transformOrigin: '20px 4px' }}>
        <path d="M21 2.5 L17.5 6" strokeWidth="1.8" strokeLinecap="round" className="menu-brush-handle" />
        <path d="M17.5 6 L15.5 8 L14.5 7 L16.5 5 Z" fill="currentColor" strokeWidth="0.8" className="menu-brush-ferrule" />
        <path d="M14.5 7 L13 8.5 L14 9.5 Z" fill="var(--accent, currentColor)" stroke="none" className="menu-brush-tip" />
      </g>
    </svg>
  );
}

export const AnimatedPaintbrushIcon = AnimatedPaletteIcon;

/* ============================================================================================== */
/* 39. THE STEP OUT - Exit arrow stepping outward to the left (Review Exit)                       */
/* ============================================================================================== */
export function AnimatedExitIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-exit shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-exit-arrow">
        <line x1="19" y1="12" x2="5" y2="12" />
        <polyline points="12 19 5 12 12 5" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 40. THE RETICLE - 4 Corner brackets tightening inward (Review Focus Mode)                      */
/* ============================================================================================== */
export function AnimatedFocusIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-focus shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M15 3h6v6" className="menu-focus-tr" />
      <path d="M9 21H3v-6" className="menu-focus-bl" />
      <path d="M21 15v6h-6" className="menu-focus-br" />
      <path d="M3 9V3h6" className="menu-focus-tl" />
    </svg>
  );
}

/* ============================================================================================== */
/* 42. THE REVEAL EYE - Eyelid blinks open wide with dilating iris & specular glint               */
/* ============================================================================================== */
export function AnimatedEyeIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-eye shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" className="menu-eye-lid" />
      <circle cx="12" cy="12" r="2.8" className="menu-eye-pupil" />
      <circle cx="13.2" cy="10.8" r="0.85" fill="currentColor" stroke="none" className="menu-eye-glint" />
    </svg>
  );
}

/* ============================================================================================== */
/* 43. THE REWIND UNDO - Curved rewind arrow kicks counter-clockwise with crisp spring-back       */
/* ============================================================================================== */
export function AnimatedUndoIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-undo shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <g className="menu-undo-arc">
        <path d="M9 14 4 9l5-5" className="menu-undo-head" />
        <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
      </g>
    </svg>
  );
}

/* ============================================================================================== */
/* 44. THE SKIP DART - Play triangle darts forward into the pulsing stop bar                      */
/* ============================================================================================== */
export function AnimatedSkipIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-skip shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <polygon points="5 4 15 12 5 20 5 4" className="menu-skip-play" />
      <line x1="19" y1="5" x2="19" y2="19" className="menu-skip-bar" />
    </svg>
  );
}

/* ============================================================================================== */
/* 45. THE HEATMAP WAVE - 3x3 circular dot matrix lighting up in a diagonal cascade               */
/* ============================================================================================== */
export function AnimatedHeatmapGridIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      className={cx('menu-icon menu-icon-heatmap shrink-0', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="5.5" cy="5.5" r="2.1" className="hm-dot hm-d0" />
      <circle cx="12" cy="5.5" r="2.1" className="hm-dot hm-d1" />
      <circle cx="18.5" cy="5.5" r="2.1" className="hm-dot hm-d2" />
      <circle cx="5.5" cy="12" r="2.1" className="hm-dot hm-d1" />
      <circle cx="12" cy="12" r="2.1" className="hm-dot hm-d2" />
      <circle cx="18.5" cy="12" r="2.1" className="hm-dot hm-d3" />
      <circle cx="5.5" cy="18.5" r="2.1" className="hm-dot hm-d2" />
      <circle cx="12" cy="18.5" r="2.1" className="hm-dot hm-d3" />
      <circle cx="18.5" cy="18.5" r="2.1" className="hm-dot hm-d4" />
    </svg>
  );
}

/* ============================================================================================== */
/* 46. HOSPITAL ECG MONITOR - Dim baseline + glowing phosphor QRS heartbeat pulse sweep           */
/* ============================================================================================== */
export function AnimatedEcgPulseIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-ecg shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      <path d="M1.5 12h4.2l1.8-4.8 2.4 10.6 2.5-8.4 1.8 2.6h8.3" opacity="0.28" />
      <path d="M1.5 12h4.2l1.8-4.8 2.4 10.6 2.5-8.4 1.8 2.6h8.3" className="ecg-live-wave" />
      <circle cx="9.9" cy="17.8" r="1.4" fill="currentColor" stroke="none" className="ecg-blip" />
    </svg>
  );
}

/* ============================================================================================== */
/* 47. LIVE STOCK CHART - Staggered rising candles + upward ticker line + live peak beacon        */
/* ============================================================================================== */
export function AnimatedStockChartIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-stock shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      <line x1="5" y1="20" x2="5" y2="16" strokeWidth="2.4" className="stock-bar stock-bar-1" opacity="0.45" />
      <line x1="11.5" y1="20" x2="11.5" y2="13.5" strokeWidth="2.4" className="stock-bar stock-bar-2" opacity="0.6" />
      <line x1="18" y1="20" x2="18" y2="10.5" strokeWidth="2.4" className="stock-bar stock-bar-3" opacity="0.75" />
      <polyline points="3 14.5 8.5 11 12.5 13 20 5.5" className="stock-line" />
      <circle cx="20" cy="5.5" r="2" fill="currentColor" stroke="none" className="stock-beacon" />
    </svg>
  );
}

/* ============================================================================================== */
/* 48. BACKLOG BURN-DOWN - Descending slope sweeping down to zero with glowing clear-target dot   */
/* ============================================================================================== */
export function AnimatedBurnDownIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-burndown shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      <line x1="3" y1="19.5" x2="21" y2="19.5" opacity="0.35" strokeWidth="1.75" />
      <path d="M4 6.5 C9 6.8, 12 11.8, 19 17.8" className="burndown-slope" />
      <circle cx="19" cy="17.8" r="2.1" fill="currentColor" stroke="none" className="burndown-zero-dot" />
    </svg>
  );
}

/* ============================================================================================== */
/* 49. WEAK SPOT SONAR - Expanding radar ping ring + rotating lock-on reticle                     */
/* ============================================================================================== */
export function AnimatedWeakSpotIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-weakspot shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="8" className="weakspot-ping" opacity="0.35" />
      <g className="weakspot-reticle">
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
      </g>
      <circle cx="12" cy="12" r="3.2" className="weakspot-core" />
    </svg>
  );
}

/* ============================================================================================== */
/* 50. THE DEDUPE MERGE - Two overlapping cards slide together and unify with a crisp check       */
/* ============================================================================================== */
export function AnimatedDedupeIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-dedupe shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Back duplicate card that slides behind & merges into front card */}
      <rect x="4" y="4" width="12" height="12" rx="2.5" className="dedupe-card-back" opacity="0.55" />
      {/* Primary kept card */}
      <rect x="8" y="8" width="12" height="12" rx="2.5" fill="var(--surface-card, #181d27)" className="dedupe-card-front" />
      {/* Merge checkmark inside primary card */}
      <path d="M11.5 14.2l1.8 1.8 3.4-3.6" strokeWidth="1.9" className="dedupe-check" />
    </svg>
  );
}

/* ============================================================================================== */
/* 51. THE CHECKLIST CASCADE - Top ring ticks, strikes through row, and next item glides up      */
/* ============================================================================================== */
export function AnimatedTodoIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('menu-icon menu-icon-todo shrink-0 overflow-visible', className)}
      aria-hidden="true"
      {...props}
    >
      {/* Row 1: Ring + Tick + Text Line + Strike */}
      <g className="todo-row-1">
        <circle cx="6.2" cy="7" r="2.7" className="todo-ring-1" strokeWidth="1.8" />
        <path d="M5.1 7l.9.9 1.6-1.7" className="todo-check-1" strokeWidth="1.9" />
        <line x1="11.5" y1="7" x2="20" y2="7" className="todo-line-1" />
        <line x1="11.5" y1="7" x2="20" y2="7" className="todo-strike-1" strokeWidth="2.1" />
      </g>
      {/* Row 2: Glides up gently on hover */}
      <g className="todo-row-2">
        <circle cx="6.2" cy="12.5" r="2.1" opacity="0.7" strokeWidth="1.7" />
        <line x1="11.5" y1="12.5" x2="18.5" y2="12.5" opacity="0.85" />
      </g>
      {/* Row 3 */}
      <g className="todo-row-3">
        <circle cx="6.2" cy="17.8" r="2.1" opacity="0.45" strokeWidth="1.7" />
        <line x1="11.5" y1="17.8" x2="16.5" y2="17.8" opacity="0.55" />
      </g>
    </svg>
  );
}

/* 52. Trash (lid lifts on hover) */
export function AnimatedTrashIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-trash shrink-0', className)} aria-hidden="true" {...props}>
      <g className="trash-lid">
        <path d="M3 6h18" />
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      </g>
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <line x1="10" x2="10" y1="11" y2="17" />
      <line x1="14" x2="14" y1="11" y2="17" />
    </svg>
  );
}

/* 53. Repeat (smooth 180deg spin on hover) */
export function AnimatedRepeatIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-repeat shrink-0', className)} aria-hidden="true" {...props}>
      <g className="repeat-arrows">
        <path d="m17 2 4 4-4 4" />
        <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
        <path d="m7 22-4-4 4-4" />
        <path d="M21 13v1a4 4 0 0 1-4 4H3" />
      </g>
    </svg>
  );
}

/* 54. Tag / Label (gentle pendulum swing on hover) */
export function AnimatedTagIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-tag shrink-0', className)} aria-hidden="true" {...props}>
      <g className="tag-body">
        <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
        <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
      </g>
    </svg>
  );
}

/* 55. Sliders (knobs glide horizontally on hover) */
export function AnimatedSlidersIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-sliders shrink-0', className)} aria-hidden="true" {...props}>
      <line x1="21" x2="14" y1="4" y2="4" />
      <line x1="10" x2="3" y1="4" y2="4" />
      <line x1="21" x2="12" y1="12" y2="12" />
      <line x1="8" x2="3" y1="12" y2="12" />
      <line x1="21" x2="16" y1="20" y2="20" />
      <line x1="12" x2="3" y1="20" y2="20" />
      <line x1="14" x2="14" y1="2" y2="6" className="slider-knob-1" />
      <line x1="8" x2="8" y1="10" y2="14" className="slider-knob-2" />
      <line x1="16" x2="16" y1="18" y2="22" className="slider-knob-3" />
    </svg>
  );
}

/* 56. Quick Note (subtle lift & corner fold on hover) */
export function AnimatedNoteIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-note shrink-0', className)} aria-hidden="true" {...props}>
      <g className="note-sheet">
        <path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z" />
        <path d="M15 3v4a2 2 0 0 0 2 2h4" />
        <line x1="7" y1="13" x2="15" y2="13" className="note-line-1" />
        <line x1="7" y1="17" x2="12" y2="17" className="note-line-2" />
      </g>
    </svg>
  );
}

/* 57. Play (spring nudge right on hover) */
export function AnimatedPlayIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-play shrink-0', className)} aria-hidden="true" {...props}>
      <polygon points="6 3 20 12 6 21 6 3" className="play-triangle" />
    </svg>
  );
}

/* 58. Flag (gentle wave on hover) */
export function AnimatedFlagIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-flag shrink-0', className)} aria-hidden="true" {...props}>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" className="flag-cloth" />
      <line x1="4" x2="4" y1="22" y2="15" />
    </svg>
  );
}

/* 59. Subtask Tree (indented steps glide on hover) */
export function AnimatedSubtaskIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-subtask shrink-0', className)} aria-hidden="true" {...props}>
      <path d="M5 4v11a2 2 0 0 0 2 2h3" />
      <line x1="12" y1="9" x2="20" y2="9" className="subtask-line-1" />
      <line x1="12" y1="17" x2="20" y2="17" className="subtask-line-2" />
    </svg>
  );
}

/* 60. Chevron (gentle bounce on hover) */
export function AnimatedChevronIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx('menu-icon menu-icon-chevron shrink-0', className)} aria-hidden="true" {...props}>
      <path d="m6 9 6 6 6-6" className="chevron-path" />
    </svg>
  );
}

/* ============================================================================================== */
/* 41. Shared AnimatedMenuIcon factory - Dispatches each icon type to its dedicated living SVG    */
/* ============================================================================================== */
export function AnimatedMenuIcon({
  type = 'default',
  icon: IconComponent,
  className,
  children,
  style,
  ...props
}: AnimatedMenuIconProps) {
  const normType = type === 'settings' ? 'gear' : type;

  // Dispatch directly to dedicated living SVG components
  if (normType === 'folder') return <AnimatedFolderIcon className={className} style={style} />;
  if (normType === 'brain') return <AnimatedBrainIcon className={className} style={style} />;
  if (normType === 'test') return <AnimatedClipboardCheckIcon className={className} style={style} />;
  if (normType === 'gear') return <AnimatedGearIcon className={className} style={style} />;
  if (normType === 'shuffle') return <AnimatedShuffleIcon className={className} style={style} />;
  if (normType === 'reverse') return <AnimatedReverseIcon className={className} style={style} />;
  if (normType === 'target') return <AnimatedTargetIcon className={className} style={style} />;
  if (normType === 'paintbrush' || normType === 'palette') return <AnimatedPaletteIcon className={className} style={style} />;
  if (normType === 'falling') return <AnimatedFallingFigureIcon className={className} style={style} />;
  if (normType === 'exit' || normType === 'back') return <AnimatedExitIcon className={className} style={style} />;
  if (normType === 'focus') return <AnimatedFocusIcon className={className} style={style} />;
  if (normType === 'theme') return <AnimatedThemeIcon className={className} style={style} />;
  if (normType === 'sparkles') return <AnimatedSparklesIcon className={className} style={style} />;
  if (normType === 'edit' || normType === 'table' || normType === 'spreadsheet') return <AnimatedSpreadsheetIcon className={className} style={style} />;
  if (normType === 'pencil') return <AnimatedPencilIcon className={className} style={style} />;
  if (normType === 'home') return <AnimatedHomeIcon className={className} style={style} />;
  if (normType === 'library') return <AnimatedLibraryIcon className={className} style={style} />;
  if (normType === 'learn') return <AnimatedCapIcon className={className} style={style} />;
  if (normType === 'gamepad') return <AnimatedGamepadIcon className={className} style={style} />;
  if (normType === 'plus') return <AnimatedPlusIcon className={className} style={style} />;
  if (normType === 'dots') return <AnimatedWaveIcon className={className} style={style} />;
  if (normType === 'search') return <AnimatedSearchIcon className={className} style={style} />;
  if (normType === 'zap') return <AnimatedZapIcon className={className} style={style} />;
  if (normType === 'layers') return <AnimatedLayersIcon className={className} style={style} />;
  if (normType === 'flame') return <AnimatedFlameIcon className={className} style={style} />;
  if (normType === 'lightbulb') return <AnimatedLightbulbIcon className={className} style={style} />;
  if (normType === 'mend') return <AnimatedMendIcon className={className} style={style} />;
  if (normType === 'calendar') return <AnimatedCalendarIcon className={className} style={style} />;
  if (normType === 'rocket') return <AnimatedRocketIcon className={className} style={style} />;
  if (normType === 'clock') return <AnimatedClockIcon className={className} style={style} />;
  if (normType === 'keyboard') return <AnimatedKeyboardIcon className={className} style={style} />;
  if (normType === 'cloud') return <AnimatedCloudIcon className={className} style={style} />;
  if (normType === 'bell') return <AnimatedBellIcon className={className} style={style} />;
  if (normType === 'gauge') return <AnimatedGaugeIcon className={className} style={style} />;
  if (normType === 'shutter') return <AnimatedShutterIcon className={className} style={style} />;
  if (normType === 'sync') return <AnimatedSyncIcon className={className} style={style} />;
  if (normType === 'download') return <AnimatedDownloadIcon className={className} style={style} />;
  if (normType === 'upload') return <AnimatedUploadIcon className={className} style={style} />;
  if (normType === 'panel') return <AnimatedPanelIcon className={className} style={style} />;
  if (normType === 'panel-open') return <AnimatedPanelOpenIcon className={className} style={style} />;
  if (normType === 'cards' || normType === 'document' || normType === 'book') return <AnimatedDocumentFlipIcon className={className} style={style} />;
  if (normType === 'sprout') return <AnimatedSproutIcon className={className} style={style} />;
  if (normType === 'phone') return <AnimatedPhoneIcon className={className} style={style} />;
  if (normType === 'endless') return <AnimatedInfinityIcon className={className} style={style} />;
  if (normType === 'runner') return <AnimatedRunnerIcon className={className} style={style} />;
  if (normType === 'watch' || normType === 'due' || normType === 'check') return <AnimatedWatchIcon className={className} style={style} />;
  if (normType === 'match') return <AnimatedMatchIcon className={className} style={style} />;
  if (normType === 'eye') return <AnimatedEyeIcon className={className} style={style} />;
  if (normType === 'undo') return <AnimatedUndoIcon className={className} style={style} />;
  if (normType === 'skip') return <AnimatedSkipIcon className={className} style={style} />;
  if (normType === 'heatmap') return <AnimatedHeatmapGridIcon className={className} style={style} />;
  if (normType === 'ecg') return <AnimatedEcgPulseIcon className={className} style={style} />;
  if (normType === 'stock') return <AnimatedStockChartIcon className={className} style={style} />;
  if (normType === 'burndown') return <AnimatedBurnDownIcon className={className} style={style} />;
  if (normType === 'weakspot') return <AnimatedWeakSpotIcon className={className} style={style} />;
  if (normType === 'dedupe') return <AnimatedDedupeIcon className={className} style={style} />;
  if (normType === 'todo') return <AnimatedTodoIcon className={className} style={style} />;
  if (normType === 'trash') return <AnimatedTrashIcon className={className} style={style} />;
  if (normType === 'repeat') return <AnimatedRepeatIcon className={className} style={style} />;
  if (normType === 'tag') return <AnimatedTagIcon className={className} style={style} />;
  if (normType === 'sliders') return <AnimatedSlidersIcon className={className} style={style} />;
  if (normType === 'note') return <AnimatedNoteIcon className={className} style={style} />;
  if (normType === 'play') return <AnimatedPlayIcon className={className} style={style} />;
  if (normType === 'flag') return <AnimatedFlagIcon className={className} style={style} />;
  if (normType === 'subtask') return <AnimatedSubtaskIcon className={className} style={style} />;
  if (normType === 'chevron') return <AnimatedChevronIcon className={className} style={style} />;

  if (IconComponent) {
    return (
      <IconComponent
        className={cx('menu-icon', `menu-icon-${normType}`, className)}
        style={style}
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className={cx('menu-icon', `menu-icon-${normType}`, className)}
      style={style}
      {...props}
    >
      {children}
    </span>
  );
}

/* ============================================================================================== */
/* Count Badge Pop Hook & Component (Triggers only when count changes, never on page load)        */
/* ============================================================================================== */
export function useCountPop(count: number): string {
  const isFirstMount = useRef(true);
  const prevCount = useRef(count);
  const [popping, setPopping] = useState(false);

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      prevCount.current = count;
      return;
    }
    if (prevCount.current !== count) {
      prevCount.current = count;
      setPopping(true);
      const timer = setTimeout(() => setPopping(false), 220);
      return () => clearTimeout(timer);
    }
  }, [count]);

  return popping ? 'badge-count-pop' : '';
}

export function AnimatedCountBadge({
  count,
  className,
  children,
}: {
  count: number;
  className?: string;
  children?: React.ReactNode;
}) {
  const popClass = useCountPop(count);
  return (
    <span className={cx('menu-badge inline-flex items-center justify-center tabular-nums transition-transform', popClass, className)}>
      {children !== undefined ? children : count}
    </span>
  );
}
