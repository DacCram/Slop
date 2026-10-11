import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  await page.goto('http://127.0.0.1:5174', { waitUntil: 'networkidle' });

  // Set theme to Brutalist Dark
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'monochrome');
    document.documentElement.setAttribute('data-mode', 'dark');
    document.documentElement.classList.add('dark');
    localStorage.setItem('recall.theme.preset', 'monochrome');
    localStorage.setItem('recall.theme.mode', 'dark');
  });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // Open casual flashcards
  const flipcardBtn = page.locator('button[aria-label="Casual Flipcards"]').first();
  await flipcardBtn.click();
  await page.waitForTimeout(500);

  // Click edit button (pencil) on the card
  const editPencil = page.locator('button[title*="Edit card (E)"], button[aria-label*="Edit card"]').first();
  await editPencil.click();
  await page.waitForTimeout(400);

  // Screenshot the Edit Modal to verify Brutalist styling & Full Deck Editor button
  await page.screenshot({ path: 'verification-record/edit-card-modal-brutalist.png' });
  console.log('Saved edit-card-modal-brutalist.png');

  // Click "Full Deck Editor" button
  const fullEditorBtn = page.locator('button:has-text("Full Deck Editor")').first();
  await fullEditorBtn.click();
  await page.waitForTimeout(500);

  // Screenshot browse mode / editor opened directly to the card
  await page.screenshot({ path: 'verification-record/full-editor-opened-from-shortcut.png' });
  console.log('Saved full-editor-opened-from-shortcut.png');

  await browser.close();
  console.log('Modal & editor shortcut verified successfully!');
}

run().catch((err) => {
  console.error('Error during modal verification:', err);
  process.exit(1);
});
