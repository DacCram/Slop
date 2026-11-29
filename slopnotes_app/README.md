# SlopNotes — PDF ink spike (Phase 1)

iPad-only Flutter spike for writing vector ink on top of a real PDF render.

This is a separate app under `slopnotes_app/`. It does not modify or replace the
existing web app.

## What it does

- Opens a PDF chosen on device through the Files picker.
- Renders pages with Core Graphics through `pdfx` (a real PDF rasterizer, not a
  web view or screenshot).
- Keeps only the visible pages plus one page of lookahead mounted; distant page
  rasters are disposed.
- Draws only for Apple Pencil (`stylus` / `invertedStylus`) pointers. Finger and
  palm touches pan and pinch, and can never create ink.
- Stores every ink point as a fraction of the PDF page width and height, never
  in screen coordinates.
- Pinches around the focal point, up to 4×. The document zooms; the top and
  bottom chrome stay fixed.
- Applies Pencil pressure and tilt to stroke width where Flutter exposes them.
- Saves a local JSON snapshot after every stroke, erase, and clear, through an
  atomic temp-file rename. The top bar shows `Saving…` / `Saved HH:MM:SS` /
  `Save failed · retry`.
- Reopens the last document and its ink on launch.
- Shows the build number and commit SHA in the top bar.

## Build locally (macOS)

```bash
cd slopnotes_app
flutter pub get
flutter analyze
flutter test
flutter build ios --release --no-codesign \
  --build-name 0.1.0 \
  --build-number 1 \
  --dart-define=BUILD_NUMBER=1 \
  --dart-define=BUILD_SHA=local
```

## CI artifact

`.github/workflows/flutter-spike-ipa.yml` runs on pushes to
`spike/flutter-ink-pdf`. It builds with `flutter build ios --release
--no-codesign` on `macos-latest`, packages `Payload/Runner.app` into
`SlopNotesSpike-unsigned-<run>.ipa`, and uploads:

- `slopnotes-spike-unsigned-ipa-<run>`

The IPA is unsigned. SideStore signs it on the iPad with the user's own
certificate. No paid Apple Developer account, TestFlight, or provisioning
profile is involved.

## Real-iPad pass gate (still required)

CI green, unit tests, and a simulator run do **not** prove the spike works.
The pass gate is a real iPad with an Apple Pencil:

- [ ] 30-minute continuous writing session with no crash, hang, or lost stroke.
- [ ] Write, pinch to 4×, pan, and write again: new ink lands under the Pencil
      tip, and old ink stays glued to the same printed content.
- [ ] Two-finger pinch zooms only the page; the top and bottom chrome do not
      move or scale.
- [ ] Fingers and palms can scroll the page while a Pencil stroke is not active,
      and never leave ink.
- [ ] Scrolling feels responsive on the AC116 and AC113 documents (fast flicks,
      no blank-page flashes beyond the one-page lookahead).
- [ ] Force-quit the app, reopen: the last PDF and all ink are still there, and
      the saved indicator reflects the restored state.
- [ ] Eraser removes whole strokes, clear page removes only that page, and both
      survive a reopen.

## Known limits (deliberate for Phase 1)

- No undo/redo, selection, highlighter, or PDF annotation embedding. Ink lives
  in a sidecar `ink.json`; the PDF file is never rewritten.
- Palm rejection is pointer-kind based. A resting palm can scroll the page, but
  it cannot draw.
- Page rasters are capped at 2200 px wide, so maximum zoom is softer than print.
  Ink itself remains vector and resolution-independent.
- Page navigation is by scrolling; there is no thumbnail rail or page-number
  jump.
- iPad only (`TARGETED_DEVICE_FAMILY = 2`), bundle id `com.slopnotes.spike`.

## PC web (Flutter Web)

Build and serve the same app on a PC:

```bash
cd slopnotes_app
flutter build web --release
python -m http.server 8080 --directory build/web
# open http://localhost:8080
```

The live PC build is deployed as a separate Cloudflare Workers static site at
`https://slopnotes-app.recall-flashcards.workers.dev`. It is deliberately not
the legacy website (`https://slopnotes.pages.dev`).

To redeploy from the repository root:

```bash
npx wrangler deploy -c wrangler.slopnotes-web.toml
```

Web storage keeps Flutter data in a dedicated `slopnotes_flutter_v1:`
`localStorage` namespace and a dedicated `slopnotes-flutter-blobs-v1` IndexedDB
database. The legacy website's `slopnotes-idb-v1` database is never opened,
cleared, or migrated implicitly — use the app's **Migrate / Connect** wizard to
copy data deliberately. Large PDFs are cached in IndexedDB, so a PC stays
usable offline after the first load. `web/sw.js` caches the app shell; bump
`SHELL_VERSION` in that file on each deploy.

### PC keyboard & pointer shortcuts

| Input | Action |
| --- | --- |
| `Ctrl` + wheel | Zoom around the pointer |
| `Space` + drag or middle-mouse drag | Pan the continuous canvas |
| `Ctrl` + `Z` / `Ctrl` + `Y` | Undo / redo |
| `1`–`6` | Select drawing tools |
| `Ctrl`/`⌘` + `K` or `F` | Open the command palette |
| `Ctrl`/`⌘` + `N` | Create a quick note from anywhere |
| `Esc` | Close the active modal / drawer |

## Final device & PC gate (not yet performed)

Code, analyzer, tests and web builds are **not** a device pass. Before calling
this port complete, verify on a real iPad (SideStore `com.slopnotes.spike`) and
on a real PC browser:

1. Open AC113, AC116 and Law from a migrated backup — no blank editor.
2. Write continuously for 30 minutes with zero blank editors and zero lost edits.
3. Check two-way sync between iPad and PC.
4. Reopen notebooks/pages at their last-viewed position and viewport.
5. Compare screenshots with the old website for liquid-glass/circle parity.
