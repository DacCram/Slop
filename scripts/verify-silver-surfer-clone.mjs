import { chromium } from 'playwright-core';
import { join } from 'node:path';

const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\1ab91dae-865c-4e68-9afe-d14bc21c56bb';
const URL = process.env.SS_URL || 'http://localhost:4173/';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const HEADLINES = ['TOTAL LOSS', 'END OF THE LINE', 'WRECKED', 'FENDER BENDER'];

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });

  console.log('1. Loading Menu at', URL);
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('h1');

  const titleText = await page.title();
  assert(titleText === 'Silver Surfer', `Document title is "${titleText}", expected "Silver Surfer"`);

  const menuText = await page.locator('body').innerText();
  assert(menuText.includes('SILVER') && menuText.includes('SURFER'), 'Missing SILVER SURFER heading');
  assert(menuText.includes('Traffic is a ground-level problem.'), 'Missing menu tagline');
  assert(menuText.includes('PRESS SPACE TO START'), 'Missing PRESS SPACE TO START');
  assert(menuText.includes('BEST 0'), 'Missing BEST 0 on initial run');
  assert(
    menuText.includes('W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL'),
    `Footer mismatch: ${menuText}`,
  );

  // Verify 3D renderer state
  const rState = await page.evaluate(() => {
    const r = window.__silverSurfer3D;
    return {
      loaded: Boolean(r?.isLoaded),
      hasCar: Boolean(r?.playerCar?.root),
      exhaustCount: r?.playerCar?.flames?.children?.length ?? 0,
      hasSun: Boolean(r?.sun?.visible),
      signCount: r?.signMats?.length ?? 0,
    };
  });
  assert(rState.loaded && rState.hasCar && rState.exhaustCount === 4 && rState.hasSun && rState.signCount === 6,
    `3D Renderer state incomplete: ${JSON.stringify(rState)}`);

  await page.waitForTimeout(350);
  await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_1_menu_sunset.png') });
  console.log('Saved ss_1_menu_sunset.png');

  // 2. Start run with Space
  await page.keyboard.press('Space');
  await page.waitForTimeout(350);
  const playHudText = await page.locator('body').innerText();
  for (const label of ['SCORE', 'x1', 'AIR', 'ROLL L', 'ROLL R', 'DIVE', 'ACCELERATE', 'FLY']) {
    assert(playHudText.includes(label), `Missing HUD item "${label}"`);
  }
  await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_2_ground_3d_look.png') });
  console.log('Saved ss_2_ground_3d_look.png');

  // Verify lane snapping (starts at lane 2 of 0..4 = lane 3 of 5)
  const lane0 = await page.evaluate(() => window.__silverSurferApp.getRun().player.lane);
  assert(lane0 === 2, `Expected center lane 2, got ${lane0}`);
  await page.keyboard.press('KeyA');
  await page.waitForTimeout(250);
  const laneL = await page.evaluate(() => window.__silverSurferApp.getRun().player.lane);
  assert(laneL === 1, `Expected lane 1 after A, got ${laneL}`);
  await page.keyboard.press('KeyD');
  await page.waitForTimeout(250);
  const laneR = await page.evaluate(() => window.__silverSurferApp.getRun().player.lane);
  assert(laneR === 2, `Expected lane 2 after D, got ${laneR}`);

  // Verify Barrel Roll (+80 points, 0 AIR cost)
  const airBeforeRoll = await page.evaluate(() => window.__silverSurferApp.getRun().player.air);
  const rollsBefore = await page.evaluate(() => window.__silverSurferApp.getRun().barrelRollsCount);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(200);
  const midRoll = await page.evaluate(() => {
    const r = window.__silverSurferApp.getRun();
    return { air: r.player.air, rolls: r.barrelRollsCount, angle: r.player.rollAngle, rollT: r.player.rollT };
  });
  assert(midRoll.rolls === rollsBefore + 1, 'Barrel roll count did not increment');
  assert(Math.abs(midRoll.air - airBeforeRoll) < 0.01, `Barrel roll cost AIR: ${airBeforeRoll} -> ${midRoll.air}`);
  assert(midRoll.rollT > 0 && Math.abs(midRoll.angle) > 0.1, 'Barrel roll rotation not active');
  await page.waitForTimeout(950);

  // Verify Space tap hop
  await page.keyboard.down('Space');
  await page.waitForTimeout(55);
  await page.keyboard.up('Space');
  await page.waitForTimeout(160);
  const hopState = await page.evaluate(() => {
    const p = window.__silverSurferApp.getRun().player;
    return { y: p.y, grounded: p.grounded };
  });
  assert(hopState.y > 0.4 && !hopState.grounded, `Space tap hop did not lift: ${JSON.stringify(hopState)}`);
  await page.waitForTimeout(900);

  // 3. Verify Flight + Thrusters + Camera pull-back & Big Air landing + AIR refill
  // Keep run safe during flight test by climbing high cleanly; avoid crash during flight demo
  const groundCam = await page.evaluate(() => ({
    y: window.__silverSurfer3D.camera.position.y,
    z: window.__silverSurfer3D.camera.position.z,
  }));

  await page.keyboard.down('Space');
  await page.waitForTimeout(1800);
  const flightInfo = await page.evaluate(() => {
    const r = window.__silverSurfer3D;
    const run = window.__silverSurferApp.getRun();
    return {
      y: run.player.y,
      air: run.player.air,
      thrusting: run.player.thrusting,
      flamesVisible: Boolean(r.playerCar?.flames?.visible),
      camY: r.camera.position.y,
      camZ: r.camera.position.z,
    };
  });
  assert(flightInfo.thrusting && flightInfo.flamesVisible, `Thrusters should be visible in flight: ${JSON.stringify(flightInfo)}`);
  assert(flightInfo.y > 3.5, `Car should be flying high, y=${flightInfo.y}`);
  assert(flightInfo.air < 95, `AIR should drain during flight, air=${flightInfo.air}`);
  assert(flightInfo.camY > groundCam.y + 1.5 && flightInfo.camZ > groundCam.z + 1.5,
    `Camera should pull back and up in flight: ground=${JSON.stringify(groundCam)}, fly=${JSON.stringify(flightInfo)}`);

  await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_3_flight_thrusters.png') });
  console.log('Saved ss_3_flight_thrusters.png');

  // Hold Space until AIR drains down (~6.5 seconds from full), steering cleanly into clearest lane
  const flyStartMs = Date.now();
  const flyStartAir = flightInfo.air;
  for (let i = 0; i < 40; i++) {
    const steer = await page.evaluate(() => {
      const run = window.__silverSurferApp.getRun();
      if (run.state === 'dead') return 0;
      const p = run.player;
      const isBlocked = (lane) =>
        run.vehicles.some(
          (v) =>
            v.lane === lane &&
            v.z - p.dist > -4 &&
            v.z - p.dist < 50 &&
            p.y < v.y + 4.5 &&
            p.y + 2 > v.y - 1.5,
        );
      if (!isBlocked(p.lane)) return 0;
      for (const cand of [p.lane - 1, p.lane + 1, p.lane - 2, p.lane + 2]) {
        if (cand >= 0 && cand <= 4 && !isBlocked(cand)) return cand - p.lane;
      }
      return 0;
    });
    if (steer < 0) await page.keyboard.press('KeyA');
    if (steer > 0) await page.keyboard.press('KeyD');
    await page.waitForTimeout(180);
    const st = await page.evaluate(() => ({
      air: window.__silverSurferApp.getRun().player.air,
      dead: window.__silverSurferApp.getRun().state === 'dead',
    }));
    assert(!st.dead, 'Unexpected mid-flight collision during empty-tank glide test');
    if (st.air <= 0.1) break;
  }
  const drainSec = (Date.now() - flyStartMs) / 1000 + 1.8;
  console.log(`Full tank flight duration measured ~${drainSec.toFixed(2)}s (initial fly air sample ${flyStartAir.toFixed(1)})`);
  await page.keyboard.up('Space');

  // Confirm AIR empty does not end run and car glides gently to land + triggers BIG AIR banner
  let sawBanner = false;
  let bannerText = '';
  for (let i = 0; i < 30; i++) {
    const steer = await page.evaluate(() => {
      const run = window.__silverSurferApp.getRun();
      const p = run.player;
      const isBlocked = (lane) =>
        run.vehicles.some(
          (v) => v.lane === lane && v.z - p.dist > -4 && v.z - p.dist < 55 && p.y < v.y + 5.0,
        );
      if (!isBlocked(p.lane)) return 0;
      for (const cand of [p.lane - 1, p.lane + 1]) {
        if (cand >= 0 && cand <= 4 && !isBlocked(cand)) return cand - p.lane;
      }
      return 0;
    });
    if (steer < 0) await page.keyboard.press('KeyA');
    if (steer > 0) await page.keyboard.press('KeyD');
    await page.waitForTimeout(150);
    const st = await page.evaluate(() => {
      const run = window.__silverSurferApp.getRun();
      return { phase: window.__silverSurferApp.getPhase(), banner: run.bigAirBanner, grounded: run.player.grounded, air: run.player.air };
    });
    assert(st.phase === 'playing', `Empty AIR glide or landing should not end run (phase=${st.phase})`);
    if (st.banner) {
      sawBanner = true;
      bannerText = await page.locator('body').innerText();
      await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_4_big_air_landing.png') });
      console.log('Saved ss_4_big_air_landing.png', st.banner);
      break;
    }
  }
  assert(sawBanner && /BIG AIR \d+\.\dS/.test(bannerText), `Missing BIG AIR banner after high flight: ${bannerText}`);

  // Confirm AIR refills on ground at ~100/700m
  const airStartSample = await page.evaluate(() => {
    const r = window.__silverSurferApp.getRun();
    return { air: r.player.air, dist: r.distance };
  });
  await page.waitForTimeout(1200);
  const airEndSample = await page.evaluate(() => {
    const r = window.__silverSurferApp.getRun();
    return { air: r.player.air, dist: r.distance };
  });
  assert(airEndSample.air > airStartSample.air, `AIR should refill on ground: ${JSON.stringify(airStartSample)} -> ${JSON.stringify(airEndSample)}`);
  console.log('Ground AIR refill measured:', {
    dAir: +(airEndSample.air - airStartSample.air).toFixed(2),
    dDist: +(airEndSample.dist - airStartSample.dist).toFixed(1),
  });

  // 4. Pause & Resume test (P)
  const distBeforePause = await page.evaluate(() => window.__silverSurferApp.getRun().distance);
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(250);
  const pauseText = await page.locator('body').innerText();
  assert(pauseText.includes('PAUSED'), 'Missing PAUSED headline');
  assert(pauseText.includes('The traffic will wait. It always does.'), 'Missing pause subcopy');
  assert(pauseText.includes('RESUME') && pauseText.includes('PRESS P TO RESUME'), 'Missing RESUME / PRESS P TO RESUME');
  await page.waitForTimeout(400);
  const distDuringPause = await page.evaluate(() => window.__silverSurferApp.getRun().distance);
  assert(Math.abs(distDuringPause - distBeforePause) < 0.001, 'Distance advanced while paused');
  await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_6_pause.png') });
  console.log('Saved ss_6_pause.png');

  await page.keyboard.press('KeyP');
  await page.waitForTimeout(200);
  assert((await page.evaluate(() => window.__silverSurferApp.getPhase())) === 'playing', 'Did not resume on P');

  // 5. Steer into bolts & a purple 2x disc + spot overhead gantry sign in screenshot ss_5_pickups_and_signs.png
  let capturedPickups = false;
  let collectedBolt = false;
  let collected2x = false;
  const maxSteps = 220;
  for (let step = 0; step < maxSteps; step++) {
    const plan = await page.evaluate(() => {
      const run = window.__silverSurferApp.getRun();
      const p = run.player;
      const upcomingDisc = run.discs.find((d) => d.z - p.dist > -1 && d.z - p.dist < 90);
      const upcomingBolt = run.bolts.find((b) => b.z - p.dist > 1 && b.z - p.dist < 55);
      const upcomingSign = run.signs.find((s) => s.z - p.dist > 12 && s.z - p.dist < 60);
      const isBlocked = (lane) =>
        run.vehicles.some(
          (v) =>
            v.lane === lane &&
            v.z - p.dist > -3 &&
            v.z - p.dist < 42 &&
            p.y < v.y + 4.5 &&
            p.y + 2.0 > v.y - 1.5,
        );

      let wantLane = p.lane;
      let wantFly = false;
      if (upcomingDisc && p.air > 4) {
        wantLane = upcomingDisc.lane;
        const dz = upcomingDisc.z - p.dist;
        wantFly = dz < 48 && dz > -1 && p.y < upcomingDisc.y + 0.6;
      } else if (upcomingBolt) {
        wantLane = upcomingBolt.lane;
      }

      if (isBlocked(wantLane) && !wantFly) {
        for (const cand of [p.lane, p.lane - 1, p.lane + 1, p.lane - 2, p.lane + 2]) {
          if (cand >= 0 && cand <= 4 && !isBlocked(cand)) {
            wantLane = cand;
            break;
          }
        }
      }

      return {
        phase: window.__silverSurferApp.getPhase(),
        lane: p.lane,
        wantLane,
        wantFly,
        bolts: run.boltsCollected,
        mult: run.multiplier,
        hasVisibleSignAndPickup: Boolean(upcomingSign && (run.bolts.length > 0 || run.discs.length > 0)),
        hasActive2x: run.multiplier === 2,
      };
    });
    if (plan.phase !== 'playing') break;
    if (plan.bolts > 0) collectedBolt = true;
    if (plan.mult === 2) collected2x = true;
    if (plan.wantLane < plan.lane) await page.keyboard.press('KeyA');
    else if (plan.wantLane > plan.lane) await page.keyboard.press('KeyD');
    if (plan.wantFly) await page.keyboard.down('Space');
    else await page.keyboard.up('Space');

    if (!capturedPickups && plan.hasVisibleSignAndPickup) {
      await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_5_pickups_and_signs.png') });
      capturedPickups = true;
      console.log('Saved ss_5_pickups_and_signs.png');
    }
    if (plan.hasActive2x) {
      await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_5b_2x_active.png') });
      console.log('Saved ss_5b_2x_active.png (x2 HUD badge active!)');
    }
    if (collectedBolt && collected2x && capturedPickups) break;
    await page.waitForTimeout(100);
  }
  await page.keyboard.up('Space');
  if (!capturedPickups) {
    await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_5_pickups_and_signs.png') });
    console.log('Saved ss_5_pickups_and_signs.png (fallback frame)');
  }
  console.log(`Pickups observed -> boltCollected=${collectedBolt}, collected2x=${collected2x}`);
  assert(collectedBolt, 'Failed to collect at least one gold bolt');
  assert(collected2x, 'Failed to collect purple 2x disc');

  // 6. Verify instant 1-hit collision -> crash flip -> Game Over & reload BEST persistence
  if ((await page.evaluate(() => window.__silverSurferApp.getPhase())) === 'playing') {
    for (let i = 0; i < 80; i++) {
      const targetLane = await page.evaluate(() => {
        const run = window.__silverSurferApp.getRun();
        const p = run.player;
        const v = run.vehicles.find((veh) => !veh.flying && veh.z - p.dist > 3 && veh.z - p.dist < 90);
        return v ? v.lane : p.lane;
      });
      const curLane = await page.evaluate(() => window.__silverSurferApp.getRun().player.lane);
      if (targetLane < curLane) await page.keyboard.press('KeyA');
      else if (targetLane > curLane) await page.keyboard.press('KeyD');
      await page.waitForTimeout(130);
      if ((await page.evaluate(() => window.__silverSurferApp.getPhase())) === 'dead') break;
    }
  }

  assert((await page.evaluate(() => window.__silverSurferApp.getPhase())) === 'dead', 'Failed to trigger 1-hit crash');
  await page.waitForSelector('button:has-text("RETRY")', { timeout: 6000 });
  await page.waitForTimeout(200);

  const gameOverText = await page.locator('body').innerText();
  const hasHeadline = HEADLINES.some((h) => gameOverText.includes(h));
  assert(hasHeadline, `Game Over missing valid headline: ${gameOverText}`);
  assert(gameOverText.includes('RETRY') && gameOverText.includes('SPACE TO GO AGAIN'),
    `Game Over missing RETRY / SPACE TO GO AGAIN: ${gameOverText}`);
  assert(gameOverText.includes('BEST') && gameOverText.includes('DISTANCE') && gameOverText.includes('BOLTS') && gameOverText.includes('BEST COMBO'),
    `Game Over missing stats fields: ${gameOverText}`);
  const finalScore = await page.evaluate(() => window.__silverSurferApp.getRun().score);
  assert(finalScore > 0, `Expected positive score, got ${finalScore}`);

  await page.screenshot({ path: join(ARTIFACT_DIR, 'ss_7_game_over.png') });
  console.log('Saved ss_7_game_over.png');

  // Verify BEST persists across reload
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('h1');
  const reloadedMenu = await page.locator('body').innerText();
  assert(reloadedMenu.includes(`BEST ${finalScore}`), `Expected persisted BEST ${finalScore} after reload, got: ${reloadedMenu}`);

  assert(errors.length === 0, `Console/Page errors occurred:\n${errors.join('\n')}`);
  console.log('ALL PLAYWRIGHT CHECKS PASSED! Best score persisted:', finalScore);
  await browser.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
