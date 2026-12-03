# SlopNotes Browser Parity & Multi-PDF Suite (`slopnotes_app/tool/e2e_parity`)

Automated Playwright browser verification harness comparing the authoritative live React website (`https://slopnotes.pages.dev/`) against locally built Flutter Web (`slopnotes_app/build/web/`) across desktop, tablet, and phone viewports plus all 4 real-world Downloads PDFs.

## Prerequisites

Already available in the workspace Python environment (`Python 3.13+`):
- `playwright` (with Chromium or Google Chrome)
- `pillow`
- `numpy`
- `pypdf`

No `skimage` or `fitz` (PyMuPDF) dependencies are required; SSIM, MAE, RMSE, and pixel-diff heatmaps are computed in pure `numpy` + `PIL`, and exported PDFs are validated via `pypdf.PdfReader`.

## Quick Start

```powershell
# 1. Live dry-run against https://slopnotes.pages.dev/
python slopnotes_app/tool/e2e_parity/run_parity.py --target=live

# 2. Full side-by-side parity (after `flutter build web --release`)
python slopnotes_app/tool/e2e_parity/run_parity.py --target=both

# 3. Single viewport or scenario subset
python slopnotes_app/tool/e2e_parity/run_parity.py --target=flutter --viewport=ipad-portrait --scenario=responsive
```

## CLI Options

| Flag | Default | Description |
|---|---|---|
| `--target` | `both` | `live`, `flutter`, or `both` |
| `--build-dir` | `slopnotes_app/build/web` | Flutter Web output directory served by `server.py` |
| `--out-dir` | `%TEMP%\slopnotes_e2e_parity` | Destination for screenshots, `side_by_side/`, `downloads/`, `parity_report.{json,md}` |
| `--pdfs-dir` | `%USERPROFILE%\Downloads` | Folder containing the 4 real-world PDF printouts |
| `--browser` | `chromium` | `chromium` (Playwright bundled) or `chrome` (`C:\Program Files\Google\Chrome\Application\chrome.exe`) |
| `--viewport` | `all` | `all`, `desktop` (`1440x900`), `ipad-landscape` (`1024x768`), `ipad-portrait` (`768x1024`), `phone` (`390x844`) |
| `--scenario` | *(none)* | Comma-separated substring filter (`dashboard_theme`, `command_palette`, `notebooks_library`, `editor_tools`, `page_studio_drawer`, `multi_pdf`, `responsive`) |
| `--headless` / `--headed` | `--headless` | Run headless or visible browser window |

## Local Server & Cache Isolation (`server.py`)

`server.py` runs `ThreadingHTTPServer(("127.0.0.1", 0), NoCacheWebHandler)` with:
- `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`, `Pragma: no-cache`, `Expires: 0`
- Explicit `.wasm -> application/wasm`, `.mjs/.js -> application/javascript`, `.json -> application/json` MIME mappings
- Context isolation via Playwright `service_workers="block"`, `accept_downloads=True`, `device_scale_factor=2`, and `has_touch=True` for `ipad-landscape`, `ipad-portrait`, and `phone` (`has_touch=False` for `desktop`).

## `Semantics(identifier: ...)` Contract for M1–M4 / M5

`FlutterDriver` activates CanvasKit accessibility via `flt-semantics-placeholder` and locates controls using `[flt-semantics-identifier="..."]` first, falling back to accessible `role`, `aria-label`, and visible text. Adding the following `Semantics(identifier: ...)` wrappers in M1–M4 makes side-by-side `--target=both` runs deterministic:

| Area | Semantic Identifier (`Semantics(identifier: ...)`) |
|---|---|
| Theme Picker | `btn-toggle-appearance`, `notes-theme-mode-{system,dark,...}`, `notes-theme-preset-{terracotta,emerald,...}`, `notes-font-mode-{sans,brutalist-mono,...}` |
| Dashboard & Settings | `dashboard-view`, `btn-dashboard-utilities`, `dashboard-utilities-popover`, `btn-dashboard-settings`, `notes-settings-modal`, `settings-app-version`, `settings-worker-version`, `btn-dashboard-search`, `btn-new-notebook-open`, `btn-create-notebook-submit`, `dashboard-summary-line`, `btn-dashboard-list-view`, `btn-dashboard-grid-view`, `notebook-card-<id>` |
| Library | `btn-open-library`, `library-view`, `library-tab-{all,favourites,templates,trash}` (`Semantics(selected: isActive)`), `recycle-bin-view`, `template-card-<id>`, `btn-back-to-notebooks` |
| Command Palette | `command-palette-shortcuts-toggle` |
| Editor Tools, Shapes & Ruler | `continuous-page-stage` (expose active ruling/tone in `Semantics(value: ...)`), `tool-{pan,pen,highlighter,eraser,lasso-freeform,text}`, `thickness-control`, `tool-shapes`, `shapes-accounting-popover`, `insert-accounting-t-keyboard`, `accounting-shape-<id>`, `tool-ruler`, `canvas-ruler`, `btn-undo`, `btn-redo`, `lasso-action-bar` |
| Editor Menus, Studio & PDF Printout Tiles | `btn-editor-insert-menu`, `editor-insert-popover`, `btn-insert-pdf`, `btn-editor-studio-menu`, `editor-studio-popover`, `ruling-{blank,grid,lined,dotted}` (`Semantics(selected: isActive)`), `paper-tone-{ivory,cream,sage,obsidian}` (`Semantics(selected: isActive)`), `btn-editor-more-menu`, `editor-more-popover`, `btn-pages-drawer`, `sidebar-add-page`, `btn-contents-outline`, `contents-outline-drawer`, `outline-counts`, `outline-entry-<idx>`, `editor-search-input`, `editor-search-count`, `btn-editor-search`, `btn-editor-share`, `share-download-pdf`, `btn-zoom-in`, `btn-zoom-reset`, `btn-page-indicator`, `btn-editor-back`, `pdf-page-tile-<N>` (0-indexed: `pdf-page-tile-0`, `pdf-page-tile-1`, ... wrapped with `Semantics(container: true, explicitChildNodes: true, identifier: 'pdf-page-tile-$index')` sized strictly to each rendered printout tile's layout box, never the full viewport stage) |
