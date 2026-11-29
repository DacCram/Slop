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
