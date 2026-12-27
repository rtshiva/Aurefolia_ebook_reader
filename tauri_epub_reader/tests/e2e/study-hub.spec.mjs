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

test('SH3 clicking recent cover zooms to single-page size and flips open', async ({ page }) => {
  await fresh(page);
  await openDemo(page);
  await page.waitForFunction(() => !state.loading && !!state.rendition, null, { timeout: 12000 });
  await page.evaluate(() => { closeBook(); goHome(); });
  await page.waitForFunction(() => !document.body.classList.contains('state-reading'), null, { timeout: 5000 });

  await page.locator('#recentList .recent-card').first().click();
  await page.waitForFunction(() => !!document.querySelector('body > div[data-folio-open="recent"]'), null, { timeout: 5000 });
  const mid = await page.evaluate(() => {
    const g = document.querySelector('body > div[data-folio-open="recent"]');
    return {
      origin: getComputedStyle(g).transformOrigin,
      stageHidden: document.body.classList.contains('book-opening'),
      rightHalfTarget: g.getAnimations().some(a => {
        const kf = a.effect && a.effect.getKeyframes ? a.effect.getKeyframes() : [];
        const placed = kf[1] && kf[1].transform ? kf[1].transform : '';
        const m = placed.match(/translate\(([-\d.]+)px,/);
        return m ? (parseFloat(g.style.left) + parseFloat(m[1])) >= innerWidth / 2 - 2 : false;
      }),
    };
  });
  expect(mid.origin).toBe('0px 0px');
  expect(mid.stageHidden).toBe(true);
  expect(mid.rightHalfTarget).toBe(true);

  await page.waitForFunction(() => {
    const g = document.querySelector('body > div[data-folio-open="recent"]');
    return document.body.classList.contains('state-reading') && !document.body.classList.contains('book-opening') && !state.loading && !g;
  }, null, { timeout: 12000 });
});

test('SH4 bookshelf ledge, close-book flip, chapter gleam, and backup restore work cleanly', async ({ page }) => {
  await fresh(page);
  await openDemo(page);
  await page.waitForFunction(() => !state.loading && !!state.rendition, null, { timeout: 12000 });

  // Chapter-cross flash triggers gilt edge gleam (#wrap.ch-gleam)
  await page.evaluate(() => window.showChFlash('Chapter II'));
  expect(await page.evaluate(() => document.getElementById('wrap').classList.contains('ch-gleam'))).toBe(true);

  // Add a highlight + setting change, then test backup/restore round-trip
  await page.evaluate(() => {
    Highlights.add('epubcfi(/6/6!/4/2/1:0)', 'blue', 'Backup test passage');
    settings.size = 22;
    save();
  });
  const backupJson = await page.evaluate(() => {
    const kv = {};
    for (const [k, v] of StoreKV.mem.entries()) {
      if (typeof k === 'string' && !k.startsWith('folio-locs:') && !k.startsWith('thumb:')) kv[k] = v;
    }
    return JSON.stringify({ version: 1, settings, kv });
  });

  // Wipe highlight + reset size, then restore from JSON
  await page.evaluate((raw) => {
    StoreKV.set('highlights', []);
    settings.size = 19.5;
    save();
    window.restoreBackupJson(raw);
  }, backupJson);
  const restored = await page.evaluate(() => ({
    size: settings.size,
    hlCount: Highlights.all().length,
  }));
  expect(restored.size).toBe(22);
  expect(restored.hlCount).toBe(1);

  // Returning Home triggers close-book animation and reveals the shelf ledge
  await page.click('#btnHome');
  await page.waitForFunction(() => !document.body.classList.contains('state-reading'), null, { timeout: 5000 });
  await expect(page.locator('#recentShelf .recent-shelf-ledge')).toBeVisible();
});

test('SH5 footnote jump button, lightbox zoom/pan, vocab note, and finis export work', async ({ page }) => {
  await fresh(page);
  await openDemo(page);
  await page.waitForFunction(() => !state.loading && !!state.rendition, null, { timeout: 12000 });

  // 1. Footnote popup with Jump to note button
  await page.evaluate(() => {
    const note = document.createElement('div');
    note.textContent = 'Endnote explanation text';
    Footnotes.show(note, 200, 200, () => { window.__fnJumped = true; });
  });
  await expect(page.locator('#fnPop')).toHaveClass(/show/);
  await expect(page.locator('#fnPop .fn-jump')).toBeVisible();
  await page.locator('#fnPop .fn-jump').click();
  expect(await page.evaluate(() => !!window.__fnJumped)).toBe(true);

  // 2. Lightbox zoom & reset
  await page.evaluate(() => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    Lightbox.open(png);
  });
  await expect(page.locator('#lightbox')).toHaveClass(/show/);
  await expect(page.locator('#lightbox .lb-zoom-lbl')).toHaveText('100%');
  await page.locator('#lightbox button[data-lb="in"]').click();
  await expect(page.locator('#lightbox .lb-zoom-lbl')).toHaveText('140%');
  await page.locator('#lightbox button[data-lb="reset"]').click();
  await expect(page.locator('#lightbox .lb-zoom-lbl')).toHaveText('100%');
  await page.evaluate(() => Lightbox.close());

  // 3. Vocab personal note + Study Browser + Finis summary
  await page.evaluate(() => {
    VocabLog.add('recondite', 'I — The Fourth Dimension', 'epubcfi(/6/4!/4/2/1:0)');
    VocabLog.setNote('recondite', 'little known; abstruse');
    window.renderVocabList();
    window.fillFinisMeta();
  });
  await expect(page.locator('#vocList')).toContainText('little known; abstruse');
  await expect(page.locator('#finisMeta')).toContainText('1 word');
  await expect(page.locator('#btnFinisExport')).toHaveCSS('display', 'block');
});

test('SH6 landing Open a book primary button has readable contrast across all themes', async ({ page }) => {
  await fresh(page);
  const themes = ['paper', 'light', 'sepia', 'ember', 'aizome', 'emerald', 'velvet', 'midnight', 'oled'];
  for (const theme of themes) {
    await page.evaluate((th) => {
      document.documentElement.setAttribute('data-theme', th);
      document.documentElement.removeAttribute('data-rr');
    }, theme);
    const { fg, bg } = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('btnOpen'));
      return { fg: cs.color, bg: cs.backgroundColor };
    });
    expect(fg, `theme ${theme} text must contrast with background`).not.toBe(bg);
  }
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'paper');
    document.documentElement.setAttribute('data-rr', 'royal-maroon');
  });
  const rr = await page.evaluate(() => {
    const cs = getComputedStyle(document.getElementById('btnOpen'));
    return { fg: cs.color, bg: cs.backgroundColor, bgImage: cs.backgroundImage };
  });
  expect(rr.bgImage).toContain('linear-gradient');
  expect(rr.fg).not.toBe(rr.bg);
  expect(rr.bgImage).not.toContain(rr.fg);
});
