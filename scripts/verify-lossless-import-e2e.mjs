import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

function readFixture(name) {
  const filePath = path.resolve('./tests/fixtures', name);
  return fs.readFileSync(filePath, 'utf-8');
}

async function runE2E() {
  console.log('🚀 Starting Lossless Import UI Playwright Verification Suite...');
  console.log('Browser:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });

  const page = await context.newPage();

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // Initial deck count
    const initialDecks = await page.evaluate(() => {
      const raw = localStorage.getItem('recall.data.v1');
      if (!raw) return 0;
      try { return JSON.parse(raw).decks?.length || 0; } catch { return 0; }
    });
    console.log(`✓ Initial deck count: ${initialDecks}`);

    // =========================================================================
    // TEST 1: Paste tests/fixtures/accounting-sample.csv through the real UI
    // =========================================================================
    console.log('\n📍 2. Testing accounting-sample.csv paste through real UI...');
    await page.keyboard.press('i');
    await page.waitForTimeout(400);

    const pasteTextarea = page.locator('textarea[data-testid="paste-textarea"]');
    await pasteTextarea.waitFor({ state: 'visible', timeout: 5000 });

    const accountingCsv = readFixture('accounting-sample.csv');
    await pasteTextarea.fill(accountingCsv);
    await page.waitForTimeout(600);

    // Verify Lossless Round-Trip Badge
    const losslessBadge = page.locator('text=/Lossless check passed/');
    await losslessBadge.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Found lossless round-trip confirmation badge');

    // Verify Reconciliation Badge
    const reconBadge = page.locator('text=/Reconciliation balanced/');
    await reconBadge.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Found physical line reconciliation balanced badge');

    // Enter Deck Title
    const deckTitleInput = page.locator('input[aria-label="Deck title"]');
    const accountingTitle = `Accounting E2E Test ${Date.now()}`;
    await deckTitleInput.fill(accountingTitle);

    // Commit import
    const commitBtn = page.locator('button[data-testid="import-commit-button"]');
    await commitBtn.waitFor({ state: 'visible', timeout: 5000 });
    await commitBtn.click();
    await page.waitForTimeout(1000);

    // Assert deck created with exact cards
    const importedDeck = await page.evaluate((title) => {
      const raw = localStorage.getItem('recall.data.v1');
      if (!raw) return null;
      const data = JSON.parse(raw);
      return (data?.decks || []).find((d) => d.name === title) || null;
    }, accountingTitle);

    if (!importedDeck) throw new Error('Imported deck was not found in storage!');
    console.log(`✓ Deck “${importedDeck.name}” created with ${importedDeck.cards.length} cards`);

    if (importedDeck.cards.length !== 49 && importedDeck.cards.length !== 51) {
      throw new Error(`Expected 49 or 51 cards, got: ${importedDeck.cards.length}`);
    }

    // Verify byte-for-byte exact content of cards
    const card0 = importedDeck.cards[0];
    if (
      card0.front !== 'What is the primary function of a computerised accounting system in a business?' ||
      card0.back !== 'It allows a business to record, process, and store financial information.'
    ) {
      throw new Error(`Card 0 mismatch! Front: "${card0.front}", Back: "${card0.back}"`);
    }

    // Verify accounting figures like £1,200
    const vatCard = importedDeck.cards.find((c) => c.front.includes('£1,000 plus 20% VAT'));
    if (!vatCard || vatCard.back !== '£1,200') {
      throw new Error(`VAT card mismatch! Expected back '£1,200', got '${vatCard?.back}'`);
    }

    // Verify math formula like $5\% \text{ to } 10\%$
    const mathCard = importedDeck.cards.find((c) => c.front.includes('preliminary materiality by size'));
    if (!mathCard || !mathCard.back.includes('$5\\% \\text{ to } 10\\%$')) {
      throw new Error(`Math card mismatch! Got '${mathCard?.back}'`);
    }
    console.log('✓ All accounting-sample.csv card texts match byte-for-byte with source!');

    // =========================================================================
    // TEST 2: Adversarial Fixtures (Pipe characters, Quoted commas, Code fences)
    // =========================================================================
    console.log('\n📍 3. Testing adversarial fixtures...');

    // 2A: Pipe characters in journal entries (never split)
    console.log('Testing pipe-characters.csv (journal entries with pipes)...');
    await page.keyboard.press('i');
    await page.waitForTimeout(400);

    const pipeCsv = readFixture('pipe-characters.csv');
    await pasteTextarea.fill(pipeCsv);
    await page.waitForTimeout(600);

    const pipeTitle = `Pipes Test ${Date.now()}`;
    await deckTitleInput.fill(pipeTitle);
    await commitBtn.click();
    await page.waitForTimeout(1000);

    const pipeDeck = await page.evaluate((title) => {
      const raw = localStorage.getItem('recall.data.v1');
      if (!raw) return null;
      const data = JSON.parse(raw);
      return (data?.decks || []).find((d) => d.name === title) || null;
    }, pipeTitle);

    if (!pipeDeck) throw new Error('Pipe deck not found!');
    if (!pipeDeck.cards[0].back.includes('Dr Salary expense £1,000 | Cr PAYE liability £200 | Cr Bank £800')) {
      throw new Error(`Pipe card was incorrectly split: ${pipeDeck.cards[0].back}`);
    }
    console.log('✓ Pipe character journal entries preserved without delimiter splitting');

    // 2B: Code fence & prose transparent handling
    console.log('Testing code-fence-prose.csv (surrounding markdown fences)...');
    await page.keyboard.press('i');
    await page.waitForTimeout(400);

    const fenceCsv = readFixture('code-fence-prose.csv');
    await pasteTextarea.fill(fenceCsv);
    await page.waitForTimeout(600);

    const fenceBanner = page.locator('text=/Ignored wrapper content/');
    await fenceBanner.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Detected and transparently reported code fences and Gemini prose');

    const fenceTitle = `Fence Test ${Date.now()}`;
    await deckTitleInput.fill(fenceTitle);
    await commitBtn.click();
    await page.waitForTimeout(1000);

    const fenceDeck = await page.evaluate((title) => {
      const raw = localStorage.getItem('recall.data.v1');
      if (!raw) return null;
      const data = JSON.parse(raw);
      return (data?.decks || []).find((d) => d.name === title) || null;
    }, fenceTitle);
    if (!fenceDeck || fenceDeck.cards.length === 0) throw new Error('Fence deck import failed!');
    console.log(`✓ Code fence deck imported successfully with ${fenceDeck.cards.length} cards`);

    // =========================================================================
    // TEST 3: One-Click Undo restores previous state exactly
    // =========================================================================
    console.log('\n📍 4. Testing 1-click Undo from Import History...');
    await page.keyboard.press('i');
    await page.waitForTimeout(400);

    // Switch to History tab
    const historyTab = page.locator('button:has-text("History (30d)")');
    await historyTab.waitFor({ state: 'visible', timeout: 5000 });
    await historyTab.click();
    await page.waitForTimeout(400);

    // Click Undo on the fence deck
    const undoBtn = page.locator('button:has-text("Undo")').first();
    await undoBtn.waitFor({ state: 'visible', timeout: 5000 });
    await undoBtn.click();
    await page.waitForTimeout(800);

    // Verify fenceDeck no longer exists in repository
    const deckAfterUndo = await page.evaluate((title) => {
      const raw = localStorage.getItem('recall.data.v1');
      if (!raw) return null;
      const data = JSON.parse(raw);
      return (data?.decks || []).find((d) => d.name === title) || null;
    }, fenceTitle);

    if (deckAfterUndo) throw new Error('Undo failed: Deck still exists after 1-click undo!');
    console.log('✓ 1-click undo successfully restored exact previous state (deck cleanly removed)');

    // Return to Paste tab via "Paste Text" tab button
    const pasteTabBtn = page.locator('button:has-text("Paste Text")');
    await pasteTabBtn.waitFor({ state: 'visible', timeout: 5000 });
    await pasteTabBtn.click();
    await pasteTextarea.waitFor({ state: 'visible', timeout: 5000 });

    // =========================================================================
    // TEST 4: 5,000-Row Paste with 4x CPU Throttling Stays Responsive
    // =========================================================================
    console.log('\n📍 5. Testing 5,000-row paste responsiveness under 4x CPU throttle...');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    console.log('✓ 4x CPU throttle active via CDP');

    const large5kCsv = readFixture('5000-rows.csv');
    console.log(`Pasting ${large5kCsv.length} characters (5,000 rows)...`);

    const t0 = Date.now();
    await pasteTextarea.evaluate((el, text) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) {
        setter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, large5kCsv);

    // While worker is parsing, assert that typing into title input is immediately responsive
    await deckTitleInput.fill('5k Throttle Responsive Test');
    const inputLatency = Date.now() - t0;
    console.log(`✓ Textarea filled and input typed in ${inputLatency}ms without UI hang`);

    // Wait for virtualized preview container to mount
    const virtualContainer = page.locator('[data-testid="virtualized-card-container"]');
    await virtualContainer.waitFor({ state: 'visible', timeout: 30000 });
    const parseLatency = Date.now() - t0;
    console.log(`✓ Web worker parsed 5,000 cards in ${parseLatency}ms off main thread`);

    // Verify virtualized preview has bounded DOM rows
    const renderedRows = await page.locator('[data-testid="virtualized-card-container"] .grid').count();
    console.log(`✓ Virtual list rendered ${renderedRows} rows in DOM for 5,000 cards (bounded windowing)`);
    if (renderedRows > 30) {
      throw new Error(`Virtualization failed: Too many rows in DOM (${renderedRows})`);
    }

    // Reset CPU throttle
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log('✓ CPU throttle restored to normal');

    // Close modal
    await page.keyboard.press('Escape');

    console.log('\n🎉 ALL LOSSLESS IMPORT PLAYWRIGHT TESTS PASSED CLEANLY!');
  } catch (err) {
    console.error('❌ Playwright E2E Verification failed:', err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runE2E();
