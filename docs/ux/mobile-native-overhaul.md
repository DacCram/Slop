# Mobile Native UX & Ergonomics Overhaul

## Status Section
- **Phase 1: iOS Safe-Area Status Bar Overlap, Mobile Search Bar & BottomNav**: Completed (commit `fd8a016`)
- **Phase 2: Casual Mode & SRS Mobile Card Cutoff, Pagination Overflow & Fast-Swipe Scrollbars**: Completed (commit `50fd846`)
- **Phase 3: Mobile Home & Library Ergonomics Overhaul**: Completed (commit `d59991f`)
- **Phase 4: Mobile Touch Performance & Viewport Audit**: Completed (commit 4)
- **Phase 5: Verify, Build & Deploy Live**: In Progress

---

## Overview
This document tracks the end-to-end native-grade mobile PWA overhaul inspired by Mochi, AnkiMobile, and Linear Mobile:
- Zero horizontal overflow (`overflow-x: hidden`).
- Proper iOS status bar & Dynamic Island `env(safe-area-inset-top)` clearance.
- Thumb-friendly bottom navigation with un-obscured badge positioning.
- Dedicated full-width mobile search and mobile glass top bar.
- Casual Mode & SRS card centering at 390px with overflow-contained dot pagination.
- 60fps lag-free mobile swipe gestures with no flickering browser scrollbars.
- Zero em dashes in any UI copy.
