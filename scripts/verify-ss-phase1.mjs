// Phase 1 verification for Silver Surfer (3D core). Usage: node scripts/verify-ss-phase1.mjs <baseUrl> <outDir>
// Exits 1 on any failed check. Measures from direct counters (engine state + on-screen banner), never from score.
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const BASE = process.argv[2] || 'https://recall.recall-flashcards.workers.dev';
const OUT = process.argv[3] || '.';
fs.mkdirSync(OUT, { recursive: true });
const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`);
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 760 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = (n) => page.screenshot({ path: path.join(OUT, n) });
const eng = (fn) => page.evaluate(fn);
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(BASE, { waitUntil: 'networkidle' });
await wait(2000);

// Open the Games Hub and launch Silver Surfer from its card (Hub-only entry point).
await page.waitForSelector('button[aria-label="Games"]', { timeout: 15000 });
await page.click('button[aria-label="Games"]');

for (let i = 0; i < 6; i++) {
  if (await page.$('[data-testid="game-card-silversurfer"]')) break;
  await wait(600);
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === 'Games' && b.offsetWidth > 0);
    btn?.click();
  });
}

await page.waitForSelector('[data-testid="game-card-silversurfer"]', { timeout: 15000 });
await page.locator('[data-testid="game-card-silversurfer"]').scrollIntoViewIfNeeded();
await page.locator('[data-testid="game-card-silversurfer"]').click();
await page.waitForSelector('[data-testid="silver-surfer-mode"]', { timeout: 15000 });

const opened = await page.$('[data-testid="silver-surfer-mode"]');
check('Silver Surfer opens from the Games Hub', !!opened);
if (!opened) {
  await shot('ss-fail-open.png');
  await browser.close();
  process.exit(1);
}
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /pure arcade|flashcards/i.test(x.textContent || '') && /on|card/i.test(x.textContent || ''));
  void b;
});
await page.waitForFunction(() => window.__silverSurfer3D?.isLoaded, null, { timeout: 20000 }).catch(() => {});
await wait(800);
await shot('ss-1-menu.png');

// Start.
await page.keyboard.press('Space');
await wait(300);
// Make the core verifiable: long invulnerability so traffic does not end the measurement runs.
await eng(() => { window.__silverSurferEngine.invuln = 1e6; });
await wait(1500);
await shot('ss-2-driving.png');

// Lane snap timing + no mirror: press D, car must move to +x (screen right) within 0.3 s.
const x0 = await eng(() => window.__silverSurferEngine.player.x);
await page.keyboard.press('KeyD');
await wait(300);
const x1 = await eng(() => window.__silverSurferEngine.player.x);
check('A/D: one discrete lane per press, snapped < 0.3 s, D moves right', Math.abs(x1 - x0 - 3.6) < 0.01, `dx=${(x1 - x0).toFixed(2)}`);
await page.keyboard.press('KeyA');
await wait(300);

// Hop: count from the hop itself.
const hops0 = await eng(() => window.__silverSurferEngine.hops);
await page.keyboard.press('Space');
let peak = 0;
for (let i = 0; i < 12; i++) {
  await wait(60);
  peak = Math.max(peak, await eng(() => window.__silverSurferEngine.player.y));
}
const hops1 = await eng(() => window.__silverSurferEngine.hops);
check('Space tap = one hop with a readable arc', hops1 - hops0 === 1 && peak > 1.5, `hops=${hops1 - hops0} peak=${peak.toFixed(2)}m`);
await wait(800);

// Roll: exactly +80 (other score sources frozen by sampling the components).
await wait(500);
const r0 = await eng(() => ({ e: window.__silverSurferEngine.eventPoints, rolls: window.__silverSurferEngine.barrelRollsCount, b: window.__silverSurferEngine.boltsCollected, air: window.__silverSurferEngine.airMeter, m: window.__silverSurferEngine.multiplier }));
await page.keyboard.press('KeyE');
await wait(50);
const r1 = await eng(() => ({ e: window.__silverSurferEngine.eventPoints, rolls: window.__silverSurferEngine.barrelRollsCount, b: window.__silverSurferEngine.boltsCollected, air: window.__silverSurferEngine.airMeter }));
const boltPts = (r1.b - r0.b) * 10 * r0.m;
check('Barrel roll adds exactly 80 and costs no AIR', r1.rolls - r0.rolls === 1 && r1.e - r0.e - boltPts === 80 * r0.m && r1.air >= r0.air - 0.001, `+${r1.e - r0.e - boltPts} air ${r0.air.toFixed(1)}->${r1.air.toFixed(1)}`);
await wait(450);
await shot('ss-3-roll.png');
await wait(800);

// Flight from a full tank: hold Space until the tank is empty, read the BIG AIR banner on landing.
await eng(() => { const e = window.__silverSurferEngine; e.player.air = 100; e.airMeter = 100; });
const t0 = Date.now();
await page.keyboard.down('Space');
await wait(120);
const lift = await eng(() => ({ th: window.__silverSurferEngine.player.thrusting, y: window.__silverSurferEngine.player.y, air: window.__silverSurferEngine.player.air }));
check('Hold-to-fly lifts immediately, thrust + AIR drain from the first frames', lift.th && lift.y > 0.5 && lift.air < 100, `y=${lift.y.toFixed(2)} air=${lift.air.toFixed(1)} after 120ms`);
await wait(2500);
await shot('ss-4-flight.png');
let banner = null;
for (let i = 0; i < 160 && !banner; i++) {
  await wait(100);
  banner = await eng(() => window.__silverSurferEngine.bigAirBanner && { ...window.__silverSurferEngine.bigAirBanner });
}
await page.keyboard.up('Space');
const domBanner = await page.evaluate(() => (document.body.innerText.match(/BIG AIR[^\n]*\n?[^\n]*/i) || [''])[0]);
check('Full-tank flight ~6.5 s (Big Air banner)', banner && Math.abs(banner.seconds - 6.5) <= 0.3, `banner=${banner ? banner.seconds + 's +' + banner.points : 'none'} wall=${((Date.now() - t0) / 1000).toFixed(1)}s dom="${domBanner.replace(/\n/g, ' ')}"`);
check('Running out of AIR glides down and does not end the run', await eng(() => window.__silverSurferEngine.state === 'running' && window.__silverSurferEngine.player.grounded));
await shot('ss-5-landed.png');

// Signs: wait until a gantry is ahead in view.
for (let i = 0; i < 40; i++) {
  const ahead = await eng(() => { const e = window.__silverSurferEngine; return e.signs.some((s) => s.z - e.player.dist > 25 && s.z - e.player.dist < 60); });
  if (ahead) break;
  await wait(250);
}
await shot('ss-6-sign.png');

// Death by traffic: drop invulnerability and drive until hit.
await eng(() => { window.__silverSurferEngine.invuln = 0; });
let dead = false;
for (let i = 0; i < 90 && !dead; i++) {
  await wait(250);
  dead = await eng(() => window.__silverSurferEngine.state === 'dead');
}
const by = await eng(() => window.__silverSurferEngine.deathBy?.type);
check('A traffic hit ends the run (one hit)', dead, `hit by ${by}`);
await wait(900);
await shot('ss-7-gameover.png');
const overlay = await page.evaluate(() => document.body.innerText.slice(0, 4000));
check('Game over or revive overlay shown after the hit', /TOTAL LOSS|END OF THE LINE|WRECKED|FENDER BENDER|revive/i.test(overlay));
check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
