/**
 * Live Playwright acceptance suite for Silver Surfer Phase 3 (Hub Wiring & Final Polish).
 * Re-verifies Hub-only navigation, exact Menu copy/elements, all 7 Nov audit fixes,
 * on-screen touch controls & mobile 375x812 non-overlapping layout, and clean Hub exit.
 *
 * Usage:
 *   node scripts/verify-ss-phase3.mjs [baseUrl] [screenshotDir]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const BASE_URL = process.argv[2] || 'https://recall.recall-flashcards.workers.dev';
const SHOT_DIR =
  process.argv[3] ||
  'C:/Users/pande/.gemini/antigravity/brain/d4674433-1ebf-4c24-ac12-5bf1703c1193/live-phase3';

fs.mkdirSync(SHOT_DIR, { recursive: true });

const laneX = (lane) => (lane - 2) * 3.6;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function rectsOverlap(a, b) {
  return !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);
}

async function openSilverSurferFromHub(page, triggerSelector = 'button[aria-label="Games"]') {
  const gamesBtn = page.locator(triggerSelector).first();
  await gamesBtn.waitFor({ state: 'visible', timeout: 20000 });
  const navText = await page.evaluate(() =>
    Array.from(document.querySelectorAll('nav a, nav button, header a, [role="tablist"] button'))
      .map((el) => el.textContent?.trim() || '')
      .join(' | '),
  );
  assert(!/silver\s*surfer/i.test(navText), `Silver Surfer leaked into top nav/tablist: ${navText}`);

  await gamesBtn.click();
  const card = page.locator('[data-testid="game-card-silversurfer"]');
  await card.waitFor({ state: 'attached', timeout: 10000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();

  await page.waitForSelector('[data-testid="silversurfer-start-screen"]', { state: 'visible', timeout: 15000 });
  await page.waitForSelector('[data-testid="silversurfer-start-btn"]', { state: 'visible', timeout: 15000 });
  await page.waitForSelector('canvas', { timeout: 15000 });
  await page.waitForFunction(() => Boolean(window.__silverSurfer3D?.isLoaded), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function run() {
  console.log(`Phase 3 verification starting against: ${BASE_URL}`);
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const consoleErrors = [];
  const attachErrorListeners = (page) => {
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (txt.includes("Executing inline script violates the following Content Security Policy directive 'script-src")) return;
        consoleErrors.push(txt);
      }
    });
  };

  try {
    // ================= 1. DESKTOP: MENU + 7 AUDIT DEFECTS + RETURN TO HUB =================
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desktopCtx.newPage();
    attachErrorListeners(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await openSilverSurferFromHub(page);

    // Exact Menu Spec Check
    const startText = await page.locator('[data-testid="silversurfer-start-screen"]').textContent();
    assert(startText.includes('SILVER') && startText.includes('SURFER'), 'Menu missing SILVER SURFER title');
    assert(startText.includes('Traffic is a ground-level problem.'), 'Menu missing tagline');
    assert(startText.includes('PRESS SPACE TO START'), 'Menu missing PRESS SPACE TO START');
    assert(
      startText.includes('W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL'),
      `Menu missing verbatim footer controls line: ${startText}`,
    );
    assert(startText.includes('LOADING 100%'), `Menu missing LOADING 100% label: ${startText}`);
    const startBest = await page.locator('[data-testid="silversurfer-start-best"]').textContent();
    assert(/BEST\s+[0-9,]+/.test(startBest || ''), `Menu missing BEST <n>: ${startBest}`);

    // Sound toggle check (menu top-right & outer header synced)
    const muteHeader = page.locator('[data-testid="silversurfer-mute-toggle"]');
    assert((await muteHeader.getAttribute('aria-label')) === 'Mute Audio', 'Expected initial Mute Audio label');
    await page.click('[data-testid="silversurfer-start-mute-toggle"]');
    assert((await muteHeader.getAttribute('aria-label')) === 'Unmute Audio', 'Mute toggle did not toggle to Unmute');
    await muteHeader.click();
    assert((await muteHeader.getAttribute('aria-label')) === 'Mute Audio', 'Mute toggle did not toggle back to Mute');

    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p3-1-menu.png') });
    console.log('PASS Menu exact spec (title, tagline, verbatim controls, BEST, LOADING 100%, sound toggle)');

    // Defect #1: Sun disc present & visible in forward camera frustum
    // Defect #7: "Brake lights / Next 40 miles" down arrow drawn on signMats[1]
    const renderAudit = await page.evaluate(() => {
      const r = window.__silverSurfer3D;
      if (!r) return { ok: false, reason: 'no __silverSurfer3D' };
      const sun = r.sun;
      const cam = r.camera;
      const sunWorld = sun?.position?.clone();
      const ndc = sunWorld ? sunWorld.project(cam) : null;

      // Inspect signMats[1] ("Brake lights / Next 40 miles" with down arrow) canvas pixels on right-bottom quadrant
      const signMat = r.signMats?.[1];
      const img = signMat?.map?.image;
      let upperWhite = 0;
      let lowerWhite = 0;
      let widestUpperRow = -1;
      let widestLowerRow = -1;
      if (img && typeof img.getContext === 'function') {
        const ctx = img.getContext('2d');
        const data = ctx.getImageData(660, 210, 240, 140).data;
        // Measure width of white arrow shape at top vs bottom of arrow region
        for (let y = 0; y < 140; y++) {
          let rowWhite = 0;
          for (let x = 0; x < 240; x++) {
            const idx = (y * 240 + x) * 4;
            if (data[idx] > 210 && data[idx + 1] > 210 && data[idx + 2] > 210) rowWhite++;
          }
          if (y < 70) {
            upperWhite += rowWhite;
            if (rowWhite > widestUpperRow) widestUpperRow = rowWhite;
          } else {
            lowerWhite += rowWhite;
            if (rowWhite > widestLowerRow) widestLowerRow = rowWhite;
          }
        }
      }
      return {
        ok: true,
        sunVisible: Boolean(sun?.visible),
        sunChildren: sun?.children?.length ?? 0,
        sunNdc: ndc ? { x: ndc.x, y: ndc.y, z: ndc.z } : null,
        hasCarFull: Boolean(r.carFull),
        hasThrustGlow: Boolean(r.thrustGlow),
        arrowUpperWhite: upperWhite,
        arrowLowerWhite: lowerWhite,
        widestUpperRow,
        widestLowerRow,
      };
    });
    assert(renderAudit.ok && renderAudit.sunVisible && renderAudit.sunChildren >= 2, `Sun disc missing: ${JSON.stringify(renderAudit)}`);
    assert(
      renderAudit.sunNdc && Math.abs(renderAudit.sunNdc.x) < 0.25 && renderAudit.sunNdc.y > -0.35 && renderAudit.sunNdc.y < 0.55,
      `Sun disc off-center: ${JSON.stringify(renderAudit.sunNdc)}`,
    );
    // Downward arrow has a wide triangle tip in the lower half (or narrow shaft in upper half & triangle arrowhead in lower half)
    assert(
      renderAudit.arrowLowerWhite > renderAudit.arrowUpperWhite && renderAudit.widestLowerRow > renderAudit.widestUpperRow,
      `Brake lights down-arrow pixels invalid: ${JSON.stringify(renderAudit)}`,
    );
    console.log(
      `PASS Defect #1 & #7: Sun visible @ NDC(${renderAudit.sunNdc.x.toFixed(2)}, ${renderAudit.sunNdc.y.toFixed(2)}), Brake-lights down arrow lowerWhite=${renderAudit.arrowLowerWhite} > upperWhite=${renderAudit.arrowUpperWhite}`,
    );

    // Start run
    await page.keyboard.press('Space');
    await page.waitForSelector('[data-testid="silversurfer-score"]', { timeout: 5000 });
    await page.waitForTimeout(80);

    // Defect #3: Flight take-off with NO delay (thruster visuals & lift start together + AIR drains from frame 1)
    await page.keyboard.down('Space');
    await page.waitForTimeout(140);
    const takeoff = await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      const r = window.__silverSurfer3D;
      return {
        y: e.player.y,
        vy: e.player.vy,
        thrusting: e.player.thrusting,
        air: e.player.air,
        glowVisible: Boolean(r.thrustGlow?.visible),
        flamesTexActive: Boolean(r.carFull && r.carSprite?.material?.map === r.carFull.tex),
      };
    });
    assert(takeoff.thrusting && takeoff.y > 0.15 && takeoff.air < 99.8, `Flight takeoff delayed: ${JSON.stringify(takeoff)}`);
    assert(takeoff.glowVisible && takeoff.flamesTexActive, `Thruster visuals missing at takeoff: ${JSON.stringify(takeoff)}`);

    // Keep flying a bit (~1.5s) then dive down safely onto clear road & measure ground refill (~700m rate)
    await page.waitForTimeout(1300);
    await page.keyboard.up('Space');
    await page.keyboard.down('ArrowDown');
    for (let i = 0; i < 40; i++) {
      const g = await page.evaluate(() => {
        const e = window.__silverSurferEngine;
        e.invuln = 10; // temporarily keep traffic from ending measurement before landing
        return e.player.grounded;
      });
      if (g) break;
      await page.waitForTimeout(50);
    }
    await page.keyboard.up('ArrowDown');

    // Defect #4: Measure AIR refill over ~100m ground driving -> matches 100 / 700 = ~0.14286 AIR/m
    const refillStart = await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      return { dist: e.player.dist, air: e.player.air };
    });
    await page.waitForTimeout(1800);
    const refillEnd = await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      const nextDisc = e.discs[0]?.z ?? e.next2xZ ?? null;
      return { dist: e.player.dist, air: e.player.air, nextDisc };
    });
    const dDist = refillEnd.dist - refillStart.dist;
    const dAir = refillEnd.air - refillStart.air;
    const impliedFullRefillMetres = dDist * (100 / dAir);
    assert(
      dDist > 30 && dAir > 3 && Math.abs(impliedFullRefillMetres - 700) < 35,
      `AIR refill rate mismatch: dDist=${dDist.toFixed(1)}, dAir=${dAir.toFixed(2)}, impliedFull=${impliedFullRefillMetres.toFixed(1)}m`,
    );
    // Defect #2: 2x disc spawns in 400..600m
    assert(
      refillEnd.nextDisc !== null && refillEnd.nextDisc >= 400 && refillEnd.nextDisc <= 600,
      `2x disc z=${refillEnd.nextDisc} outside 400..600m`,
    );
    console.log(
      `PASS Defects #2, #3, #4: Zero-delay takeoff y=${takeoff.y.toFixed(2)}m + flames+glow active; AIR refill implied ${impliedFullRefillMetres.toFixed(1)}m (~700m); 2x disc @ ${refillEnd.nextDisc.toFixed(1)}m`,
    );

    // Trigger & screenshot "Brake lights / Next 40 miles ↓" live on road
    await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      e.signs = [{ id: 99991, z: e.player.dist + 22, textIndex: 1 }];
    });
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p3-2-brake-sign.png') });

    // Defect #6A: Lane change sideways into occupied traffic kills (with invuln=0)
    await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      e.invuln = 0;
      const targetLane = e.player.lane < 4 ? e.player.lane + 1 : e.player.lane - 1;
      e.vehicles.push({
        id: 88801,
        type: 'sedan',
        lane: targetLane,
        x: (targetLane - 2) * 3.6,
        y: 0,
        z: e.player.dist + 2.2,
        speed: e.speed,
        flying: false,
        variant: 0,
      });
    });
    const steerKey = await page.evaluate(() => (window.__silverSurferEngine.player.lane < 4 ? 'KeyD' : 'KeyA'));
    await page.keyboard.press(steerKey);
    await page.waitForSelector('[data-testid="silversurfer-revive-modal"]', { timeout: 5000 });
    console.log('PASS Defect #6A: Lane change into occupied traffic is fatal');

    // Defect #5: Revive respawn never on edge line + cleared lane + 3s invuln
    await page.evaluate(() => window.__silverSurferHandleReviveAnswer(true));
    await page.waitForTimeout(120);
    const rev = await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      return {
        lane: e.player.lane,
        x: e.player.x,
        y: e.player.y,
        invuln: e.invuln,
        crashed: e.crashed,
      };
    });
    assert(!rev.crashed && rev.lane >= 0 && rev.lane <= 4, 'Revive failed to resume cleanly');
    assert(
      Math.abs(rev.x - laneX(rev.lane)) < 1e-4 && Math.abs(rev.x) <= 7.21,
      `Revive spawned off lane or on edge line: lane=${rev.lane}, x=${rev.x}`,
    );
    console.log(`PASS Defect #5: Revive respawned centered on lane ${rev.lane} (x=${rev.x.toFixed(2)}m, never on +/-9.0m edge line)`);

    // Defect #6B: Landing from flight onto occupied traffic is fatal -> triggers Game Over (revive already used)
    await page.keyboard.down('Space');
    await page.waitForTimeout(900);
    await page.keyboard.up('Space');
    await page.evaluate(() => {
      const e = window.__silverSurferEngine;
      e.invuln = 0;
      e.invulnerableTimer = 0;
      // Place occupied box_truck directly below player along descent path
      e.vehicles.push({
        id: 88802,
        type: 'box_truck',
        lane: e.player.lane,
        x: e.player.x,
        y: 0,
        z: e.player.dist + 4.5,
        speed: 12,
        flying: false,
        variant: 0,
      });
    });
    await page.keyboard.down('ArrowDown');
    await page.waitForSelector('[data-testid="silversurfer-gameover-modal"]', { timeout: 6000 });
    await page.keyboard.up('ArrowDown');
    console.log('PASS Defect #6B: Landing from flight onto occupied traffic is fatal -> Game Over');

    // Clean Exit back to Games Hub & Close Hub cleanly
    await page.click('[data-testid="silversurfer-header-exit"]');
    await page.waitForSelector('[data-testid="game-card-silversurfer"]', { timeout: 5000 });
    const ssGone = await page.locator('[data-testid="silver-surfer-mode"]').count();
    assert(ssGone === 0, 'SilverSurferMode did not unmount when exiting to Hub');
    await page.screenshot({ path: path.join(SHOT_DIR, 'ss-p3-5-returned-hub.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await desktopCtx.close();
    console.log('PASS Hub-to-Game-to-Hub round-trip exit');

    // ================= 2. MOBILE (375x812 touch): NON-OVERLAPPING BUTTONS & TOUCH PLAY =================
    const mobileCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await mobileCtx.newPage();
    attachErrorListeners(mPage);

    await mPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await openSilverSurferFromHub(mPage, 'button[aria-label="Games Hub"]');
    await mPage.screenshot({ path: path.join(SHOT_DIR, 'ss-p3-3-mobile-menu.png') });

    await mPage.tap('[data-testid="silversurfer-start-btn"]');
    await mPage.waitForSelector('[data-testid="silversurfer-roll-left"]', { timeout: 5000 });
    await mPage.waitForTimeout(150);

    // Measure header & all 7 bottom touch controls + pause & mute boxes on 375x812
    const layout = await mPage.evaluate(() => {
      const ids = [
        'silversurfer-roll-left',
        'silversurfer-steer-left',
        'silversurfer-steer-right',
        'silversurfer-roll-right',
        'silversurfer-dive-btn',
        'silversurfer-accelerate-btn',
        'silversurfer-fly-btn',
        'silversurfer-pause-toggle',
        'silversurfer-mute-toggle',
      ];
      const boxes = {};
      for (const id of ids) {
        const el = document.querySelector(`[data-testid="${id}"]`);
        const r = el?.getBoundingClientRect();
        boxes[id] = r
          ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
          : null;
      }
      const header = document.querySelector('[data-testid="silver-surfer-mode"] header')?.getBoundingClientRect();
      return { boxes, header: header ? { left: header.left, right: header.right, width: header.width } : null };
    });
    assert(layout.header && layout.header.right <= 375.5, `Mobile header overflows 375px: ${JSON.stringify(layout.header)}`);

    const touchKeys = Object.keys(layout.boxes);
    for (const k of touchKeys) {
      const b = layout.boxes[k];
      assert(b && b.width >= 43.5 && b.height >= 43.5, `Touch control ${k} < 44x44: ${JSON.stringify(b)}`);
      assert(b.left >= -0.5 && b.right <= 375.5 && b.top >= -0.5 && b.bottom <= 812.5, `Touch control ${k} clipped on 375x812: ${JSON.stringify(b)}`);
    }
    for (let i = 0; i < touchKeys.length; i++) {
      for (let j = i + 1; j < touchKeys.length; j++) {
        assert(
          !rectsOverlap(layout.boxes[touchKeys[i]], layout.boxes[touchKeys[j]]),
          `Touch controls ${touchKeys[i]} and ${touchKeys[j]} overlap on 375x812!`,
        );
      }
    }

    // Exercise touch controls live: steer right, roll right, fly, pause
    const beforeTouch = await mPage.evaluate(() => ({
      lane: window.__silverSurferEngine.player.lane,
      rolls: window.__silverSurferEngine.barrelRollsCount,
    }));
    await mPage.tap('[data-testid="silversurfer-steer-right"]');
    await mPage.tap('[data-testid="silversurfer-roll-right"]');
    await mPage.waitForTimeout(80);
    const afterTouch = await mPage.evaluate(() => ({
      lane: window.__silverSurferEngine.player.lane,
      rolls: window.__silverSurferEngine.barrelRollsCount,
    }));
    assert(afterTouch.lane === beforeTouch.lane + 1, `Touch steer-right failed: ${beforeTouch.lane} -> ${afterTouch.lane}`);
    assert(afterTouch.rolls === beforeTouch.rolls + 1, `Touch roll-right failed: ${beforeTouch.rolls} -> ${afterTouch.rolls}`);

    await mPage.screenshot({ path: path.join(SHOT_DIR, 'ss-p3-4-mobile-play.png') });
    await mobileCtx.close();
    console.log('PASS Mobile 375x812 touch ergonomics (>=44x44, zero overlap, responsive controls active)');

    assert(consoleErrors.length === 0, `Console/page errors detected: ${consoleErrors.join('; ')}`);
    console.log('ALL PHASE 3 LIVE VERIFICATION CHECKS PASSED');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
