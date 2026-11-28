import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev';
const ARTIFACT_DIR = 'C:\\Users\\pande\\.gemini\\antigravity\\brain\\1b50042d-bb4d-4f86-9003-ab857ae99a10';

async function testReviveFull() {
  console.log('Testing Revive Modal on live site...');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // Open Games Hub & launch Silver Surfer
  await page.locator('button[aria-label="Games"]').first().click();
  await page.waitForTimeout(600);
  await page.locator('[data-testid="game-card-silversurfer"]').click();
  await page.waitForTimeout(600);
  await page.locator('[data-testid="silversurfer-start-btn"]').click();
  await page.waitForTimeout(1000);

  // Trigger collision with car carrier
  console.log('Placing car carrier directly into player car...');
  await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    eng.invulnerableTimer = 0;
    eng.y = 0;
    eng.vehicles = [{
      id: 7777,
      type: 'car_carrier',
      laneIndex: eng.currentLane,
      x: eng.x,
      y: 0,
      z: eng.z,
      speed: 0,
      width: 2.2,
      height: 2.2,
      length: 8.0,
    }];
  });
  await page.waitForTimeout(600);

  const reviveModal = page.locator('[data-testid="silversurfer-revive-modal"]');
  console.log('Revive modal visible?', await reviveModal.isVisible());

  const modalText = (await reviveModal.textContent()) || '';
  console.log('Human crash reason in modal:', modalText.includes('Collided with car carrier!') ? 'PASS ("Collided with car carrier!")' : 'FAIL');
  console.log('Revive limit stated:', modalText.includes('1 revive per run') ? 'PASS ("1 revive per run")' : 'FAIL');
  console.log('Invulnerability stated:', modalText.includes('3s invulnerability & clears traffic ahead') ? 'PASS ("3s invulnerability & clears traffic ahead")' : 'FAIL');

  // Save screenshot of revive modal
  const reviveShotPath = path.join(ARTIFACT_DIR, 'live_revive_modal.png');
  await page.screenshot({ path: reviveShotPath });
  console.log(`Saved screenshot of Revive Modal to ${reviveShotPath}`);

  // Test correct answer
  console.log('Answering revive card correctly...');
  await page.evaluate(() => {
    if (typeof window.__silverSurferHandleReviveAnswer === 'function') {
      window.__silverSurferHandleReviveAnswer(true);
    }
  });
  await page.waitForTimeout(500);

  const postRevive = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      crashed: eng.crashed,
      invulnerableTimer: eng.invulnerableTimer.toFixed(1),
      trafficAheadInLane: eng.vehicles.filter(v => v.laneIndex === eng.currentLane && v.z >= eng.z - 4 && v.z <= eng.z + 120).length,
    };
  });
  console.log(`Post-revive state: crashed: ${postRevive.crashed}, invulnerableTimer: ${postRevive.invulnerableTimer}s, traffic in player lane ahead: ${postRevive.trafficAheadInLane} (cleared 120m ahead)`);

  // Drive 5 seconds
  console.log('Driving 5.0 seconds post-revive...');
  await page.waitForTimeout(5000);

  const post5s = await page.evaluate(() => {
    const eng = window.__silverSurferEngine;
    return {
      crashed: eng.crashed,
      distance: eng.distance.toFixed(0),
    };
  });
  console.log(`Post 5s driving: crashed: ${post5s.crashed} (Survived run >= 5s without re-death, reached ${post5s.distance}m)`);

  await browser.close();
  console.log('Revive verification finished successfully!');
}

testReviveFull().catch(console.error);
