# Liquid Glass Polish & Contrast Resolution

## Session Status
- **Current Phase**: Phase 2 - Apple Liquid Glass Surface Tokens & Specular Edges
- **Active Focus**: Refine global card, popover, and modal surfaces in CSS with specular highlights
- **Completed Items**:
  - Baseline test verification (59 test files, 685 tests passed, TypeScript clean)
  - [x] 1. Fix P0 white-on-white accent contrast bugs:
    - AccountModal: Drive backup & custom client id buttons updated with `text-[var(--accent-foreground)]`
    - Modal: Header icon badge given translucent dark glass (`rgba(255, 255, 255, 0.07)`), 1px specular border (`rgba(255, 255, 255, 0.14)`), crisp white/accent icon stroke
    - MatchMode: Hero icon square styled as frosted Liquid Glass squircle (`.frosted-glass-squircle`)
    - Global Accent Contrast: `--accent-foreground: #0a0c10` on dark Liquid Glass White (19.8:1 contrast), `--accent-fg` & `--on-accent` aliases, all theme presets guaranteed >= 7:1 contrast
    - DropOverlay, ImportModal, TopNav, BottomNav icon badges updated with `--accent-foreground`
    - Automated test `tests/design/accent-contrast.test.ts` added and passing
- **Pending Items**:
  - [ ] 2. Upgrade global surface tokens to Apple Liquid Glass (`src/index.css`)
  - [ ] 3. Modal, scrollbar & copy polish (custom scrollbars, radio consistency, em dash elimination)
  - [ ] 4. Verification with full tests, typecheck, and perf baseline check
