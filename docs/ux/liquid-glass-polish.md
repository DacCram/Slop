# Liquid Glass Polish & Contrast Resolution

## Session Status
- **Current Phase**: Phase 3 - Modal, Scrollbar & Copy Polish
- **Active Focus**: Custom scrollbars, backup schedule radio indicator consistency, em dash elimination
- **Completed Items**:
  - Baseline test verification (59 test files, 685 tests passed, TypeScript clean)
  - [x] 1. Fix P0 white-on-white accent contrast bugs:
    - AccountModal: Drive backup & custom client id buttons updated with `text-[var(--accent-foreground)]`
    - Modal: Header icon badge given translucent dark glass (`rgba(255, 255, 255, 0.07)`), 1px specular border (`rgba(255, 255, 255, 0.14)`), crisp white/accent icon stroke
    - MatchMode: Hero icon square styled as frosted Liquid Glass squircle (`.frosted-glass-squircle`)
    - Global Accent Contrast: `--accent-foreground: #0a0c10` on dark Liquid Glass White (19.8:1 contrast), `--accent-fg` & `--on-accent` aliases, all theme presets guaranteed >= 7:1 contrast
    - DropOverlay, ImportModal, TopNav, BottomNav icon badges updated with `--accent-foreground`
    - Automated test `tests/design/accent-contrast.test.ts` added and passing
  - [x] 2. Upgrade global surface tokens to Apple Liquid Glass (`src/index.css` & `docs/ux/tokens.css`):
    - Dark mode cards and panels (`.panel`, `.glass-panel`, `.glass-surface`):
      - Surface background: `linear-gradient(180deg, rgba(30, 34, 43, 0.72) 0%, rgba(19, 22, 28, 0.82) 100%)` with `backdrop-filter: blur(16px) saturate(140%)`
      - Border & Specular edge: `border: 1px solid rgba(255, 255, 255, 0.08)` and `box-shadow: inset 0 1px 0 0 rgba(255, 255, 255, 0.14), 0 8px 24px -4px rgba(0, 0, 0, 0.35)`
      - Interactive hover: `border-color: rgba(255, 255, 255, 0.16)`, `box-shadow: inset 0 1px 0 0 rgba(255, 255, 255, 0.22), 0 12px 32px -6px rgba(0, 0, 0, 0.45)`
    - Modals, CommandPalette, and TopNav popover containers upgraded with dark liquid glass gradients, 1px specular highlight lines, and deep ambient shadows
    - Automated test `tests/design/liquid-glass-surfaces.test.ts` added and passing
- **Pending Items**:
  - [ ] 3. Modal, scrollbar & copy polish (custom scrollbars, radio consistency, em dash elimination)
  - [ ] 4. Verification with full tests, typecheck, and perf baseline check
