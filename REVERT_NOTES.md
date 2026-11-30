# Slopnotes original-site revert notes

## Safety

- Backup branch: `backup/original-site-before-revert-2026-11-28`
- Backup tag: `backup/original-site-before-revert-2026-11-28`
- Backup commit: `d6dac566fba51aa24d88b5989309cd9c2dafee22`
- Verified on origin: both `refs/heads/backup/original-site-before-revert-2026-11-28` and `refs/tags/backup/original-site-before-revert-2026-11-28` point to the backup commit.
- The backup branch/tag are never modified by this revert.
- No user data was deleted and no sync/storage format was changed by this revert.

## Revert point

- Cutoff requested: **2026-11-26 23:59 Europe/London** (GMT, `2026-11-26T23:59:00Z`).
- Git history does **not** contain the day-by-day Slopnotes website changes. The latest commit at or before the cutoff is `54083f2` (12 Nov 2026), and the Slopnotes source entered git in a single import on 28 Nov 2026. Reflog contains no 26 Nov website snapshot. No commit is therefore claimed as the revert point.
- Closest recoverable deployment used instead: Cloudflare Pages deployment **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`**, preview `https://fe84cbf5.slopnotes.pages.dev`, created **`2026-11-26T19:43:57.604438Z`** (19:43 Europe/London), production, branch `main`, `commit_dirty: true` with unrelated base commit `54083f2`.
- App version string in that deployment bundle: **`2.4.0-261126.mmg9`**. The next Pages deployment was `2026-11-27T00:33:13Z`, after the cutoff.
- The stable deployment bundle is retained locally at `C:\Users\pande\AppData\Local\Temp\opencode\stable-site\index-Bzk-WApR.js` for evidence. It is not part of the repository.
- Because there is no source map (`sourcemap: false`), exact pre-cutoff source semantics were reconstructed from the minified bundle and file timestamps. No source file is claimed to be byte-identical to a missing 26 Nov commit.

## Commits reverted

No git commits can be named for the website change set because those changes were never committed to git. The revert is reconstructive, using the 26 Nov deployment bundle as the behavioural reference and current file timestamps to identify post-cutoff edits.

Revert commits created on `fix/original-site-revert`:

- `2bd1ef6` — restore pre-cutoff ink engine: pressure curve, smoothing constants, pen/pencil radius and taper, outline tangents, eraser radii, backing-scale cap, highlighter ribbon renderer, and matching tests.
- `4bc3572` — restore pre-cutoff viewport/pinch behaviour: remove the global gesture/wheel/touch lock and editor pinning, and restore the original viewport meta tag.
- `2e3cc6f` — restore pre-cutoff canvas input and rendering: document gesture listeners, stage-owned touch/pinch, direct printout rendering, stable zoom/commit/backing-scale behaviour; remove engine overrides, debug overlay, tile cache, spatial index, overscan and idle tile preload.
- `e252f75` — align canvas tests with the pre-cutoff pointer/gesture/printout semantics.
- `33fe6fe` — remove post-cutoff `touchAction`/`overscrollBehavior` locks from printout tiles, annotation layers and the stage world; the root stage touch lock remains as in the stable bundle.

## Commits kept

- The backup commit `d6dac56` and all earlier history remain unchanged.
- No post-cutoff git commit was reverted wholesale. The working tree changes were edited file-by-file: frontend/visual changes were kept, behaviour changes were restored.
- Post-cutoff **frontend/visual** work is kept: dashboard and library chrome, editor chrome, labels, colours, liquid-glass styling, todo glass cards, icons and visual polish.
- Unrelated safety/data work is kept: Contents fixes, imports, migration, backups, to-dos, sync format compatibility and data-safety changes.
- Specifically kept: `src/notes/sync/notesSyncAdapter.ts`, `src/notes/sync/blobSync.ts`, `src/notes/sync/slopcardsTasks.ts`, `src/notes/docs/pdfDocument.ts`, `src/notes/docs/pdfTaskWorkerClient.ts`, `src/notes/workers/pdfTaskWorker.ts`, and the native PencilKit bridge (it is a no-op on web when the plugin is unavailable).
- The Flutter app was not modified. Pre-existing uncommitted Flutter changes in the working tree were left untouched and excluded from every revert commit.
- Pre-existing uncommitted changes to `package.json`, `worker-notes/auth.ts`, `worker-notes/schema.sql`, `src/notes/worker.test.ts` and `scripts/generate-notes-snapshot-fixture.mts` were left untouched and excluded from every revert commit.

## Files/behaviour restored to the 26 Nov deployment

- `notes-web/index.html` — viewport meta restored to `width=device-width, initial-scale=1.0, viewport-fit=cover`.
- `src/notes/main.tsx` — removed global `gesturestart`/`gesturechange`/`gestureend`/`wheel`/`touchmove` capture locking and `keepEditorPinned`.
- `src/notes/ink/filter.ts` — stable pressure handling and smoothing constants.
- `src/notes/ink/geometry.ts` — stable pen/pencil radius, taper, outline tangents, eraser radii and backing-scale cap.
- `src/notes/ink/renderer.ts` — stable highlighter ribbon renderer.
- `src/notes/ink/inkEngine.test.ts` — expectations updated to the restored engine behaviour.
- `src/notes/canvas/ContinuousPageStage.tsx` — stable input, pinch, pointer cancellation, eraser, lasso, text-layer, viewport commit, DPR/area budget and direct `renderPage` behaviour; no engine overrides, debug overlay, spatial index, overscan or idle tile preload; no extra touch locks on printout tiles/annotation layers/stage world.
- `src/notes/canvas/pinchZoomAndPrintout.test.tsx` and `src/notes/canvas/stabilityAndPerformance.test.tsx` — tests now assert the restored stable behaviour, including direct `TouchEvent` pinch, Safari `GestureEvent`, ctrl+wheel, pointer/pen input, eraser and viewport limits.

## Verification

Final gate run against the exact tree deployed (`33fe6fe`, with no subsequent source edits):

- `npm run typecheck` — passed.
- `npm run test:notes` — passed: 23 files, 114 tests.
- `npm run build:notes` — passed.
- `npm run test:notes` emits jsdom's harmless `HTMLCanvasElement.prototype.getContext` "Not implemented" stderr line; the suite still passes.

Local Chrome/Playwright UI suite — all 15 checks passed with no page errors:

1. Dashboard loads with `width=device-width, initial-scale=1.0, viewport-fit=cover`.
2. Library opens and creates a notebook (1 notebook / 1 section / 1 page).
3. Editor opens from the notebook card at zoom 1.00.
4. Pen pointer creates ink with varying pressure (0.41–0.70).
5. Stroke eraser removes ink (1 stroke to 0).
6. Freeform lasso selects and deletes ink.
7. Text box inserts and accepts typed text.
8. Zoom buttons and ctrl+wheel change zoom within limits.
9. Two-finger pinch changes zoom (1.00 to 2.50) under CDP touch emulation.
10. AC113, AC116 and Law PDF printouts insert.
11. DOCX, PPTX and XLSX printouts insert.
12. Contents header count matches DOM entries, and adding a bookmark increments both.
13. Page PDF export downloads a valid `%PDF` file.
14. Page PNG export downloads a valid PNG file.
15. Local backup export and restore preserve notebook/page counts.

Caveat: pinch was verified with Chrome DevTools Protocol touch emulation in headless Chrome. This confirms the restored stage touch handler, but it is **not** a real iPad Pencil or physical trackpad pinch test. The native PencilKit bridge is a no-op on web when the plugin is unavailable and was not validated on device.

The temporary Playwright scripts were removed after verification and are not part of any commit.

## Deployment

- Deployed with `npm run deploy:notes:pages` (`npm run build:notes` then `npx wrangler pages deploy dist-notes --project-name slopnotes --branch main`).
- Only the original Slopnotes Pages project was deployed. No Workers deploy and no Flutter code were included.
- Production URL: `https://slopnotes.pages.dev/`
- Deployment ID: `9ad4bc4e-7477-42eb-9582-4c7f749c35eb`
- Deployment URL: `https://9ad4bc4e.slopnotes.pages.dev`
- Branch/environment/source: `main` / Production / `33fe6fe`.
- Entry asset: `assets/index-Bna_zLFN.js`.
- Version string verified from the live asset: **`2.4.0-261129.rw2t`**.
- Live HTML viewport meta rechecked after deployment: `width=device-width, initial-scale=1.0, viewport-fit=cover`.
- This deployment was the production alias until `2026-11-29T03:38:27Z`, when the alias was rolled back to `fe84cbf5-e3fb-4631-9323-41c48d46ddec` as documented below. It remains available as the immediate undo target.
- Previous production deployment was `7ab43663-eb84-4fe6-ae68-486b063773a7` (`https://7ab43663.slopnotes.pages.dev`); it remains available as a rollback target.
- The 26 Nov stable deployment `fe84cbf5-e3fb-4631-9323-41c48d46ddec` remains available at `https://fe84cbf5.slopnotes.pages.dev` as the behavioural reference.

No known functional issues remain from this revert. The limitations are the missing 26 Nov source snapshot/no source map and the hardware caveat above.

## Production alias rollback to the 26 Nov deployment (29 Nov 2026)

- Rollback time: **`2026-11-29T03:38:27.5382725Z`**.
- Method: Cloudflare Pages rollback API on the existing production deployment only. No source redeploy, Worker deploy, Flutter deploy, D1/blob write, IndexedDB/localStorage write or browser site-data clearing was part of the alias change.
- Alias moved from: **`9ad4bc4e-7477-42eb-9582-4c7f749c35eb`** (`https://9ad4bc4e.slopnotes.pages.dev`), version **`2.4.0-261129.rw2t`**, entry asset `assets/index-Bna_zLFN.js`.
- Alias moved to: **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`https://fe84cbf5.slopnotes.pages.dev`), version **`2.4.0-261126.mmg9`**, entry asset `assets/index-Bzk-WApR.js`.
- Cloudflare API confirmed the canonical deployment after the call was `fe84cbf5-e3fb-4631-9323-41c48d46ddec`.
- `https://slopnotes.pages.dev/` was rechecked after the change and served the exact target asset `assets/index-Bzk-WApR.js` with version string **`2.4.0-261126.mmg9`**. The dashboard loaded without a blank screen.
- The source branch was not redeployed; the only repository change for this alias rollback is this documentation update.

### Data backup

All data work was done on copies of Chrome's default profile. The live browser profile, IndexedDB, localStorage, blob storage and sync data were not cleared or modified.

- Full low-level site-data copy (read-only from the live profile): `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-20261129-033423\audit-original-profile`. This includes `https_slopnotes.pages.dev_0.indexeddb.leveldb` and the full `https_slopnotes.pages.dev_0.indexeddb.blob` directory (205,790,975 bytes), plus related Slopnotes origins.
- Full app-level JSON backup: `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-20261129-033423\slopnotes-full-data-backup.json` — 23,473,264 bytes, readable, parsed successfully, checksum `b8bc503b`.
- Counts record: `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-20261129-033423\counts-pre-rollback-full.json`.
- An earlier export in the same folder, `slopnotes-current-production-backup.json`, is superseded and retained only as diagnostic evidence: that copy lacked browser auth state, so the app migration pruned blobs and flattened annotation records during export. The full copy above preserves all 262 blobs and all 809 strokes.

Pre-rollback counts from the full copy (active records, excluding deleted/purged records):

| Item | Count |
| --- | ---: |
| Notebooks | 3 active (11 raw records) |
| Sections | 12 active (30 raw records) |
| Pages | 59 active (143 raw records) |
| Annotation strokes | 809 |
| Text boxes | 2 |
| Shapes/outlines-type shape records | 0 |
| Printouts | 59 |
| Contents/outline entries | 270 |
| IndexedDB blobs | 262 |

### Annotation and data verification after rollback

Verified at `2026-11-29T03:48:55.616Z` against a fresh copy of the full data with browser service workers blocked so the stale `2.4.0-261129.rw2t` cached bundle could not be served. No site data was cleared. Result file: `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-20261129-033423\post-rollback-verification.json`.

- Counts after rollback were identical to the pre-rollback full-data counts: 3 notebooks, 12 sections, 59 pages, 809 strokes, 2 text boxes, 0 shapes, 59 printouts and 270 outline entries. No count dropped and no ink was missing.
- The dashboard loaded on `https://slopnotes.pages.dev/` with `assets/index-Bzk-WApR.js` and no page errors.
- **AC113** (`pg_on_mwwq61lo_0_0_jeb`, "AC113 Course Notes"): 121 ink strokes in the record and 121 rendered on the stage; 1 printout record rendered as 3 PDF page tiles/canvases; 22 Contents entries rendered.
- **AC116** (`pg_on_mwwqbunt_1_0_jfh`, "2026_seminar 1 questions(1)"): 1 `AC116.pdf` printout record rendered as 2 PDF page tiles/canvases; no ink or Contents were expected on that page.
- **Law** (notebook `nb_on_mwwqfp5o_ff58`, page `pg_mwxos5de_gf9a`, "Week 10 Officers of the Company"): 1 `Week_10_Lecture.pptx` printout record rendered as 6 printout tiles/canvases; 18 Contents records with 5 visible Contents entries; no ink was expected on that page.
- No page errors were reported during any of the above checks.
- Caveat: this was headless desktop Chrome with service workers blocked in a copied profile. It validates rendering of existing data on the rolled-back bundle; it is not an iPad Pencil, physical pinch or device-performance test.

### Exact commands to undo the alias rollback

The alias can be restored to the pre-rollback deployment `9ad4bc4e-7477-42eb-9582-4c7f749c35eb` with the Cloudflare Pages rollback API. The token is read from Wrangler config and is never printed.

```powershell
$config = "$env:USERPROFILE\.wrangler\config\default.toml"
$token = ([regex]::Match((Get-Content $config -Raw), '(?m)^oauth_token\s*=\s*"([^"]+)"')).Groups[1].Value
if (-not $token) { throw 'No Wrangler OAuth token found' }
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Uri 'https://api.cloudflare.com/client/v4/accounts/11cb79f7ebdb82dbff84f99ba29624a9/pages/projects/slopnotes/deployments/9ad4bc4e-7477-42eb-9582-4c7f749c35eb/rollback' -Headers $headers -Method Post
```

The command used for the rollback that this undoes was identical except for the deployment ID `fe84cbf5-e3fb-4631-9323-41c48d46ddec`.

Cloudflare dashboard steps for the same undo:

1. Open **Workers & Pages → slopnotes → Deployments**.
2. Find deployment **`9ad4bc4e-7477-42eb-9582-4c7f749c35eb`** (`https://9ad4bc4e.slopnotes.pages.dev`, branch `main`, source `33fe6fe`, version `2.4.0-261129.rw2t`).
3. Open its **⋮** menu and choose **Alias to production** (or the equivalent **Rollback to this deployment** option), then confirm.
4. Recheck that `https://slopnotes.pages.dev/` serves `assets/index-Bna_zLFN.js` and version `2.4.0-261129.rw2t`. Do not clear browser site data; the existing IndexedDB and blobs remain in place.

## Exact commands to undo the revert

From a clean checkout of this repository, the safest undo is to create a new branch at the untouched backup point:

```powershell
git switch -c restore/original-site-after-undo backup/original-site-before-revert-2026-11-28
```

To undo the five revert commits as new commits on the current branch:

```powershell
git switch fix/original-site-revert
git revert --no-edit 33fe6fe e252f75 2e3cc6f 4bc3572 2bd1ef6
```

To replace the fix branch pointer outright (discards the commits made on `fix/original-site-revert`; the backup branch and tag are unaffected):

```powershell
git switch fix/original-site-revert
git reset --hard backup/original-site-before-revert-2026-11-28
```

Re-deploy the Pages site from the restored tree if you want the live site to follow the undo.

## 29 Nov 2026 — alias rollback, isolated D1 fix, and final audited deployment

### Rollback and data snapshot

- Production alias was rolled back (alias-only, no source redeploy) to `fe84cbf5-e3fb-4631-9323-41c48d46ddec` (`https://fe84cbf5.slopnotes.pages.dev`, asset `index-Bzk-WApR.js`).
- Fresh pre-fix snapshot: `C:\Users\pande\Documents\SlopnotesBackups\pre-isolated-fix-20261129-143327\slopnotes-current-state-backup.json` (303,805,456 bytes, SHA-256 `5d6aa73831cc815bf4e87e4267c5030b068de10dfda67c2aef678c3bc00b0c5a`). No IndexedDB, localStorage, D1, blob storage, sync data or browser site data was cleared.
- Snapshot counts: 3 active notebooks, 12 sections, 59 pages, 809 annotation strokes, 2 text boxes, 59 printouts, 270 Contents entries, 262 blobs / 210,204,551 blob bytes.
- Post-rollback verification with service workers blocked passed; AC113 showed 122 strokes (one pre-existing extra stroke `stk_mx1xou54_5nwe` versus the JSON snapshot), AC116 and Law unchanged, no count dropped, no page errors.

### Isolated D1 sync-loop fix (only fix reapplied)

- Source: detached worktree at `33fe6fe8faff7a4fd7133bb9d178f1b6f163608d` (`C:\Users\pande\Documents\antigravity\zealous-hubble-d1-isolated`). At that commit all four requested safeguards are already present and byte-identical to `HEAD`: `onCloseRef` isolated sync effect, `slopcardsTasksSyncInFlight` dedupe, 60 s visibility cooldown, and in-memory task/shift/label map updates with no-op fast paths preserved. No source D1 edits were needed.
- Build: `npm run build:notes` passed; isolated asset `index-Bkibc9ZY.js`.
- Preview: `https://1414374c.slopnotes.pages.dev` (alias `https://preview-d1-isolated.slopnotes.pages.dev`). Production alias was left on `fe84cbf5` during the audit.
- Full preview audit (`C:\Users\pande\AppData\Local\Temp\opencode\d1-isolated-preview-audit\summary.json`) passed 13/13:
  - AC113/AC116/Law render and survive reload with strokes, printouts and Contents intact (AC113 122 strokes, 2 tiles, 22 Contents; AC116 0 strokes, 1 tile; Law 0 strokes, 4 tiles, 5 visible Contents).
  - Pen and highlighter strokes persist after reload (`pen 0→1`, `highlighter 1→2`, tools preserved).
  - To-Do overlay: 0 `/api/tasks/sync` requests on first open and 0 across 10 open/close cycles.
  - PDF/PPTX/DOCX/XLSX imports render non-blank pages with no overlaps or right-edge clipping; DOCX table rows and XLSX rows intact; PDF export completed.
- D1 insights over 1 h around that audit (`d1-before-*.json` / `d1-after-*.json` in the same folder): `recall-db` `SELECT * FROM tasks WHERE user_id = ?` 6→8 runs / 102→136 rows, `SELECT value FROM user_meta ... key = ?` 25→0, `SELECT key, value FROM user_meta ...` 8→22 runs / 384→1,056 rows; `slopnotes-db` blob-existence 95→141 runs, blob-chunk reads 12→21 runs. These are normal first-open/import reads; the browser-level replay count was zero.

### Master-fix groups — decision record

- Office-to-PDF-first / web outline extraction group built as preview `https://01b83ba0.slopnotes.pages.dev` (asset `index-SjG8fHN1.js`). It failed the audit: the fallback XLSX converter truncates row labels (`Total Amount to ...`, `137 Old Woosehil...`) instead of the baseline's full text (`Total Amount to Pay`, `137 Old Woosehill Lane`). Per the no-Office-row-damage rule, this group was **not** reapplied.
- The fallback UI itself worked (`Converted on device (fallback): ...` plus `Retry server conversion`), but server conversion could not be live-tested because `CONVERTER_URL` is unset; `/api/convert` returns `client-fallback`.
- The other listed groups required no web reapplication: stationary top bar, themes, Recycle Bin filtering, last-viewed previews, Gemini Flash Lite Latest selector, persisted tool settings, blank accounting templates with Pencil passthrough and right-side Contents are already present in the stable `33fe6fe` baseline; Liquid Glass circular UX and Slopcards to-do overlay sync are Flutter-only and were excluded by the no-Slopcards/no-Flutter rule.
- Unrelated working-tree changes (Google sign-in/pairing, worker auth schema, web-clip PDF, PBKDF2 section passwords, lasso rotate handle) were deliberately not reapplied: they were not in the approved group list, and the pairing/auth changes would require a Worker/D1 deploy that could affect other deployments.

### Post-D1-fix deployment — rejected and superseded

- Deployed the audited isolated bundle only: `wrangler pages deploy dist-notes --project-name slopnotes --branch main` from the `33fe6fe` worktree.
- That deployment was briefly the production alias: **`9b2b7743-681a-4414-bc0c-6168555cb7c7`** (`https://9b2b7743.slopnotes.pages.dev`), created `2026-11-29T15:57:50.063755Z`, `commit_hash: 33fe6fe8faff7a4fd7133bb9d178f1b6f163608d`, `commit_dirty: false`. It was **rejected** by the subsequent audit and is **not** the canonical baseline. The 26 Nov deployment `fe84cbf5-e3fb-4631-9323-41c48d46ddec` is the approved production version.
- While aliased it served `assets/index-Bkibc9ZY.js` / `2.4.0-261129.n8jk`. It is retained only as an undo target, together with `cc9bab37-3732-4edd-b400-c41b6616227f` (bad bundle undo target).
- Post-deploy verification on a fresh copy of the snapshot (`post-final-deploy-verification.json`): AC113/AC116/Law render with annotations, Contents and printouts; no count dropped; no page errors. Counts after the app ran in that copied profile were 3 notebooks, 12 sections, 79 pages, 814 strokes, 2 text boxes, 0 shapes, 75 printouts, 309 Contents and 278 blobs — higher than the JSON snapshot (59 pages / 809 strokes / 59 printouts / 270 Contents / 262 blobs), i.e. nothing was lost; the increase is from the app's normal sync restoring records into that copy.
- The asset check in that script reported the pre-deploy cached asset from the copied Chrome profile; a brand-new-profile check (`post-final-deploy-asset-check.json`) and a direct edge fetch both confirm `index-Bkibc9ZY.js` is served.
- Service-worker caveat: the app registers a Workbox service worker with `skipWaiting()`/`clientsClaim()`, but the old worker can serve its precached `index.html` for a few navigations while the browser fetches and activates the updated `sw.js`. A real-browser check with service workers allowed (`post-final-deploy-sw-allow-check.json`) showed the old asset on navigations 1–3 and the new `index-Bkibc9ZY.js` on navigation 4 (~20 s). No user data needs to be cleared.
- Remaining checks require real hardware and were not performed: iPad Pencil input, trackpad pinch, 120 Hz scrolling, palm rejection.

## Final production state — approved 26 Nov build restored (29 Nov 2026)

### Decision and alias rollback

- The 26 Nov deployment **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** is the latest **approved** production version and the canonical baseline: version **`2.4.0-261126.mmg9`**, asset `assets/index-Bzk-WApR.js`, preview `https://fe84cbf5.slopnotes.pages.dev`. It is the current production alias.
- The post-D1-fix deployment **`9b2b7743-681a-4414-bc0c-6168555cb7c7`** (`index-Bkibc9ZY.js`, `2.4.0-261129.n8jk`) was rejected and superseded; it is retained only as an undo target. **`cc9bab37-3732-4edd-b400-c41b6616227f`** is also retained as an undo target only.
- Rollback time: **`2026-11-29T17:03:05.4865543Z`**.
- Method: Cloudflare Pages rollback API on the existing 26 Nov production deployment only. No source rebuild or redeploy, no Worker/D1 deploy, no Flutter deploy, no sync or storage format change, no IndexedDB/localStorage/blob write and no browser site-data clearing. Only the `slopnotes` Pages production alias changed; Slopcards was not deployed or modified.
- Alias moved from: **`9b2b7743-681a-4414-bc0c-6168555cb7c7`** (`https://9b2b7743.slopnotes.pages.dev`, branch `main`, source `33fe6fe8faff7a4fd7133bb9d178f1b6f163608d`, created `2026-11-29T15:57:50.063755Z`).
- Alias moved to: **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`https://fe84cbf5.slopnotes.pages.dev`, branch `main`, base commit `54083f2df13a6faf491c081675e00c8b17cd2a1e`, created `2026-11-26T19:43:57.604438Z`).
- Cloudflare API confirmed `canonical_deployment.id = fe84cbf5-e3fb-4631-9323-41c48d46ddec` after the call.
- Direct fetch of `https://slopnotes.pages.dev/` returned HTTP 200 with `assets/index-Bzk-WApR.js` and version `2.4.0-261126.mmg9`.

### Backup taken before this rollback

- All data work used read-only copies of Chrome's default profile. The live browser profile, IndexedDB, localStorage, blobs, D1, sync data and user data were not modified or cleared.
- Profile copy: `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-2-20261129-170114\chrome-profile` — slopnotes IndexedDB leveldb and blob storage, Local Storage (including auth token), Local State, Preferences and Service Worker registration DB. `Network\Cookies` could not be copied because Chrome holds an exclusive lock; app authentication is stored in Local Storage (`slopnotes.auth.token`), which was preserved and verified (token length 64, backend `/api/health` 200), so cookies were not needed.
- Full app-level JSON backup: `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-2-20261129-170114\slopnotes-full-data-backup.json` — 316,909,516 bytes, parsed successfully (readable), FNV checksum `1251212b`, SHA-256 `d655924df380f8fec4df64e6f1e8912819946b3f23cbd8ec5248c94d08b028e8`. Includes all app state and blob bytes.
- Counts record: `C:\Users\pande\Documents\SlopnotesBackups\pre-rollback-2-20261129-170114\counts-pre-rollback.json`. Verification records in the same folder: `fresh-profile-asset-check.json`, `post-rollback-verification.json` and `post-rollback-sw-allow-check.json`.
- The export navigated only to `manifest.webmanifest`, so app JavaScript did not run against the copy and no migration or sync mutated the snapshot.

Counts (active records, excluding deleted/purged) before and after the alias rollback:

| Item | Before | After |
| --- | ---: | ---: |
| Notebooks | 3 | 3 |
| Sections | 12 | 12 |
| Pages | 59 | 59 |
| Annotation strokes | 810 | 810 |
| Text boxes | 2 | 2 |
| Shapes | 0 | 0 |
| Printouts | 59 | 59 |
| Contents entries | 270 | 270 |
| IndexedDB blobs | 271 | 271 |

Backup blob bytes: 219,721,970. No count dropped; blob bytes were not re-measured after the check, but the blob count was unchanged.

### Verification after rollback

- Fresh browser profile with no site data and service workers blocked: `https://slopnotes.pages.dev/` served `assets/index-Bzk-WApR.js` with version `2.4.0-261126.mmg9`, the dashboard rendered (not blank), and there were no page errors (`fresh-profile-asset-check.json`).
- Data verification on a fresh copy of the backed-up profile with service workers blocked passed every check (`post-rollback-verification.json`): live asset/version correct, all three pages rendered with their annotations, printouts and Contents, all counts preserved, no page or console errors.
- **AC113** (`pg_on_mwwq61lo_0_0_jeb`, "AC113 Course Notes"): 122 strokes in the record and 122 on the stage; 1 printout record rendered as 2 viewport-visible PDF tiles/canvases plus 1 locked vector annotation layer; 22 Contents entries.
- **AC116** (`pg_on_mwwqbunt_1_0_jfh`, "2026_seminar 1 questions(1)"): 0 strokes as expected; 1 `AC116.pdf` printout record rendered as 2 tiles/canvases; 0 Contents entries as expected in the data.
- **Law** (notebook `nb_on_mwwqfp5o_ff58`, page `pg_mwxos5de_gf9a`, "Week 10 Officers of the Company"): 0 strokes as expected; 1 `Week_10_Lecture.pptx` printout record rendered as 6 tiles/canvases; 18 Contents records with 5 visible Contents entries.
- Printout tiles are viewport-virtualized in the app, so the exact DOM tile count varies with viewport size and scroll position; the check asserts that at least one tile and canvas renders for each page that has a printout record.
- Service-worker update path: in a pre-rollback Chrome profile with a populated Service Worker CacheStorage and service workers allowed, navigation 1 still served the old precached `index-Bkibc9ZY.js`, and navigation 2 served `assets/index-Bzk-WApR.js` with a working dashboard (`post-rollback-sw-allow-check.json`). Normal reloads are sufficient; site data does not need to be cleared.
- Caveat: these were headless desktop Chrome checks. They do **not** validate iPad Pencil input, physical trackpad pinch, 120 Hz scrolling or palm rejection.

### Exact steps to undo this alias rollback

Undoing returns production to the **rejected** post-D1-fix deployment. Only do this if explicitly required. The token is read from Wrangler config and is never printed.

```powershell
$config = "$env:USERPROFILE\.wrangler\config\default.toml"
$token = ([regex]::Match((Get-Content $config -Raw), '(?m)^oauth_token\s*=\s*"([^"]+)"')).Groups[1].Value
if (-not $token) { throw 'No Wrangler OAuth token found' }
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Uri 'https://api.cloudflare.com/client/v4/accounts/11cb79f7ebdb82dbff84f99ba29624a9/pages/projects/slopnotes/deployments/9b2b7743-681a-4414-bc0c-6168555cb7c7/rollback' -Headers $headers -Method Post
```

Then confirm `https://slopnotes.pages.dev/` serves `assets/index-Bkibc9ZY.js` with version `2.4.0-261129.n8jk`, and confirm the Cloudflare project's `canonical_deployment.id` is `9b2b7743-681a-4414-bc0c-6168555cb7c7`. No site-data clearing is needed; the user data and the backup above remain in place. If data ever needs restoring, use the profile copy and JSON backup paths listed above.

Cloudflare dashboard equivalent:

1. Open **Workers & Pages → slopnotes → Deployments**.
2. Find deployment **`9b2b7743-681a-4414-bc0c-6168555cb7c7`** (`https://9b2b7743.slopnotes.pages.dev`, branch `main`, source `33fe6fe8faff7a4fd7133bb9d178f1b6f163608d`).
3. Open its **⋮** menu and choose **Alias to production** (or **Rollback to this deployment**), then confirm.
4. Recheck the live asset and version as described above.

## 29 Nov 2026 — import blocker fix preview (production unchanged)

### Scope and deployment

- Branch `fix/notes-preview-import-blockers`: `d3b0640` commits the previously uncommitted source of preview `a89e4f6c` (`2.4.0-261129.t4i7`) unchanged; `b3f4f35` is the fix.
- Preview-only deployment: **`ead65d56-cb70-4a86-be36-169a42fb8fdf`** (`https://ead65d56.slopnotes.pages.dev`, alias `https://preview-import-blockers-2611.slopnotes.pages.dev`), branch `preview-import-blockers-261129`, commit `b3f4f35`, `commit_dirty: false`, asset `assets/index-Cfz6-mPM.js`, version **`2.4.0-261129.5r85`**.
- Production alias was **not** changed: Cloudflare `canonical_deployment.id` is still **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`2.4.0-261126.mmg9`, `assets/index-Bzk-WApR.js`), checked before and after the preview deploy. No Worker, D1, Flutter or Slopcards deployment was made.

### Fixes

- PDF printout fit: non-OneNote pages with one page-shaped photo were cropped to the photo (`image-placement`), so the tile squeezed the whole page into the photo's box. AC116 pages 16 and 33 lost their right-edge text and table. Pages now stay full-page unless there is (almost) no text outside the photo.
- PPTX fallback: table-cell paragraphs and Symbol-font bullets were stripped, flattening "Date and time / Location / Seminar group / Module tutor". Cells keep paragraphs, bullets and merges and fit their frame.
- Labels: signed-out imports say "on-device fallback (sign in to try server conversion)"; signed-in imports that reach `/api/convert` without a PDF say "server converter unavailable". `CONVERTER_URL` is still unset, so server conversion remains untested.
- DOCX: the Seminar 5 sample keeps both "Other expenses" rows on every render path; no row loss could be reproduced. Tests lock it in.

### Verification

- `npm run typecheck` passed; `npm run test:notes` passed `25 files / 129 tests`; `npm run build:notes` passed.
- Fresh Chrome profile against `https://ead65d56.slopnotes.pages.dev/`, service workers blocked: `12/12` — version/asset, layout stable after reload, visible pen/highlighter after release, tool switch and reload, blank T-Account, To-dos overlay (0 task-sync requests, 0 replays), AC116 PDF 43/43 full-page with pages 16/33 filling their tiles, PPTX 36 slides with separate bullets and honest fallback/Retry labels, DOCX expense rows and Contents 0/0, XLSX rows and Contents 0/0, PDF export, no page or console errors.
- The same harness against `a89e4f6c` failed the PDF and PPTX checks, matching the reported blockers.

### Rollback

- Production was never moved, so no rollback is needed for this preview. If this build is later promoted, the immediate rollback target is **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`2.4.0-261126.mmg9`): call the Pages rollback API for that deployment (same command as above with the `fe84cbf5-e3fb-4631-9323-41c48d46ddec` id), then confirm `https://slopnotes.pages.dev/` serves `assets/index-Bzk-WApR.js`.

## 29 Nov 2026 — iPad fast-swipe fix preview (production unchanged)

- Commit `2682fa0` on `fix/notes-preview-import-blockers`. Preview-only deployment **`18401923-6e69-453c-9af5-8a81d7b5e683`** (`https://18401923.slopnotes.pages.dev`, alias `https://preview-ipad-fling-261129.slopnotes.pages.dev`), branch `preview-ipad-fling-261129`, `commit_dirty: false`, asset `assets/index-R63EyBAF.js`, version **`2.4.0-261129.9bd3`**.
- Fix: fling momentum and wheel scrolling clamped to one screen height, so a quick swipe on a long PDF printout snapped back to page 2. Both now bound by the document's world size (`clampStagePan`).
- Emulated iPad (touch, 1024x1366) on the real `AC113 ARF Course notes to be used in class.pdf`: on `ead65d56` every flick settled back at ty -1246 (pages 2-3); on `18401923` four flicks advanced to pages 3-4, 5-6, 7-8, 9-10.
- Checks: typecheck passed; `test:notes` `26 files / 131 tests`; `build:notes` passed; fresh-profile regression `12/12`.
- Audit samples (`Downloads/audit-samples/sample.*`): the app renders each file's actual content. The source PDF draws the "First paragraph" line from x=555.6pt on a 595.3pt page and contains no table; the source PPTX slide 1 body is one paragraph; the source DOCX table has no Expenses row. Not changed pending a decision.
- Production alias still **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`2.4.0-261126.mmg9`, `index-Bzk-WApR.js`), the immediate rollback target.

## 29 Nov 2026 — production deploy of 2.4.0-261129.9bd3 (user-approved)

- Deployed the audited preview bundle unchanged (`dist-notes` from commit `2682fa0`, asset `assets/index-R63EyBAF.js`, version **`2.4.0-261129.9bd3`**) with `wrangler pages deploy --branch main`. No Worker, D1, Flutter or Slopcards deploy.
- New production: **`065f7d18-193c-4e9c-837c-8b273353082c`** (`https://065f7d18.slopnotes.pages.dev`), created `2026-11-29T21:31:27Z`; Cloudflare `canonical_deployment.id` confirmed.
- Previous production / **immediate rollback target: `fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`2.4.0-261126.mmg9`, `assets/index-Bzk-WApR.js`). To roll back, POST `.../pages/projects/slopnotes/deployments/fe84cbf5-e3fb-4631-9323-41c48d46ddec/rollback` (same command pattern as above), then confirm `https://slopnotes.pages.dev/` serves `index-Bzk-WApR.js`.
- Fresh-profile verification on `https://slopnotes.pages.dev/`: regression `12/12`, audit-samples-v2 `5/5`, emulated iPad fast flicks on the AC113 PDF advanced to pages 2-4, 5-6, 7-8, 9-10 with no snap-back.
- Returning users may see the old bundle for a navigation or two while the service worker updates; no site-data clearing is needed.

## 30 Nov 2026 — production fix for shrunk/shifted annotations on relinked PDFs (user-requested)

- Bug: since `d3b0640` (production `065f7d18`), ink on relinked original-PDF printouts resolved inside a sub-rect built from the transform's `rectPt` (the OneNote picture of the page, in OneNote points). Existing annotations drew at ~46% size, shifted towards the top-left; locked OneNote annotation bounds and the margin canvas used the same mapping.
- Fix (commit `232744b`): relinked ink is normalised/resolved against the whole original page again (the 26 Nov behaviour) and locked bounds are page UVs again. Ink drawn or moved with the 29 Nov builds is recognised from its stored world points and still drawn where it was drawn.
- Checks: typecheck passed; `test:notes` `26 files / 135 tests` (new geometry tests fail on `065f7d18` code); `build:notes` passed. Seeded a relinked AC113 page with full-page annotations: production `065f7d18` drew them shrunk into the top-left; preview `9011ebb9` and the new production draw them at full size in place. Fresh-profile regression `12/12` on the preview and on production.
- Preview: **`9011ebb9`** (alias `relink-ink-fix.slopnotes.pages.dev`). Production: **`02375ae9-5d01-48c9-a354-63c8b6d6b88d`** (`https://02375ae9.slopnotes.pages.dev`), branch `main`, commit `232744b`, asset `assets/index-B6gndR5w.js`, version **`2.4.0-261130.3fqs`**. Pages only; no Worker, D1, Flutter or Slopcards deploy.
- Rollback: previous production `065f7d18-193c-4e9c-837c-8b273353082c` (`index-R63EyBAF.js`) has the annotation bug. The last build without it is **`fe84cbf5-e3fb-4631-9323-41c48d46ddec`** (`2.4.0-261126.mmg9`, `index-Bzk-WApR.js`), without the 29 Nov import and iPad fixes. Use the rollback command above with the chosen id, then confirm the served asset.
