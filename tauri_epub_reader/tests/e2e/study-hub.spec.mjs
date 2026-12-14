import { test, expect } from '@playwright/test';
import { fresh, openDemo } from './helpers.mjs';

test('SH1 global study browser filters highlights, notes, and words and jumps to passage', async ({ page }) => {
  await fresh(page);
  await openDemo(page);
  await page.waitForFunction(() => !state.loading && !!state.rendition, null, { timeout: 12000 });

  // Advance to Chapter II and record a highlight + note + vocab word
  const targetCfi = await page.evaluate(async () => {
    await state.rendition.display(2);
    const loc = state.rendition.currentLocation();
    const cfi = loc && loc.start ? loc.start.cfi : '';
    Highlights.add(cfi, 'green', 'Aurefolia test passage for study hub');
    const all = Highlights.all();
    if (all.length) {
      all[all.length - 1].note = 'Important time-travel clue';
      Highlights.persist(all);
    }
    VocabLog.add('recondite', 'I — The Fourth Dimension', cfi);
    return cfi;
  });
  expect(targetCfi).toBeTruthy();

  // Navigate to a different section first, then go Home
  await page.evaluate(async () => {
    await state.rendition.display(0);
    goHome();
  });
  await page.waitForFunction(() => !document.body.classList.contains('state-reading'), null, { timeout: 5000 });

  // Home button shows combined count (highlight + vocab word = 2)
  const studyBtn = page.locator('#btnStudyHub');
  await expect(studyBtn).toBeVisible();
  await expect(page.locator('#studyHubLabel')).toContainText('Notes & Words (2)');

  // Open modal and check filtering
  await studyBtn.click();
  await expect(page.locator('body')).toHaveClass(/study-open/);
  await expect(page.locator('#studyList .study-item')).toHaveCount(2);

  // Filter: Words only
  await page.locator('#studyKindSeg button[data-kind="word"]').click();
  await expect(page.locator('#studyList .study-item')).toHaveCount(1);
  await expect(page.locator('#studyList .study-snippet')).toHaveText('recondite');

  // Filter: With Notes + search
  await page.locator('#studyKindSeg button[data-kind="note"]').click();
  await page.fill('#studySearch', 'time-travel');
  await expect(page.locator('#studyList .study-item')).toHaveCount(1);
  await expect(page.locator('#studyList .study-note')).toHaveText('Important time-travel clue');

  // Jump straight back to the passage
  await page.locator('#studyList .study-jump').first().click();
  await page.waitForFunction((want) => {
    if (!document.body.classList.contains('state-reading')) return false;
    const l = state.rendition && state.rendition.currentLocation();
    return !!(l && l.start && l.start.cfi === want);
  }, targetCfi, { timeout: 9000 });
  const landedCfi = await page.evaluate(() => {
    const l = state.rendition && state.rendition.currentLocation();
    return l && l.start ? l.start.cfi : '';
  });
  expect(landedCfi).toBe(targetCfi);
});

test('SH2 auto-open last book on launch resumes recent book automatically', async ({ page }) => {
  await fresh(page);
  await openDemo(page);
  await page.waitForFunction(() => !state.loading && !!state.rendition, null, { timeout: 12000 });

  // Enable "Open last book on launch" via the settings switch
  await page.evaluate(() => {
    const sw = document.getElementById('swAutoOpenLast');
    sw.checked = true;
    sw.dispatchEvent(new Event('change'));
  });
  expect(await page.evaluate(() => settings.autoOpenLast)).toBe(true);

  // Reload the page: Aurefolia should automatically re-open The Time Machine
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('state-reading') && !state.loading, null, { timeout: 15000 });
  const activeTitle = await page.evaluate(() => getActiveTitle());
  expect(activeTitle).toBe('The Time Machine');
});
