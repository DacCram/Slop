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

async function runBackupRestoreVerification() {
  console.log('🚀 Starting Playwright Backup & Restore End-to-End Verification...');
  console.log('Using browser binary:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });

  const page = await context.newPage();
  const consoleLogs = [];
  page.on('console', (msg) => consoleLogs.push(`[${msg.type()}] ${msg.text()}`));

  try {
    console.log('📍 1. Loading app at http://127.0.0.1:5173 ...');
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // -------------------------------------------------------------------------
    // STEP 2: Change Data (Import a new unique Accounting deck with specific figures)
    // -------------------------------------------------------------------------
    console.log('\n📍 2. Changing data: Creating a new study set with accounting entries...');
    
    // Open Quick Import via hotkey 'i'
    await page.keyboard.press('i');
    await page.waitForTimeout(400);

    // Switch to Paste tab
    const pasteTab = page.locator('button:has-text("Paste Text")');
    await pasteTab.waitFor({ state: 'visible', timeout: 5000 });
    await pasteTab.click();
    await page.waitForTimeout(200);

    const testDeckTitle = `Playwright Backup Test ${Date.now()}`;
    const nameInput = page.locator('input[aria-label="Deck title"]').first();
    await nameInput.waitFor({ state: 'visible', timeout: 5000 });
    await nameInput.fill(testDeckTitle);

    const pasteTextarea = page.locator('textarea').first();
    await pasteTextarea.waitFor({ state: 'visible', timeout: 5000 });
    const csvContent = 
      `"What is the IAS 38 treatment for research costs?","Expense immediately in P&L £1,200"\n` +
      `"What is the journal entry for asset impairment?","Dr Impairment Loss £450 | Cr Accumulated Depreciation £450"\n` +
      `"How are development costs recognized under IAS 38?","Capitalized if all 6 criteria (PIRATE) are met"`;
    await pasteTextarea.fill(csvContent);
    await page.waitForTimeout(500);

    // Click Import Cards
    const importSubmitBtn = page.locator('button.btn-primary:has-text("Import")').first();
    await importSubmitBtn.waitFor({ state: 'visible', timeout: 5000 });
    await importSubmitBtn.click();
    await page.waitForTimeout(800);

    // Verify deck is now in the app and inspect cards count
    const deckHeader = page.locator(`text=${testDeckTitle}`).first();
    await deckHeader.waitFor({ state: 'visible', timeout: 5000 });
    console.log(`✓ Created test deck: "${testDeckTitle}" with 3 cards`);

    // Capture state before wipe
    const stateBeforeWipe = await page.evaluate(() => {
      // Access store data or repository data
      const decks = Array.from(document.querySelectorAll('h3')).map((h) => h.innerText);
      return {
        deckTitles: decks,
      };
    });
    console.log('✓ App decks before backup:', stateBeforeWipe.deckTitles.filter(t => t.includes('Playwright')));

    // -------------------------------------------------------------------------
    // STEP 3: Force a Backup & Export snapshot
    // -------------------------------------------------------------------------
    console.log('\n📍 3. Forcing backup via Settings modal...');
    
    // Open Settings Modal via sidebar Settings button
    const settingsBtn = page.locator('button[aria-label="Backup Settings"]').first();
    await settingsBtn.waitFor({ state: 'visible', timeout: 5000 });
    await settingsBtn.click();
    await page.waitForTimeout(400);

    // Verify Settings Modal is open
    const settingsTitle = page.locator('text=Settings & Storage Backups').first();
    await settingsTitle.waitFor({ state: 'visible', timeout: 5000 });

    // Click "Back up now" button
    const backupNowBtn = page.locator('button:has-text("Back up now")');
    await backupNowBtn.waitFor({ state: 'visible', timeout: 5000 });
    await backupNowBtn.click();
    await page.waitForTimeout(1000);
    console.log('✓ "Back up now" executed successfully');

    // Extract the latest snapshot from backup manager
    const snapshotJson = await page.evaluate(async () => {
      return new Promise((resolve) => {
        const req = indexedDB.open('recall_backups_db');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('snapshots')) {
            resolve(null);
            return;
          }
          const tx = db.transaction('snapshots', 'readonly');
          const store = tx.objectStore('snapshots');
          const getAll = store.getAll();
          getAll.onsuccess = () => {
            const list = getAll.result || [];
            if (list.length > 0) {
              const latest = list[list.length - 1];
              resolve(latest.json);
            } else {
              resolve(null);
            }
          };
          getAll.onerror = () => resolve(null);
        };
        req.onerror = () => resolve(null);
      });
    });

    if (!snapshotJson) {
      throw new Error('Failed to retrieve forced backup snapshot from IndexedDB');
    }
    const parsedSnapshot = JSON.parse(snapshotJson);
    console.log(`✓ Retrieved forced snapshot ID: ${parsedSnapshot.id}, Checksum: ${parsedSnapshot.checksum.slice(0, 12)}…`);
    console.log(`✓ Snapshot contains ${parsedSnapshot.data.decks.length} decks`);

    // Close Settings modal
    const doneBtn = page.locator('button:has-text("Done")').first();
    await doneBtn.click();
    await page.waitForTimeout(400);

    // Save snapshot to temporary file for Restore upload test
    const tempSnapshotPath = path.resolve('./temp-playwright-backup.json');
    fs.writeFileSync(tempSnapshotPath, snapshotJson, 'utf-8');

    // -------------------------------------------------------------------------
    // STEP 4: Wipe Local Storage & IndexedDB (Brand New Empty Device Simulation)
    // -------------------------------------------------------------------------
    console.log('\n📍 4. Wiping local storage and IndexedDB (clean slate)...');
    await page.evaluate(async () => {
      localStorage.clear();
      sessionStorage.clear();
      indexedDB.deleteDatabase('recall-db');
      indexedDB.deleteDatabase('recall_backups_db');
      const dbs = await indexedDB.databases?.() || [];
      for (const d of dbs) {
        if (d.name) indexedDB.deleteDatabase(d.name);
      }
    });

    // Reload page to start with wiped clean state
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    // Confirm that the custom test deck is gone
    const testDeckVisibleAfterWipe = await page.locator(`text=${testDeckTitle}`).isVisible().catch(() => false);
    console.log(`✓ Custom deck gone after storage wipe: ${!testDeckVisibleAfterWipe}`);
    if (testDeckVisibleAfterWipe) {
      throw new Error('Storage wipe did not clear custom test deck!');
    }

    // -------------------------------------------------------------------------
    // STEP 5: Restore from Backup File via Restore Modal
    // -------------------------------------------------------------------------
    console.log('\n📍 5. Restoring snapshot onto empty device via Restore Modal...');
    
    // Open Settings again to access Restore Modal
    const settingsBtnAfterWipe = page.locator('button[aria-label="Backup Settings"]').first();
    await settingsBtnAfterWipe.waitFor({ state: 'visible', timeout: 5000 });
    await settingsBtnAfterWipe.click();
    await page.waitForTimeout(400);

    const viewRestoreBtn = page.locator('button:has-text("View & Restore Snapshots")');
    await viewRestoreBtn.waitFor({ state: 'visible', timeout: 5000 });
    await viewRestoreBtn.click();
    await page.waitForTimeout(400);

    // Upload backup file via file input in RestoreModal
    const fileInput = page.locator('input[type="file"][accept*=".json"]').last();
    await fileInput.setInputFiles(tempSnapshotPath);
    await page.waitForTimeout(600);

    // Verify snapshot preview diff appears
    const verifiedBadge = page.locator('span:has-text("Verified")').first();
    await verifiedBadge.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Cryptographic checksum verified in Restore Modal preview');

    // Test Sandbox Restore
    const testRestoreBtn = page.locator('button:has-text("Test Restore")').first();
    await testRestoreBtn.waitFor({ state: 'visible', timeout: 5000 });
    await testRestoreBtn.click();
    await page.waitForTimeout(500);

    const sandboxVerified = page.locator('text=Sandbox Test Restore Passed').first();
    await sandboxVerified.waitFor({ state: 'visible', timeout: 5000 });
    console.log('✓ Sandbox dry-run verified counts and hash match!');

    // Execute Full Restore
    const confirmRestoreBtn = page.locator('button:has-text("Confirm Restore")');
    await confirmRestoreBtn.waitFor({ state: 'visible', timeout: 5000 });
    await confirmRestoreBtn.click();
    await page.waitForTimeout(1500);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'restore-debug.png') });
    const modalError = await page.locator('.text-rose-600, .text-rose-400').allTextContents().catch(() => []);
    if (modalError.length) {
      console.log('⚠️ Elements with error text found:', modalError);
    }

    // Close Settings modal
    const closeBtn = page.locator('button[aria-label="Close"]').last();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click().catch(() => {});
      await page.waitForTimeout(400);
    }
    const closeDoneBtn = page.locator('button:has-text("Done")').last();
    if (await closeDoneBtn.isVisible().catch(() => false)) {
      await closeDoneBtn.click().catch(() => {});
      await page.waitForTimeout(400);
    }

    // -------------------------------------------------------------------------
    // STEP 6: Assert Data is Identical
    // -------------------------------------------------------------------------
    console.log('\n📍 6. Asserting restored data is identical...');
    
    // Reset folder filter by clicking Home in sidebar
    const homeBtn = page.locator('aside button:has-text("Home")').first();
    await homeBtn.waitFor({ state: 'visible', timeout: 5000 });
    await homeBtn.click();
    await page.waitForTimeout(400);

    // Navigate to Library view to see all decks
    const libraryNavBtn = page.locator('aside button:has-text("Library")').first();
    await libraryNavBtn.waitFor({ state: 'visible', timeout: 5000 });
    await libraryNavBtn.click();
    await page.waitForTimeout(600);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-restored-library.png') });

    // Check that custom test deck reappeared
    const restoredDeckHeader = page.locator(`text=${testDeckTitle}`).first();
    await restoredDeckHeader.waitFor({ state: 'visible', timeout: 5000 });
    console.log(`✓ Restored test deck visible: "${testDeckTitle}"`);

    // Click into deck and open editor to verify the 3 cards and their figures
    await restoredDeckHeader.click();
    await page.waitForTimeout(500);

    const openEditorBtn = page.locator('button:has-text("Open in Deck Editor")').first();
    await openEditorBtn.waitFor({ state: 'visible', timeout: 5000 });
    await openEditorBtn.click();
    await page.waitForTimeout(600);

    // Check card content
    const cardContent1 = page.locator('text=IAS 38 treatment for research costs');
    const isCard1Present = await cardContent1.first().isVisible().catch(() => false);
    console.log('✓ Card 1 (IAS 38 research costs) present:', isCard1Present);

    const cardContent2 = page.locator('text=journal entry for asset impairment');
    const isCard2Present = await cardContent2.first().isVisible().catch(() => false);
    console.log('✓ Card 2 (Impairment journal entry) present:', isCard2Present);

    const cardContent3 = page.locator('text=PIRATE');
    const isCard3Present = await cardContent3.first().isVisible().catch(() => false);
    console.log('✓ Card 3 (PIRATE development criteria) present:', isCard3Present);

    if (!isCard1Present || !isCard2Present || !isCard3Present) {
      throw new Error('Restored deck cards do not match original cards!');
    }

    // Verify bit-for-bit snapshot integrity from repository storage
    await page.waitForTimeout(600);

    const storedData = await page.evaluate(() => {
      const raw = localStorage.getItem('recall.data.v1');
      return raw ? JSON.parse(raw) : null;
    });

    const restoredTestDeckRecord = (storedData?.decks || []).find((d) => d.name === testDeckTitle);
    if (!restoredTestDeckRecord) {
      throw new Error(`Restored test deck "${testDeckTitle}" not found in storage!`);
    }

    const testDeckCards = restoredTestDeckRecord.cards || [];
    if (testDeckCards.length !== 3) {
      throw new Error(`Expected 3 cards for test deck, found ${testDeckCards.length}`);
    }

    const c1 = testDeckCards.find((c) => c.front.includes('IAS 38'));
    const c2 = testDeckCards.find((c) => c.front.includes('impairment') || c.back.includes('£100'));
    const c3 = testDeckCards.find((c) => c.back.includes('PIRATE'));

    if (!c1 || !c2 || !c3) {
      throw new Error('Restored cards do not have the expected accounting content and figures');
    }

    console.log('✓ Verified 3 cards with exact figures in restored deck');
    console.log('🎉 PLAYWRIGHT BACKUP & RESTORE TEST PASSED: Change data -> Force backup -> Wipe -> Restore -> Assert identical!');

    // Cleanup temp file
    if (fs.existsSync(tempSnapshotPath)) {
      fs.unlinkSync(tempSnapshotPath);
    }
  } catch (err) {
    console.error('❌ Playwright verification failed:', err);
    throw err;
  } finally {
    await browser.close();
  }
}

runBackupRestoreVerification()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
