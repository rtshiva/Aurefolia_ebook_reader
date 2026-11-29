// Recents-shelf regression net: the "N pages till next chapter" line under
// each cover. The count is computed on the relocation cold pass (pages left
// in the current spine file, cleared for the final TOC chapter), persisted
// on the recents record by the debounced flush, and rendered on the landing
// shelf. The Next Chapter pill tooltip carries the same count while reading.

import { test, expect } from '@playwright/test';
import { fresh, openDemoReady } from './helpers.mjs';

test('SHELF1 relocation persists chLeft/chNext and the landing shelf renders the pages line', async ({ page }) => {
  await fresh(page);
  await openDemoReady(page);
  await page.waitForTimeout(600); // 80ms cold pass must have run

  // Move into chapter 1 so the persisted count is mid-book, then pin the
  // contract: chLeft = per-file remainder, spread-adjusted like "min in ch.".
  await page.evaluate(() => jumpToTocIndex(1));
  await page.waitForFunction(() => chNavIdx === 1, null, { timeout: 12000 });
  await page.waitForTimeout(600); // cold pass for the new position

  const r = await page.evaluate(() => {
    const l = state.rendition.currentLocation();
    const d = l.start.displayed;
    const expected = Math.max(0, d.total - (d.page + (state.spreadOn ? 1 : 0)));
    closeBook(); // flushes the debounced _recentPending synchronously
    return {
      expected,
      rec: (JSON.parse(localStorage.getItem('folio-recents') || '[]'))[0] || null,
    };
  });
  expect(r.rec, 'the demo book lands on the recents history').toBeTruthy();
  expect(r.rec.title).toBe('The Time Machine');
  expect(typeof r.rec.chLeft, 'pages till next chapter persists as a number').toBe('number');
  expect(r.rec.chLeft, 'chLeft equals the per-file remainder (spread-adjusted)').toBe(r.expected);
  expect(r.rec.chNext, 'the next chapter label persists alongside the count').toBeTruthy();

  const phrase = r.rec.chLeft <= 0 ? 'next page begins a new chapter'
    : r.rec.chLeft === 1 ? '1 page till next chapter'
    : r.rec.chLeft + ' pages till next chapter';
  await expect(page.locator('.recent-card').first().locator('.recent-chleft'))
    .toHaveText(phrase);
});

test('SHELF2 final TOC chapter clears the line; Next pill tooltip carries the page hint', async ({ page }) => {
  await fresh(page);
  await openDemoReady(page);
  await page.waitForTimeout(600);

  const nextTitle = await page.evaluate(() => document.getElementById('chLabelNext').title);
  expect(nextTitle, 'tooltip names the next chapter and appends the pages hint')
    .toMatch(/^Next: .+ · \d+ pages?$/);

  await page.evaluate(() => jumpToTocIndex(tocItems.length - 1));
  await page.waitForFunction(() => chNavIdx === tocItems.length - 1, null, { timeout: 12000 });
  await page.waitForTimeout(600); // cold pass persists the final-chapter position

  const rec = await page.evaluate(() => {
    closeBook();
    return (JSON.parse(localStorage.getItem('folio-recents') || '[]'))[0] || null;
  });
  expect(rec && rec.chLeft === null, 'final chapter -> count explicitly cleared (stale value must not linger)').toBe(true);
  await expect(page.locator('.recent-card').first().locator('.recent-chleft')).toHaveCount(0);
});

test('SHELF3 reading strip appends pages-till-next-ch. in the badge page numbers', async ({ page }) => {
  await fresh(page);
  await openDemoReady(page);
  await page.waitForTimeout(600); // hot pass wrote the strip segment

  // Pin the strip contract independently of the app's helper: the segment
  // equals the per-file remainder (spread-adjusted), or the boundary phrase.
  const strip = await page.evaluate(() => {
    const l = state.rendition.currentLocation();
    const d = l.start.displayed;
    const n = Math.max(0, d.total - (d.page + (state.spreadOn ? 1 : 0)));
    return {
      badge: document.getElementById('pageBadge').textContent,
      time: document.getElementById('timeLeft').textContent,
      segment: n === 0 ? ' · ch. ends this page'
        : ` · ${n === 1 ? '1 page' : n + ' pages'} till next ch.`,
    };
  });
  expect(strip.badge).toMatch(/^Page \d+ of \d+$/);
  expect(strip.time.endsWith(strip.segment), 'strip ends with exactly the computed segment')
    .toBe(true);

  // On the final TOC chapter there is no next chapter: the segment must go.
  await page.evaluate(() => jumpToTocIndex(tocItems.length - 1));
  await page.waitForFunction(() => chNavIdx === tocItems.length - 1, null, { timeout: 12000 });
  await page.waitForTimeout(300);
  const strip2 = await page.evaluate(() => document.getElementById('timeLeft').textContent);
  expect(strip2, 'final chapter -> no pages-till-next segment').not.toMatch(/till next ch\./);
  expect(strip2).not.toMatch(/ch\. ends this page/);
});

test('SHELF4 the ✕ affordance removes a book from history without opening it', async ({ page }) => {
  await fresh(page);
  await openDemoReady(page);
  await page.waitForTimeout(700);
  await page.evaluate(() => { closeBook(); goHome(); });   // flush the record, then show the landing
  await page.locator('.recent-card').first().waitFor({ timeout: 9000 });

  const card = page.locator('.recent-card').first();
  const btn = card.locator('.recent-remove');
  await expect(btn, 'one remove affordance per card').toHaveCount(1);
  expect(await btn.getAttribute('aria-label')).toMatch(/^Remove .+ from history$/);
  // desk-reveal contract: hidden until hover, shown on hover (pointer-events follow)
  expect(parseFloat(await btn.evaluate(el => getComputedStyle(el).opacity))).toBe(0);
  await card.hover();
  await expect(btn).toHaveCSS('opacity', '1');

  await btn.click();
  await page.waitForFunction(
    () => (JSON.parse(localStorage.getItem('folio-recents') || '[]')).length === 0,
    null, { timeout: 9000 });
  await expect(page.locator('.recent-card')).toBeHidden();
  expect(await page.evaluate(() => document.body.classList.contains('state-reading')),
    'the remove click must not trigger the card\'s open handler').toBe(false);
  await expect(page.locator('#toast')).toContainText('Removed');
  await expect(page.locator('#toast')).toContainText('from reading history');
});

test('SHELF5 removal sweeps per-book records and the cached buffer', async ({ page }) => {
  await fresh(page);
  await openDemoReady(page);
  await page.waitForTimeout(700);
  await page.evaluate(() => { closeBook(); goHome(); });
  await page.locator('.recent-card').first().waitFor({ timeout: 9000 });

  // Guarantee every record family exists for the demo title before removal.
  await page.evaluate(async () => {
    StoreKV.set('thumb:The Time Machine', 'data:image/png;base64,AAA');
    StoreKV.set('folio-locs:The Time Machine', { title: 'The Time Machine', total: 3, locations: ['a', 'b', 'c'] });
    StoreKV.set('typo:The Time Machine', { a: 1 });
    StoreKV.set('pos:The Time Machine:test', { cfi: 'epubcfi(x)' });
    await BookStorage.saveBook({ title: 'The Time Machine', buffer: new ArrayBuffer(16) });
  });

  const card = page.locator('.recent-card').first();
  await card.hover();
  await card.locator('.recent-remove').click();
  await page.waitForFunction(
    () => (JSON.parse(localStorage.getItem('folio-recents') || '[]')).length === 0,
    null, { timeout: 9000 });
  await page.waitForTimeout(400); // fire-and-forget IDB deletes

  const st = await page.evaluate(async () => ({
    thumb: StoreKV.get('thumb:The Time Machine') || null,
    locs: StoreKV.get('folio-locs:The Time Machine') || null,
    typo: StoreKV.get('typo:The Time Machine') || null,
    pos: StoreKV.get('pos:The Time Machine:test') || null,
    book: await BookStorage.getBook('The Time Machine'),
  }));
  expect(st.thumb, 'cover thumb swept').toBeNull();
  expect(st.locs, 'locations cache swept').toBeNull();
  expect(st.typo, 'typography prefs swept').toBeNull();
  expect(st.pos, 'position records swept').toBeNull();
  expect(st.book, 'cached buffer pruned').toBeFalsy();
});

test('SHELF6 the remove affordance is keyboard-operable and the last removal hides the shelf', async ({ page }) => {
  await fresh(page);
  await openDemoReady(page);
  await page.waitForTimeout(700);
  await page.evaluate(() => { closeBook(); goHome(); });
  await page.locator('.recent-card').first().waitFor({ timeout: 9000 });

  const btn = page.locator('.recent-card').first().locator('.recent-remove');
  await btn.focus();
  await expect(btn).toHaveCSS('opacity', '1');   // focus-within reveals it
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => (JSON.parse(localStorage.getItem('folio-recents') || '[]')).length === 0,
    null, { timeout: 9000 });
  // Last entry gone: the whole shelf collapses (display:none), not an empty strip.
  await expect(page.locator('.recent-card')).toHaveCount(0);
  expect(await page.evaluate(() => document.getElementById('recentShelf').style.display))
    .toBe('none');
});
