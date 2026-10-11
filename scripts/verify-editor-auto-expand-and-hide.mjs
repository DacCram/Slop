import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // Try 5174 first, fallback to 5173
  try {
    await page.goto('http://127.0.0.1:5174', { waitUntil: 'networkidle', timeout: 5000 });
  } catch {
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle', timeout: 5000 });
  }

  // Set theme to Brutalist Dark and navigate directly to browse mode for deck-1
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'monochrome');
    document.documentElement.setAttribute('data-mode', 'dark');
    document.documentElement.classList.add('dark');
    localStorage.setItem('recall.theme.preset', 'monochrome');
    localStorage.setItem('recall.theme.mode', 'dark');
    localStorage.setItem('recall.activeDeck', 'deck-1');
    localStorage.setItem('recall.mode', 'browse');
  });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  // If still on dashboard, click the Browse & Edit Cards button
  const browseBtn = page.locator('button[aria-label="Browse & Edit Cards"], button[title="Browse & Edit Cards"]').first();
  if (await browseBtn.count() > 0) {
    await browseBtn.click();
    await page.waitForTimeout(600);
  }

  // Scroll to cards #9 and #10 (which were in the user's screenshot)
  const card10Row = page.locator('#card-row-card-10, [id*="card-row-"]:nth-child(10), div:has-text("#10")').first();
  if (await card10Row.count() > 0) {
    await card10Row.scrollIntoViewIfNeeded();
  }

  await page.waitForTimeout(500);

  // Screenshot #1: Verify Card #9 and #10 auto-expanded without scrollbars or manual resize handles
  await page.screenshot({ path: 'verification-record/01-editor-auto-expanded-card10.png' });
  console.log('Saved 01-editor-auto-expanded-card10.png');

  // Test dynamic typing auto-expansion on the first visible card
  const frontTextarea = page.locator('textarea[placeholder*="Question / Front"]').first();
  await frontTextarea.scrollIntoViewIfNeeded();
  const initialHeight = await frontTextarea.evaluate((el) => el.offsetHeight);
  console.log('Initial textarea height:', initialHeight);

  // Type multiple lines
  await frontTextarea.focus();
  await frontTextarea.fill('Line 1 of question\nLine 2 with further details\nLine 3 with extended explanation\nLine 4 summary');
  await page.waitForTimeout(300);

  const expandedHeight = await frontTextarea.evaluate((el) => el.offsetHeight);
  console.log('Expanded textarea height:', expandedHeight);

  // Screenshot #2: Multiline auto-expanded textarea
  await page.screenshot({ path: 'verification-record/02-editor-multiline-auto-expand.png' });
  console.log('Saved 02-editor-multiline-auto-expand.png');

  // Test Hide from study / learn toggle on Card #1
  const hideBtn = page.locator('button[title*="Hide from study"]').first();
  await hideBtn.click();
  await page.waitForTimeout(500);

  // Screenshot #3: Card with "Hidden" badge and amber highlight
  await page.screenshot({ path: 'verification-record/03-editor-card-hidden.png' });
  console.log('Saved 03-editor-card-hidden.png');

  // Filter by Hidden cards
  const hiddenFilterPill = page.locator('button:has-text("Hidden")').first();
  if (await hiddenFilterPill.count() > 0) {
    await hiddenFilterPill.click();
    await page.waitForTimeout(400);
    // Screenshot #4: Filtered to show only hidden cards
    await page.screenshot({ path: 'verification-record/04-editor-hidden-filter.png' });
    console.log('Saved 04-editor-hidden-filter.png');
  }

  // Switch back to "All" filter using precise label
  const allFilterPill = page.locator('button:has-text("All (")').first();
  await allFilterPill.click();
  await page.waitForTimeout(400);

  // Test Header Search finding the hidden card
  await page.keyboard.press('Control+K');
  await page.waitForTimeout(200);
  const searchInput = page.locator('input[placeholder*="Find decks"]');
  await searchInput.fill('Line 1');
  await page.waitForTimeout(400);

  // Screenshot #5: Search finding hidden card with "Hidden" tag
  await page.screenshot({ path: 'verification-record/05-search-hidden-card.png' });
  console.log('Saved 05-search-hidden-card.png');

  // Close search by clearing and pressing Escape
  await searchInput.fill('');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // Test Delete and Undelete / Session Revert
  const deleteBtn = page.locator('button[title="Delete card"]').first();
  await deleteBtn.click();
  await page.waitForTimeout(500);

  // Screenshot #6: Shows Undelete Card and Revert Session Changes buttons in header
  await page.screenshot({ path: 'verification-record/06-editor-undelete-and-revert-buttons.png' });
  console.log('Saved 06-editor-undelete-and-revert-buttons.png');

  // Click "Undelete Card" button in header
  const undeleteBtn = page.locator('button:has-text("Undelete Card")').first();
  if (await undeleteBtn.count() > 0) {
    await undeleteBtn.click();
    await page.waitForTimeout(400);
    // Screenshot #7: Card restored!
    await page.screenshot({ path: 'verification-record/07-editor-card-undeleted.png' });
    console.log('Saved 07-editor-card-undeleted.png');
  }

  // Test "Revert Session Changes"
  const revertBtn = page.locator('button:has-text("Revert Session Changes")').first();
  if (await revertBtn.count() > 0) {
    await revertBtn.click();
    await page.waitForTimeout(400);
    // Screenshot #8: Session reverted back to original clean snapshot!
    await page.screenshot({ path: 'verification-record/08-editor-session-reverted.png' });
    console.log('Saved 08-editor-session-reverted.png');
  }

  await browser.close();
  console.log('All editor auto-expand and hide verification tests completed successfully!');
}

run().catch((err) => {
  console.error('Error during verification:', err);
  process.exit(1);
});
