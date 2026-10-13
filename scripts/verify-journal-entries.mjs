import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const JOURNAL_EXAMPLES = [
  {
    name: 'Purchases with VAT (Balanced)',
    q: 'Record purchase of goods £1,000 + £200 VAT on credit',
    a: 'Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200',
    balanced: true,
  },
  {
    name: 'Sales with VAT (Balanced)',
    q: 'Record sales revenue £500 + £100 VAT on credit',
    a: 'Dr Trade Receivables £600 | Cr Sales Revenue £500, Cr VAT £100',
    balanced: true,
  },
  {
    name: 'Sales Returns with Parentheses (Balanced)',
    q: 'Customer returns goods £100 + £20 VAT',
    a: 'Dr Sales (or Sales Returns) £100, Dr VAT £20 | Cr Trade Receivables £120',
    balanced: true,
  },
  {
    name: 'Unbalanced Entry (Deliberate test error)',
    q: 'Erroneous purchase return entry',
    a: 'Dr Trade Payables £240 | Cr Purchases (or Purchase Returns) £200, Cr VAT £20',
    balanced: false,
  },
  {
    name: 'Wages Expense (No amounts)',
    q: 'Record payment of wages',
    a: 'Dr Wages expense | Cr Bank',
    balanced: null,
  },
  {
    name: 'Equipment with parenthetical note (No amounts)',
    q: 'Acquisition of equipment on credit',
    a: 'Dr Equipment (Asset) | Cr Trade Payables / Other Payables',
    balanced: null,
  },
  {
    name: 'Cash sale (No amounts)',
    q: 'Cash sale over the counter',
    a: 'Dr Cash/Bank | Cr Sales Revenue',
    balanced: null,
  },
];

async function runJournalVerification() {
  console.log('🚀 Starting Journal Entry Playwright Verification Suite...');
  console.log('Using browser:', CHROME_PATH);

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  const page = await context.newPage();

  try {
    await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    // Seed test deck into localStorage
    console.log('📍 Seeding test deck with 7 canonical journal entry cards...');
    const seedResult = await page.evaluate((entries) => {
      const deckId = 'test-deck-journal-entries';
      const cards = entries.map((e, idx) => ({
        id: `card-journal-${idx + 1}`,
        front: e.q,
        back: e.a,
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: new Date().toISOString().slice(0, 10),
        state: 'new',
        createdAt: Date.now(),
      }));

      // Non-journal control card
      cards.push({
        id: 'card-journal-control',
        front: 'What is the matching concept in accounting?',
        back: 'Revenue and associated expenses must be recognized in the same accounting period.',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: new Date().toISOString().slice(0, 10),
        state: 'new',
        createdAt: Date.now(),
      });

      const raw = localStorage.getItem('recall.data.v1');
      let data = raw ? JSON.parse(raw) : { version: 1, decks: [], stats: { days: {} } };

      data.decks = data.decks.filter((d) => d.id !== deckId);
      data.decks.push({
        id: deckId,
        name: 'Journal Test Deck',
        cards,
        settings: { newPerDay: 50, reviewsPerDay: 200 },
        daily: { date: new Date().toISOString().slice(0, 10), newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      localStorage.setItem('recall.data.v1', JSON.stringify(data));
      localStorage.setItem('recall.activeDeck', deckId);
      localStorage.setItem('recall.view', 'deck');
      localStorage.setItem('recall.mode', 'flashcards');
      return { cardCount: cards.length };
    }, JOURNAL_EXAMPLES);

    console.log(`✓ Seeded ${seedResult.cardCount} cards in Journal Test Deck.`);

    // Reload page to hydrate deck
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // Verify each card in Flashcard mode
    for (let i = 0; i < JOURNAL_EXAMPLES.length; i++) {
      const ex = JOURNAL_EXAMPLES[i];
      console.log(`\n🔍 Verifying Case ${i + 1}: ${ex.name}`);

      // Flip card to reveal answer
      await page.keyboard.press('Space');
      await page.waitForTimeout(250);

      // Verify General Journal table is rendered
      const hasTable = await page.locator('text=General Journal').last().isVisible();
      if (!hasTable) {
        throw new Error(`Failed to render General Journal table for: ${ex.name}`);
      }
      console.log('  ✓ General Journal header visible');

      // Check balance equations
      if (ex.balanced === true) {
        const isBalanced = await page.locator('text=Balanced entry').last().isVisible();
        if (!isBalanced) throw new Error(`Expected balanced entry indicator for: ${ex.name}`);
        console.log('  ✓ Verified: Balanced entry banner displayed');
      } else if (ex.balanced === false) {
        const isUnbalanced = await page.locator('text=/Unbalanced/').last().isVisible();
        if (!isUnbalanced) throw new Error(`Expected unbalanced warning for: ${ex.name}`);
        console.log('  ✓ Verified: Unbalanced alert banner displayed');
      } else {
        const isAccountOnly = await page.locator('text=/Account names only/').last().isVisible();
        if (!isAccountOnly) throw new Error(`Expected account-only badge for: ${ex.name}`);
        console.log('  ✓ Verified: Account-only badge displayed');
      }

      // Test "Show raw" toggle on card 1
      if (i === 0) {
        console.log('  Testing "Show raw" toggle button...');
        const toggleBtn = page.locator('[data-testid="toggle-raw-view"]').last();
        await toggleBtn.click();
        await page.waitForTimeout(200);

        const rawTextVisible = await page.locator(`text="${ex.a}"`).last().isVisible();
        if (!rawTextVisible) throw new Error('Show raw did not display exact raw text');
        console.log('  ✓ Verified: "Show raw" displays unmodified raw text');

        // Toggle back to ledger view
        await toggleBtn.click();
        await page.waitForTimeout(200);
        const backToLedger = await page.locator('text=General Journal').last().isVisible();
        if (!backToLedger) throw new Error('Failed to toggle back to ledger view');
        console.log('  ✓ Verified: toggled back to Ledger view');
      }

      // Next card
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(300);
    }

    // Check Case 8: Non-journal control card
    console.log('\n🔍 Verifying Control Card (Non-journal prose)');
    await page.keyboard.press('Space');
    await page.waitForTimeout(250);
    const controlTextVisible = await page.locator('text="Revenue and associated expenses must be recognized in the same accounting period."').last().isVisible();
    if (!controlTextVisible) throw new Error('Control card answer was not rendered');
    console.log('  ✓ Control card rendered standard formatted prose text correctly');

    // Invariant check: verify stored card text in localStorage was strictly never modified
    console.log('\n🔒 Invariant Check: Stored card text immutability...');
    const storedCheck = await page.evaluate((entries) => {
      const data = JSON.parse(localStorage.getItem('recall.data.v1'));
      const deck = data.decks.find((d) => d.id === 'test-deck-journal-entries');
      const mismatches = [];
      for (let i = 0; i < entries.length; i++) {
        const storedBack = deck.cards[i].back;
        if (storedBack !== entries[i].a) {
          mismatches.push({ index: i, expected: entries[i].a, stored: storedBack });
        }
      }
      return mismatches;
    }, JOURNAL_EXAMPLES);

    if (storedCheck.length > 0) {
      throw new Error(`CRITICAL INVARIANT VIOLATION: Stored card text was modified! ${JSON.stringify(storedCheck)}`);
    }
    console.log('✓ Stored card text strictly preserved and unmodified in database.');

    console.log('\n🎉 ALL 7 JOURNAL PLAYWRIGHT TESTS PASSED CLEANLY!\n');
  } finally {
    await browser.close();
  }
}

runJournalVerification().catch((err) => {
  console.error('❌ Playwright Journal Verification Failed:', err);
  process.exit(1);
});
