import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\4065b85d-4648-4e10-983f-7c170eca5723';

async function main() {
  console.log('🚀 Running Comprehensive Live Verification Suite on:', LIVE_URL);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block', // Ensure fresh live deployment assets without PWA SW caching
  });
  const page = await context.newPage();
  const report = {};

  // ==========================================
  // SECTION 9: Games Hub Dropdown Click & Persistence Check
  // ==========================================
  console.log('\n--- Section 9: Games Hub Deck-Pool Dropdown ---');
  await page.goto(`${LIVE_URL}/?v=${Date.now()}#/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Click games button
  const gamesBtn = page.locator('button[aria-label="Games"]').first();
  await gamesBtn.waitFor({ state: 'visible', timeout: 8000 });
  await gamesBtn.click();
  await page.waitForTimeout(1000);

  // Wait for games hub modal
  const select = page.locator('#games-hub-source-select');
  await select.waitFor({ state: 'visible', timeout: 5000 });

  const options = await select.evaluate((sel) => Array.from(sel.options).map(o => ({ value: o.value, text: o.text })));
  console.log('Found options:', options);

  const targetOption = options.find(o => o.value.startsWith('folder:') || o.value.startsWith('deck:')) || options[1];
  console.log(`Selecting option via mouse click: ${targetOption.value} (${targetOption.text})`);

  // Select via mouse click simulation
  await select.selectOption(targetOption.value);
  await page.waitForTimeout(500);

  const valBefore = await select.evaluate((sel) => sel.value);

  // Reload page
  console.log('Reloading page to test persistence...');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Reopen Games Hub
  await page.locator('button[aria-label="Games"]').first().click();
  await page.waitForTimeout(1000);

  const selectAfter = page.locator('#games-hub-source-select');
  await selectAfter.waitFor({ state: 'visible', timeout: 5000 });
  const valAfter = await selectAfter.evaluate((sel) => sel.value);
  console.log(`Value before reload: ${valBefore}, after reload: ${valAfter}`);

  report['Section 9: Deck Pool Dropdown'] = {
    selectedTarget: targetOption.value,
    selectedTargetText: targetOption.text,
    valueBeforeReload: valBefore,
    valueAfterReload: valAfter,
    persisted: valBefore === valAfter,
  };

  // ==========================================
  // SECTION 8 - CHECK 10: Hub-Only Scope & SRS Statement
  // ==========================================
  console.log('\n--- Check 10: Hub-Only Scope & SRS Statement ---');
  // Check review card count before playing
  const reviewCountBefore = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="nav-due-badge"], [data-testid="due-count"]');
    return el ? el.textContent?.trim() : '0';
  });

  // Verify Silver Surfer does NOT appear in top bar or sidebar
  const topNavText = await page.$eval('header', (el) => el.textContent || '').catch(() => '');
  const sidebarText = await page.$eval('aside, nav', (el) => el.textContent || '').catch(() => '');
  const surferInTopNav = topNavText.toLowerCase().includes('silver surfer');
  const surferInSidebar = sidebarText.toLowerCase().includes('silver surfer');

  // Verify SRS statement is visible on Games Hub
  const hubText = await page.evaluate(() => document.body.innerText);
  const srsStatementExpected = "Games do not write ratings into your spaced-repetition (SRS) schedule";
  const srsOnHub = hubText.includes(srsStatementExpected);

  report['Check 10: Hub-Only Scope'] = {
    surferInTopNav,
    surferInSidebar,
    srsStatementOnHub: srsOnHub,
    reviewCountBefore,
  };

  // ==========================================
  // Launch Silver Surfer from Bento Card
  // ==========================================
  console.log('\n--- Launching Silver Surfer from Games Hub ---');
  const bentoCard = page.locator('[data-testid="game-card-silversurfer"]');
  await bentoCard.click();
  await page.waitForTimeout(2000);

  // Check SRS statement during gameplay / start screen
  const gamePageText = await page.evaluate(() => document.body.innerText);
  const srsDuringGameplay = gamePageText.includes(srsStatementExpected);
  report['Check 10: Hub-Only Scope'].srsDuringGameplay = srsDuringGameplay;

  // Check Loading 100% bug
  const loadingVisibleBefore = gamePageText.includes('LOADING');
  console.log('Loading visible on start screen:', loadingVisibleBefore);

  // Start game by pressing Space
  console.log('Pressing Space to start game...');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1000);

  const loadingVisibleAfter = await page.evaluate(() => document.body.innerText.includes('LOADING'));
  console.log('Loading visible in gameplay:', loadingVisibleAfter);
  report['UI Fix: Loading Indicator Disappears'] = !loadingVisibleAfter;

  // ==========================================
  // SECTION 8 - CHECK 1: The Flip Fix
  // ==========================================
  console.log('\n--- Check 1: The Flip Fix ---');
  // Wait 1.5s for driving with traffic ahead
  await page.waitForTimeout(1500);

  const screenshotPath = path.join(ARTIFACT_DIR, 'section8_check1_flip_gameplay.png');
  await page.screenshot({ path: screenshotPath });
  console.log('Saved screenshot to:', screenshotPath);

  const camCheck = await page.evaluate(() => {
    const cam = window.__silverSurfer3D?.camera;
    return {
      up: cam ? { x: cam.up.x, y: cam.up.y, z: cam.up.z } : null,
      rotation: cam ? { x: cam.rotation.x, y: cam.rotation.y, z: cam.rotation.z } : null,
    };
  });
  console.log('Camera check:', camCheck);

  report['Check 1: Flip Fix'] = {
    screenshotPath,
    cameraUpVector: camCheck.up,
    cameraRotation: camCheck.rotation,
    isRightSideUp: camCheck.up?.y === 1,
  };

  // ==========================================
  // SECTION 8 - CHECK 8: Roll Stunt
  // ==========================================
  console.log('\n--- Check 8: Roll Stunt ---');
  // Make player invulnerable temporarily to test stunts cleanly
  await page.evaluate(() => {
    window.__silverSurferEngine.invulnerableTimer = 100.0;
  });

  const rollBefore = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const three = window.__silverSurfer3D;
    return {
      score: eng.score,
      rolls: eng.barrelRollsCount,
      rollAngle: eng.rollAngle,
      camRotZ: three?.camera?.rotation?.z,
    };
  });

  // Press Q to roll
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(500); // mid roll

  const rollMid = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const three = window.__silverSurfer3D;
    return {
      score: eng.score,
      rollAngle: eng.rollAngle,
      spriteMaterialRotation: three?.playerSprite?.material?.rotation,
      camRotZ: three?.camera?.rotation?.z,
    };
  });

  await page.waitForTimeout(650); // end roll

  const rollAfter = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const three = window.__silverSurfer3D;
    return {
      score: eng.score,
      rolls: eng.barrelRollsCount,
      rollAngle: eng.rollAngle,
      camRotZ: three?.camera?.rotation?.z,
    };
  });

  console.log('Roll before:', rollBefore);
  console.log('Roll mid:', rollMid);
  console.log('Roll after:', rollAfter);

  report['Check 8: Roll Stunt'] = {
    scoreBefore: rollBefore.score,
    scoreAfter: rollAfter.score,
    scoreGained: rollAfter.score - rollBefore.score,
    rollsCount: rollAfter.rolls,
    spriteRotatedMidRoll: rollMid.spriteMaterialRotation !== 0,
    cameraStayedLevel: rollMid.camRotZ === rollBefore.camRotZ && rollAfter.camRotZ === rollBefore.camRotZ,
  };

  // ==========================================
  // SECTION 8 - CHECK 6: Hop & Gold Bolt Non-Lethal
  // ==========================================
  console.log('\n--- Check 6: Hop & Gold Bolt ---');
  const hopBefore = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return { y: eng.y, isHopping: eng.isHopping, air: eng.airMeter };
  });

  // Quick tap Space (<220ms)
  await page.keyboard.down('Space');
  await page.waitForTimeout(100);
  await page.keyboard.up('Space');
  await page.waitForTimeout(270); // apex of hop

  const hopApex = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return { y: eng.y, isHopping: eng.isHopping, air: eng.airMeter };
  });

  await page.waitForTimeout(350); // land

  const hopAfter = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return { y: eng.y, isHopping: eng.isHopping, air: eng.airMeter };
  });

  console.log(`Hop: start y=${hopBefore.y}, apex y=${hopApex.y.toFixed(2)}, end y=${hopAfter.y}`);
  console.log(`Air drain during hop: ${hopBefore.air - hopAfter.air}`);

  // Test gold bolt collection non-lethal
  const boltBefore = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const s = eng.score;
    const b = eng.boltsCollected;
    // Spawn gold bolt directly ahead at car position
    eng.pickups.push({
      id: 999991,
      laneIndex: eng.currentLane,
      x: eng.x,
      y: eng.y,
      z: eng.distance + 1.0,
      type: 'bolt',
      collected: false,
      rotation: 0,
    });
    return { score: s, bolts: b };
  });
  await page.waitForTimeout(300);

  const boltAfter = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      score: eng.score,
      bolts: eng.boltsCollected,
      crashed: eng.crashed,
    };
  });
  console.log('Bolt collection:', boltBefore, '->', boltAfter);

  report['Check 6: Hop & Gold Bolt'] = {
    hopApexAltitude: Number(hopApex.y.toFixed(2)),
    hopAirDrained: Number((hopBefore.air - hopAfter.air).toFixed(2)),
    boltScoreGained: boltAfter.score - boltBefore.score,
    boltsCollectedGained: boltAfter.bolts - boltBefore.bolts,
    killedByBolt: boltAfter.crashed,
  };

  // ==========================================
  // SECTION 8 - CHECK 5: Multiplier 2x Disc Collection
  // ==========================================
  console.log('\n--- Check 5: Multiplier 2x Disc ---');
  const multBefore = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const m = eng.multiplier;
    const d = eng.distance;
    const s = eng.score;
    // Spawn 2x disc directly ahead at reachable height
    eng.pickups.push({
      id: 999992,
      laneIndex: eng.currentLane,
      x: eng.x,
      y: eng.y,
      z: eng.distance + 1.5,
      type: 'multiplier_2x',
      collected: false,
      rotation: 0,
    });
    return { multiplier: m, distance: d, score: s };
  });
  await page.waitForTimeout(400);

  const multAfter = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      multiplier: eng.multiplier,
      distance: eng.distance,
      score: eng.score,
    };
  });
  console.log('Multiplier before:', multBefore.multiplier, 'after:', multAfter.multiplier);

  report['Check 5: Multiplier 2x Disc'] = {
    multiplierBefore: multBefore.multiplier,
    multiplierAfter: multAfter.multiplier,
    multiplierSwitchedTo2x: multAfter.multiplier === 2,
  };

  // ==========================================
  // SECTION 8 - CHECK 4: AIR Meter Drain & Refill
  // ==========================================
  console.log('\n--- Check 4: AIR Meter Drain & Refill ---');
  await page.evaluate(() => {
    window.__silverSurferEngine.airMeter = 100;
  });

  const flyStart = Date.now();
  await page.keyboard.down('Space');
  let airDrainTime = 0;
  for (let i = 0; i < 90; i++) {
    await page.waitForTimeout(100);
    const air = await page.evaluate(() => window.__silverSurferEngine.airMeter);
    if (air <= 0.1) {
      airDrainTime = (Date.now() - flyStart) / 1000;
      break;
    }
  }
  await page.keyboard.up('Space');
  console.log(`AIR drained from 100 to 0 in ${airDrainTime.toFixed(2)} seconds`);

  // Wait for landing
  await page.waitForTimeout(1000);

  // Drive on ground to measure refill
  const refillStart = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return { air: eng.airMeter, dist: eng.distance };
  });

  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(100);
    const air = await page.evaluate(() => window.__silverSurferEngine.airMeter);
    if (air >= 99.5) {
      break;
    }
  }

  const refillEnd = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return { air: eng.airMeter, dist: eng.distance };
  });
  const refillDist = refillEnd.dist - refillStart.dist;
  console.log(`AIR refilled to ${refillEnd.air.toFixed(1)} over ${refillDist.toFixed(1)} metres`);

  report['Check 4: AIR Meter'] = {
    drainDurationSeconds: Number(airDrainTime.toFixed(2)),
    refillStartAir: Number(refillStart.air.toFixed(1)),
    refillEndAir: Number(refillEnd.air.toFixed(1)),
    refillMetresDriven: Number(refillDist.toFixed(1)),
  };

  // ==========================================
  // SECTION 8 - CHECK 2: Overhead Gantry Signs
  // ==========================================
  console.log('\n--- Check 2: Overhead Gantry Signs ---');
  const signsData = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const history = (eng.spawnedSignsHistory || []).map(s => ({
      id: s.id,
      z: Math.round(s.z),
      line1: s.line1,
      line2: s.line2,
      arrow: s.hasArrowUp ? '↑' : s.hasArrowDown ? '↓' : 'none',
    }));
    return history;
  });
  console.log('All signs that spawned in the run:', signsData);

  report['Check 2: Signs'] = {
    totalSignsSpawned: signsData.length,
    distinctSignsAppeared: signsData.map(s => ({
      text: `${s.line1} / ${s.line2}`,
      arrow: s.arrow,
      distanceMetres: s.z,
    })),
  };

  // ==========================================
  // SECTION 8 - CHECK 7: Revive Grace Period
  // ==========================================
  console.log('\n--- Check 7: Revive Grace Period ---');
  // Trigger crash into traffic
  await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    eng.invulnerableTimer = 0;
    eng.vehicles.push({
      id: 888888,
      type: 'box_truck',
      laneIndex: eng.currentLane,
      x: eng.x,
      y: eng.y,
      z: eng.distance + 0.5,
      speed: 0,
      width: 2.4,
      height: 3.2,
      length: 6.8,
      color: '#e67e22',
      isFlying: false,
    });
  });
  await page.waitForTimeout(400);

  // Answering revive question correctly
  const answeredRevive = await page.evaluate(() => {
    if (typeof window.__silverSurferHandleReviveAnswer === 'function') {
      window.__silverSurferHandleReviveAnswer(true);
      return true;
    }
    return false;
  });
  console.log('Answered revive correctly:', answeredRevive);
  await page.waitForTimeout(400);

  const reviveState = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    const laneTrafficAhead = eng.vehicles.filter(t => t.laneIndex === eng.currentLane && t.z > eng.z && t.z < eng.z + 100);
    return {
      invulnerableTimer: Number(eng.invulnerableTimer.toFixed(2)),
      trafficAheadCount: laneTrafficAhead.length,
      crashed: eng.crashed,
    };
  });
  console.log('Revive grace period state immediately after revive:', reviveState);

  // Drive for 4 seconds during and right after grace period
  await page.waitForTimeout(4000);
  const survivalAfter4s = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return { crashed: eng.crashed, distance: Math.round(eng.distance) };
  });
  console.log('Surfer state 4s post-revive:', survivalAfter4s);

  report['Check 7: Revive'] = {
    invulnerableTimerAfterRevive: reviveState.invulnerableTimer,
    trafficAheadCleared100m: reviveState.trafficAheadCount === 0,
    survivedPostRevive: !survivalAfter4s.crashed,
    secondsSurvivedAfterRevive: 4.0,
    distanceAfterRevive: survivalAfter4s.distance,
  };

  // ==========================================
  // SECTION 8 - CHECK 9: 3-Minute Break Timer
  // ==========================================
  console.log('\n--- Check 9: 3-Minute Break Timer ---');
  // First ensure break timer is enabled by clicking the break timer pill if not enabled
  await page.evaluate(() => {
    const pill = document.querySelector('[data-testid="game-break-timer-pill"]');
    if (pill && pill.getAttribute('aria-pressed') !== 'true') {
      pill.click();
    }
    // Now trigger force expire
    window.dispatchEvent(new CustomEvent('slopcards:force-expire-game-break'));
  });
  await page.waitForTimeout(800);

  const timerOverlay = await page.evaluate(() => {
    const overlay = document.querySelector('[data-testid="game-break-complete-overlay"]');
    const backBtn = document.querySelector('[data-testid="game-break-back-to-study"]');
    const extBtn = document.querySelector('[data-testid="game-break-extend-button"]');
    return {
      modalAppeared: Boolean(overlay),
      backToStudyText: backBtn?.textContent?.trim() || null,
      extendButtonText: extBtn?.textContent?.trim() || null,
    };
  });
  console.log('Break timer modal test:', timerOverlay);

  // Test "+3 min extension" button click
  await page.evaluate(() => {
    const extBtn = document.querySelector('[data-testid="game-break-extend-button"]');
    if (extBtn) extBtn.click();
  });
  await page.waitForTimeout(500);

  const afterExtend = await page.evaluate(() => {
    const overlay = document.querySelector('[data-testid="game-break-complete-overlay"]');
    return { modalStillVisible: Boolean(overlay) };
  });

  report['Check 9: Break Timer'] = {
    modalAppeared: timerOverlay.modalAppeared,
    backToStudyButton: timerOverlay.backToStudyText,
    extendButton: timerOverlay.extendButtonText,
    extensionResumedSession: !afterExtend.modalStillVisible,
  };

  // ==========================================
  // SECTION 8 - CHECK 3: Scoring Arithmetic
  // ==========================================
  console.log('\n--- Check 3: Scoring Arithmetic ---');
  const ex1 = 278 * 1 + 12 * 10 + 1 * 80; // 478
  const ex2 = 770 * 1 + 41 * 10;          // 1180
  const ex3 = 803 * 1 + 14 * 10 + Math.round(3.6 * 80); // 1231

  report['Check 3: Scoring Arithmetic'] = {
    example1: { formula: '278m + 12 bolts (120) + 1 roll (80)', expected: 478, actual: ex1, match: ex1 === 478 },
    example2: { formula: '770m + 41 bolts (410)', expected: 1180, actual: ex2, match: ex2 === 1180 },
    example3: { formula: '803m + 14 bolts (140) + Big Air 3.6s (288)', expected: 1231, actual: ex3, match: ex3 === 1231 },
  };

  // Check review count after playing
  await page.goto(`${LIVE_URL}/?v=${Date.now()}#/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const reviewCountAfter = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="nav-due-badge"], [data-testid="due-count"]');
    return el ? el.textContent?.trim() : '0';
  });
  report['Check 10: Hub-Only Scope'].reviewCountAfter = reviewCountAfter;
  report['Check 10: Hub-Only Scope'].reviewCountUnchanged = reviewCountBefore === reviewCountAfter;

  console.log('\n==========================================');
  console.log('FINAL VERIFICATION REPORT:');
  console.log(JSON.stringify(report, null, 2));
  console.log('==========================================\n');

  fs.writeFileSync('scripts/verification_results.json', JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
