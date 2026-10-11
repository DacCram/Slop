import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const SCREENSHOT_DIR = path.resolve('./verification-record');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function runThemeVerification() {
  console.log('🚀 Starting Theme System Verification with:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 860 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  const logs = [];
  page.on('console', (msg) => logs.push(`[Console ${msg.type()}] ${msg.text()}`));

  try {
    console.log('📍 1. Navigating to http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    // Initial check: default should be dark & indigo
    const initialHtml = await page.evaluate(() => ({
      mode: document.documentElement.getAttribute('data-mode'),
      theme: document.documentElement.getAttribute('data-theme'),
      classList: Array.from(document.documentElement.classList),
      accentPrimary: getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim(),
      bgApp: getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim(),
    }));
    console.log('✓ Initial Theme State:', initialHtml);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'theme-01-dark-indigo.png'), fullPage: false });

    // Open Theme Picker
    console.log('📍 2. Opening Theme Picker Popover...');
    const themeBtn = page.locator('button[aria-label="Theme & palette settings"]');
    await themeBtn.waitFor({ state: 'visible', timeout: 5000 });
    await themeBtn.click();
    await page.waitForTimeout(400);

    const themePopover = page.locator('text=Appearance');
    await themePopover.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Theme Picker popover visible:', await themePopover.isVisible());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'theme-02-picker-open.png'), fullPage: false });

    // Switch to dark mode first to ensure dark mode presets are tested consistently
    await page.locator('button:has-text("Dark")').click();
    await page.waitForTimeout(200);

    // Presets to test in Dark Mode
    const darkPresets = [
      { id: 'cyan', label: 'Raycast Cyber', expectedAccent: '#0ea5e9' },
      { id: 'emerald', label: 'Mint Matrix', expectedAccent: '#10b981' },
      { id: 'amber', label: 'Solar Warmth', expectedAccent: '#f59e0b' },
      { id: 'rose', label: 'Crimson Ruby', expectedAccent: '#f43f5e' },
      { id: 'monochrome', label: 'Brutalist Mono', expectedAccent: '#ffffff' },
      { id: 'indigo', label: 'Linear Indigo', expectedAccent: '#6366f1' },
    ];

    console.log('📍 3. Testing Dark Mode Preset Swaps...');
    for (const preset of darkPresets) {
      console.log(`  -> Switching to ${preset.label} (${preset.id})...`);
      if (!(await themePopover.isVisible())) {
        await themeBtn.click();
        await page.waitForTimeout(300);
      }

      const presetBtn = page.locator(`button:has-text("${preset.label}")`);
      await presetBtn.click();
      await page.waitForTimeout(300);

      const state = await page.evaluate(() => ({
        mode: document.documentElement.getAttribute('data-mode'),
        theme: document.documentElement.getAttribute('data-theme'),
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim(),
      }));
      console.log(`    State: mode=${state.mode}, theme=${state.theme}, accent=${state.accent}`);

      if (state.theme !== preset.id) {
        throw new Error(`Expected data-theme="${preset.id}", got "${state.theme}"`);
      }
      if (state.accent.toLowerCase() !== preset.expectedAccent.toLowerCase()) {
        throw new Error(`Expected accent "${preset.expectedAccent}", got "${state.accent}"`);
      }

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `theme-dark-${preset.id}.png`), fullPage: false });
    }

    console.log('📍 4. Testing Light Mode & Presets...');
    if (!(await themePopover.isVisible())) {
      await themeBtn.click();
      await page.waitForTimeout(300);
    }

    // Switch to Light mode
    const lightBtn = page.locator('button:has-text("Light")');
    await lightBtn.click();
    await page.waitForTimeout(300);

    const lightState = await page.evaluate(() => ({
      mode: document.documentElement.getAttribute('data-mode'),
      theme: document.documentElement.getAttribute('data-theme'),
      hasDarkClass: document.documentElement.classList.contains('dark'),
      bgApp: getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim(),
      textPrimary: getComputedStyle(document.documentElement).getPropertyValue('--text-primary').trim(),
    }));
    console.log('✓ Light Mode State:', lightState);
    if (lightState.mode !== 'light' || lightState.hasDarkClass) {
      throw new Error(`Light mode failed: mode=${lightState.mode}, hasDarkClass=${lightState.hasDarkClass}`);
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'theme-light-indigo.png'), fullPage: false });

    // Presets in light mode
    const lightPresets = [
      { id: 'cyan', label: 'Raycast Cyber', expectedAccent: '#0284c7' },
      { id: 'emerald', label: 'Mint Matrix', expectedAccent: '#059669' },
      { id: 'amber', label: 'Solar Warmth', expectedAccent: '#d97706' },
      { id: 'rose', label: 'Crimson Ruby', expectedAccent: '#e11d48' },
      { id: 'monochrome', label: 'Brutalist Mono', expectedAccent: '#09090b' },
    ];

    for (const preset of lightPresets) {
      if (!(await themePopover.isVisible())) {
        await themeBtn.click();
        await page.waitForTimeout(300);
      }
      await page.locator(`button:has-text("${preset.label}")`).click();
      await page.waitForTimeout(300);

      const state = await page.evaluate(() => ({
        mode: document.documentElement.getAttribute('data-mode'),
        theme: document.documentElement.getAttribute('data-theme'),
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim(),
        bgApp: getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim(),
      }));
      console.log(`    Light Preset ${preset.id}: mode=${state.mode}, theme=${state.theme}, bg=${state.bgApp}, accent=${state.accent}`);

      if (state.accent.toLowerCase() !== preset.expectedAccent.toLowerCase()) {
        throw new Error(`Expected accent "${preset.expectedAccent}", got "${state.accent}"`);
      }

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `theme-light-${preset.id}.png`), fullPage: false });
    }

    // Test LocalStorage persistence & reload
    console.log('📍 5. Testing LocalStorage Persistence & Reload...');
    const storageValues = await page.evaluate(() => ({
      mode: localStorage.getItem('recall.theme.mode'),
      preset: localStorage.getItem('recall.theme.preset'),
      legacy: localStorage.getItem('recall.theme'),
    }));
    console.log('✓ LocalStorage contents before reload:', storageValues);

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    const afterReload = await page.evaluate(() => ({
      mode: document.documentElement.getAttribute('data-mode'),
      theme: document.documentElement.getAttribute('data-theme'),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim(),
    }));
    console.log('✓ State after reload:', afterReload);
    if (afterReload.mode !== storageValues.mode || afterReload.theme !== storageValues.preset) {
      throw new Error(`Theme state did not persist across reload!`);
    }

    // Switch back to Dark Linear Indigo as the default
    console.log('📍 6. Resetting to Dark Linear Indigo...');
    const themeBtnAfter = page.locator('button[aria-label="Theme & palette settings"]');
    await themeBtnAfter.click();
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Dark")').click();
    await page.waitForTimeout(200);
    await page.locator('button:has-text("Linear Indigo")').click();
    await page.waitForTimeout(300);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'theme-final-default.png'), fullPage: false });

    console.log('🎉 ALL THEME SYSTEM TESTS PASSED SUCCESSFULLY!');
  } catch (err) {
    console.error('❌ Theme Verification Failed:', err);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'theme-error.png'), fullPage: false }).catch(() => {});
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runThemeVerification();
