/* global onRelocatedCold */
// Book layout & physical dressing (BL-*): spread proportions and margins,
// the paper-edge sheen layers, the spine-valley sheen, and the drawer
// desk-shift (stage yields toward the free side without EPUB reflow).
import { test, expect } from '@playwright/test';
import { fresh, openDemoReady, zipStore } from './helpers.mjs';

test.beforeEach(async ({ page }) => { await fresh(page); });

const spreadMetrics = (page) => page.evaluate(() => {
  const cs = getComputedStyle(document.documentElement);
  const mw = parseFloat(cs.getPropertyValue('--mw'));
  const gut = parseFloat(cs.getPropertyValue('--gut'));
  const r = document.getElementById('wrap').getBoundingClientRect();
  return {
    mw, gut,
    width: r.width,
    left: r.left,
    right: innerWidth - r.right,
    spread: document.body.classList.contains('spread'),
    overflow: document.documentElement.scrollWidth > innerWidth,
  };
});

test('BL1 large desktop: pages cap near 950px, spread centred with >=24px margins', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openDemoReady(page);
  const m = await spreadMetrics(page);
  expect(m.spread).toBe(true);
  expect(m.width).toBeCloseTo(m.mw, 0);
  // each page stays within the ~960px ceiling (950 cap + slack)
  expect((m.mw - m.gut) / 2).toBeLessThanOrEqual(960);
  // outer margins balanced and never below the 24px floor
  expect(m.left).toBeGreaterThanOrEqual(24);
  expect(m.right).toBeGreaterThanOrEqual(24);
  expect(Math.abs(m.left - m.right)).toBeLessThanOrEqual(1.5);
  expect(m.overflow).toBe(false);
});

test('BL2 cramped window: auto fallback to a centred single page, no overflow', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 720 });
  await openDemoReady(page);
  const m = await spreadMetrics(page);
  // below ~15px auto size a spread stops being readable -> single page
  expect(m.spread).toBe(false);
  expect(m.overflow).toBe(false);
  expect(Math.abs(m.left - m.right)).toBeLessThanOrEqual(1.5);
  expect(m.left).toBeGreaterThanOrEqual(24);
});

test('BL3 paper dressing layers: outer-edge sheen on #wrap, spine sheen in #gutter', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openDemoReady(page);
  const after = await page.evaluate(() => {
    const s = getComputedStyle(document.getElementById('wrap'), '::after');
    return { bg: s.backgroundImage, pe: s.pointerEvents, z: s.zIndex };
  });
  expect((after.bg.match(/linear-gradient/g) || []).length).toBeGreaterThanOrEqual(2);
  expect(after.pe).toBe('none');
  expect(after.z).toBe('6');
  const gutter = await page.evaluate(() => {
    const s = getComputedStyle(document.getElementById('gutter'));
    return { bg: s.backgroundImage, pe: s.pointerEvents };
  });
  // valley shadow + sheen tails = two gradient layers
  expect((gutter.bg.match(/linear-gradient/g) || []).length).toBeGreaterThanOrEqual(2);
  expect(gutter.pe).toBe('none');
});

test('BL4 drawer desk-shift: stage slides clear of the TOC and returns on close', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openDemoReady(page);
  const before = (await spreadMetrics(page)).left;
  await page.keyboard.press('t');
  await page.waitForFunction(() => document.body.classList.contains('toc-open'), null, { timeout: 5000 });
  await page.waitForFunction(() => document.getElementById('stage').classList.contains('desk-shift'), null, { timeout: 5000 });
  // the shift eases in over .4s — wait for the wrap to actually move
  await page.waitForFunction(
    (b) => document.getElementById('wrap').getBoundingClientRect().left > b + 5,
    before, { timeout: 9000 });
  const during = (await spreadMetrics(page)).left;
  // stage eases right, away from the left drawer, but never off-viewport
  expect(during).toBeGreaterThan(before);
  expect((await spreadMetrics(page)).right).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('stage').classList.contains('desk-shift'), null, { timeout: 5000 });
  // ease back out, then the book re-centres exactly
  await page.waitForFunction(
    (b) => Math.abs(document.getElementById('wrap').getBoundingClientRect().left - b) < 1.5,
    before, { timeout: 9000 });
  // assert within the same tolerance the settle-wait uses — the ease tail
  // can still be moving sub-pixel frames when the wait releases (racy at 0.5)
  expect(Math.abs((await spreadMetrics(page)).left - before)).toBeLessThanOrEqual(1.5);
});

test('BL5 desk-shift is transform-only: --mw unchanged while a drawer is open', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openDemoReady(page);
  const mwBefore = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--mw').trim());
  await page.keyboard.press('t');
  await page.waitForFunction(() => document.getElementById('stage').classList.contains('desk-shift'), null, { timeout: 5000 });
  const mwDuring = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--mw').trim());
  expect(mwDuring).toBe(mwBefore);
});

test('BL9 opening leaf shift: first section renders [blank | first page] in spread mode', async ({ page }) => {
  await openDemoReady(page);
  await page.waitForTimeout(1100); // cold pass + park settle
  const r = await page.evaluate(() => {
    const v = document.getElementById('viewer').getBoundingClientRect();
    let best = null, area = 0;
    for(const f of document.querySelectorAll('#viewer iframe')){
      const rr = f.getBoundingClientRect();
      if(rr.width * rr.height > area){ area = rr.width * rr.height; best = f; }
    }
    const d = best.contentDocument;
    const first = d.body.querySelector('p, h1, h2, div, img, section');
    const fr = first ? first.getBoundingClientRect() : null;
    return {
      vw: Math.round(v.width),
      cls: d.documentElement.classList.contains('folio-first-leaf'),
      tx: getComputedStyle(d.body).transform,
      firstLeft: fr ? Math.round(fr.left) : null,
      cacheHasCls: (pageCache.getChapterHtml(0) || '').includes('folio-first-leaf'),
      viewerCls: document.getElementById('viewer').classList.contains('folio-first-leaf'),
      viewerBg: getComputedStyle(document.getElementById('viewer')).backgroundColor,
      htmlBgImg: getComputedStyle(d.documentElement).backgroundImage,
    };
  });
  expect(r.cls, 'opening doc carries the shift class').toBe(true);
  const slot = Math.round(r.vw / 2);
  expect(r.tx, `body translated exactly one page slot (${slot}px)`)
    .toBe(`matrix(1, 0, 0, 1, ${slot}, 0)`);
  expect(r.firstLeft, 'first page content sits on the right-hand slot')
    .toBeGreaterThan(r.vw / 2);
  expect(r.cacheHasCls, 'compositor cache replays carry the same geometry').toBe(true);
  expect(r.viewerCls, 'viewer yields its paper for the desk-left look').toBe(true);
  expect(r.viewerBg, 'viewer background transparent over the desk').toBe('rgba(0, 0, 0, 0)');
  expect(r.htmlBgImg, 'html carries a background-image (blocks canvas propagation of body paper)')
    .not.toBe('none');
});

test('BL10 opening leaf shift: single-page mode renders unshifted', async ({ page }) => {
  await openDemoReady(page);
  await page.waitForTimeout(1100);
  await page.keyboard.press('d'); // auto -> on (still spread)
  await page.keyboard.press('d'); // on -> off (single page)
  await page.waitForFunction(() => !document.body.classList.contains('spread'), null, { timeout: 9000 });
  await page.waitForTimeout(900); // recreate + relocation
  const r = await page.evaluate(() => {
    let best = null, area = 0;
    for(const f of document.querySelectorAll('#viewer iframe')){
      const rr = f.getBoundingClientRect();
      if(rr.width * rr.height > area){ area = rr.width * rr.height; best = f; }
    }
    const d = best.contentDocument;
    return {
      cls: d.documentElement.classList.contains('folio-first-leaf'),
      tx: getComputedStyle(d.body).transform,
    };
  });
  expect(r.cls, 'no shift class in single-page mode').toBe(false);
  expect(r.tx, 'body not translated in single-page mode').toBe('none');
});

// DCL: drop caps. Books ship their own floated first-letter spans tuned to
// THEIR font metrics; under the app's forced font stack the cap lands below
// the neighbouring text's top (user-reported on a real epub). With the app's
// drop-caps feature on, publisher spans are marked + neutralized and the
// engine-aligned ::first-letter (initial-letter: 2) renders the cap instead;
// with the feature off the publisher's own design renders untouched.
function buildDclEpub() {
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
      '</container>'],
    ['OEBPS/style.css',
      '.dropcap{font-size:290%;margin:-0.18em 0em -0.4em 0em;float:left;}\n' +
      'p.noindent{text-indent:0em;}'],
    ['OEBPS/ch0.xhtml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head>' +
      '<link href="style.css" rel="stylesheet" type="text/css"/></head><body>' +
      '<p class="noindent"><span class="dropcap">I</span> know. This might sound like the last thing you want to hear, but some stress is ever-present in life and coping means accepting that.</p>' +
      '<p>Second paragraph with enough words to paginate naturally across the column width for the reader.</p>' +
      '</body></html>'],
    ['OEBPS/content.opf',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<dc:identifier id="bid">urn:folio:test:dcl</dc:identifier>\n' +
      '<dc:title>DCL Dropcap Test</dc:title><dc:language>en</dc:language>\n' +
      '</metadata>\n' +
      '<manifest><item id="c0" href="ch0.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="css" href="style.css" media-type="text/css"/></manifest>\n' +
      '<spine><itemref idref="c0"/></spine>\n</package>'],
    ];
  return Buffer.from(zipStore(files));
}

test('DCL1 publisher drop-cap spans yield to the engine-aligned app drop cap', async ({ page }) => {
  const buf = buildDclEpub();
  await page.setInputFiles('#file', { name: 'dcl.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 15000 });
  await page.waitForTimeout(900);

  // Feature OFF (default): the publisher span is STILL neutralized and the
  // letter re-rendered ink-colored — the publisher's hand-tuned cap misaligns
  // under the app's forced font metrics regardless of the setting.
  const off = await page.evaluate(() => {
    const d = [...document.querySelectorAll('#viewer iframe')]
      .map(f => f.contentDocument).find(Boolean);
    const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
    const kid = p.firstElementChild;
    const cs = getComputedStyle(p, '::first-letter');
    return { marked: !!kid.dataset.folioPubDropcap, float: getComputedStyle(kid).cssFloat,
             hasClass: d.documentElement.classList.contains('folio-has-pub-dropcap'),
             letterFs: cs.fontSize, paraFs: getComputedStyle(p).fontSize,
             dyn: d.getElementById('folio-dyn').textContent };
  });
  expect(off.marked, 'span marked even with the feature off').toBe(true);
  expect(off.float, 'feature off: publisher span still neutralized').toBe('none');
  expect(off.hasClass, 'doc class arms the scoped rule').toBe(true);
  expect(off.dyn, 'scoped ink-colored rule armed').toContain('html.folio-has-pub-dropcap body > p:first-of-type::first-letter');
  expect(parseFloat(off.letterFs), 'letter renders oversized (aligned, ink-colored)').toBeGreaterThan(parseFloat(off.paraFs) * 2);

  // Feature ON: span neutralized, ::first-letter carries initial-letter.
  await page.evaluate(() => { settings.dropCaps = true; save(); refreshCSS(); });
  await page.waitForTimeout(600);
  const on = await page.evaluate(() => {
    const d = [...document.querySelectorAll('#viewer iframe')]
      .map(f => f.contentDocument).find(Boolean);
    const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
    const kid = p.firstElementChild;
    const cs = getComputedStyle(p, '::first-letter');
    const pCs = getComputedStyle(p);
    return { float: getComputedStyle(kid).cssFloat, fs: getComputedStyle(kid).fontSize,
             letterFs: cs.fontSize, letterLh: cs.lineHeight, paraLh: pCs.lineHeight, paraFs: pCs.fontSize,
             dyn: d.getElementById('folio-dyn').textContent };
  });
  expect(on.float, 'feature on: publisher span neutralized').toBe('none');
  const bh = parseFloat(on.paraLh) * 2;
  expect(Math.abs(parseFloat(on.letterLh) - bh), 'float box = exactly the two line boxes').toBeLessThan(3);
  expect(parseFloat(on.letterFs), 'letter ink-scaled to fill the two-line block').toBeGreaterThan(parseFloat(on.paraFs) * 2);
  expect(on.dyn, 'neutralization rule armed').toContain('[data-folio-pub-dropcap]');
});

// TBL: table fragmentation. Publisher table wrappers set overflow-x:auto —
// a scroll container is monolithic in fragmentation, so a table taller than
// the page column gets CLIPPED at the column edge and its remaining rows
// never render anywhere (the next page opens with the post-table text).
// The app unwraps scroll containers around tables so rows flow across pages.
test('TBL1 scroll-container table wrappers fragment instead of clipping rows', async ({ page }) => {
  const rows = Array.from({ length: 16 }, (_, i) =>
    `<tr><td>Row ${i + 1} left cell with enough text to wrap into several lines inside the narrow column box</td>` +
    `<td>Row ${i + 1} right cell with enough text to wrap into several lines inside the narrow column box</td></tr>`).join('');
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
      '</container>'],
    ['OEBPS/style.css',
      '.table-container{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;margin:1.8em 0;}\n' +
      'table.comparison-table{width:100%;border-collapse:collapse;}\n' +
      'table.comparison-table td{padding:0.75em 1em;vertical-align:top;line-height:1.5;}'],
    ['OEBPS/ch0.xhtml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head>' +
      '<link href="style.css" rel="stylesheet" type="text/css"/></head><body>' +
      '<p>Intro paragraph before the table with enough words to fill some space in the column.</p>' +
      '<div class="table-container"><table class="comparison-table"><tbody>' + rows + '</tbody></table></div>' +
      '<p>Trailing paragraph after the table so the next page has follow-on content.</p>' +
      '</body></html>'],
    ['OEBPS/content.opf',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<dc:identifier id="bid">urn:folio:test:tbl</dc:identifier>\n' +
      '<dc:title>TBL Table Test</dc:title><dc:language>en</dc:language>\n' +
      '</metadata>\n' +
      '<manifest><item id="c0" href="ch0.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="css" href="style.css" media-type="text/css"/></manifest>\n' +
      '<spine><itemref idref="c0"/></spine>\n</package>'],
  ];
  const buf = Buffer.from(zipStore(files));
  await page.setInputFiles('#file', { name: 'tbl.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 15000 });
  await page.waitForTimeout(900);
  const r = await page.evaluate(() => {
    const d = [...document.querySelectorAll('#viewer iframe')]
      .map(f => f.contentDocument).find(Boolean);
    const wrap = d.querySelector('.table-container');
    const table = d.querySelector('table');
    const xs = [...new Set([...table.querySelectorAll('tbody tr')]
      .map(tr => Math.round(tr.getBoundingClientRect().x)))];
    return {
      overflowX: getComputedStyle(wrap).overflowX,
      overflowY: getComputedStyle(wrap).overflowY,
      rowCols: xs.length,
      dyn: d.getElementById('folio-dyn').textContent,
    };
  });
  expect(r.overflowX, 'wrapper no longer a scroll container (monolithic in fragmentation)').toBe('visible');
  expect(r.overflowY).toBe('visible');
  expect(r.rowCols, 'rows fragment across more than one page column').toBeGreaterThanOrEqual(2);
  expect(r.dyn, 'unwrap rule armed').toContain('div:has(table)');
});

// TBL2: the same monolith mechanism for code blocks — a <pre> styled
// overflow-x:auto taller than the column clips everything past the page
// edge (no horizontal-scroll UX exists inside a paginated column, so
// wrapping is the only correct rendering).
test('TBL2 code blocks wrap and fragment instead of clipping at the column', async ({ page }) => {
  const longLine = 'const total = items.map((item) => item.price * item.quantity).reduce((acc, value) => acc + value, 0); // and a trailing comment that keeps the line far beyond one column width';
  const lines = Array.from({ length: 24 }, (_, i) => `line ${i + 1}: ${longLine}`).join('\n');
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
      '</container>'],
    ['OEBPS/style.css', '.code{overflow-x:auto;background:#eee;}'],
    ['OEBPS/ch0.xhtml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head>' +
      '<link href="style.css" rel="stylesheet" type="text/css"/></head><body>' +
      '<p>Intro paragraph before the code listing with enough words to fill space in the column.</p>' +
      '<pre class="code">' + lines + '</pre>' +
      '<p>Trailing paragraph after the code listing.</p>' +
      '</body></html>'],
    ['OEBPS/content.opf',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<dc:identifier id="bid">urn:folio:test:tbl2</dc:identifier>\n' +
      '<dc:title>TBL2 Code Test</dc:title><dc:language>en</dc:language>\n' +
      '</metadata>\n' +
      '<manifest><item id="c0" href="ch0.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="css" href="style.css" media-type="text/css"/></manifest>\n' +
      '<spine><itemref idref="c0"/></spine>\n</package>'],
  ];
  const buf = Buffer.from(zipStore(files));
  await page.setInputFiles('#file', { name: 'tbl2.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 15000 });
  await page.waitForTimeout(900);
  const r = await page.evaluate(() => {
    const d = [...document.querySelectorAll('#viewer iframe')]
      .map(f => f.contentDocument).find(Boolean);
    const pre = d.querySelector('pre.code');
    const cs = getComputedStyle(pre);
    // a range over the whole listing: fragmented pre paints boxes at several column x positions
    const rg = d.createRange();
    rg.selectNodeContents(pre);
    const xs = [...new Set([...rg.getClientRects()].map(q => Math.round(q.x / 100) * 100))];
    return { overflowX: cs.overflowX, whiteSpace: cs.whiteSpace, fragCols: xs.length,
             dyn: d.getElementById('folio-dyn').textContent };
  });
  expect(r.overflowX, 'pre no longer a scroll container').toBe('visible');
  expect(r.whiteSpace, 'long code lines wrap so the height is honest').toBe('pre-wrap');
  expect(r.fragCols, 'listing fragments across more than one page column').toBeGreaterThanOrEqual(2);
  expect(r.dyn, 'pre unwrap rules armed').toContain('white-space:pre-wrap');
});

// DCL2: the other publisher drop-cap flavor — absolutely positioned letters.
test('DCL2 absolute-positioned publisher drop caps are neutralized too', async ({ page }) => {
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
      '</container>'],
    ['OEBPS/style.css', '.dropcap{font-size:290%;position:absolute;left:-0.1em;top:-0.55em;}'],
    ['OEBPS/ch0.xhtml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head>' +
      '<link href="style.css" rel="stylesheet" type="text/css"/></head><body>' +
      '<p class="noindent"><span class="dropcap">I</span>t was a bright cold day in April, and the clocks were striking thirteen. The hallway smelled of boiled cabbage and old rag mats.</p>' +
      '</body></html>'],
    ['OEBPS/content.opf',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<dc:identifier id="bid">urn:folio:test:dcl2</dc:identifier>\n' +
      '<dc:title>DCL2 Test</dc:title><dc:language>en</dc:language>\n' +
      '</metadata>\n' +
      '<manifest><item id="c0" href="ch0.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="css" href="style.css" media-type="text/css"/></manifest>\n' +
      '<spine><itemref idref="c0"/></spine>\n</package>'],
  ];
  const buf = Buffer.from(zipStore(files));
  await page.setInputFiles('#file', { name: 'dcl2.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 15000 });
  await page.waitForTimeout(900);
  await page.evaluate(() => { settings.dropCaps = true; save(); refreshCSS(); });
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => {
    const d = [...document.querySelectorAll('#viewer iframe')]
      .map(f => f.contentDocument).find(Boolean);
    const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
    const kid = p.firstElementChild;
    const cs = getComputedStyle(p, '::first-letter');
    return { marked: !!kid.dataset.folioPubDropcap, pos: getComputedStyle(kid).position,
             letterFs: cs.fontSize, paraFs: getComputedStyle(p).fontSize };
  });
  expect(r.marked, 'absolute-positioned drop letter detected').toBe(true);
  expect(r.pos, 'span neutralized to static inline').toBe('static');
  expect(parseFloat(r.letterFs), 'app drop cap renders oversized (publisher 290% gone)').toBeGreaterThan(parseFloat(r.paraFs) * 2);
});

test('BL11 image-only cover renders on right page with transparent left desk and survives zero-total relocation', async ({ page }) => {
  await fresh(page);
  // Pre-warm buildCSS while viewer is hidden/unopened (simulating landing resize/settings)
  await page.evaluate(() => { buildCSS(); });
  const png1x1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP8z4APMOGVHbHSAEEsAR32W5Y1AAAAAElFTkSuQmCC',
    'base64'
  );
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
      '</container>'],
    ['OEBPS/cover.png', png1x1],
    ['OEBPS/cover.xhtml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<!DOCTYPE html>\n' +
      '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Cover</title></head>\n' +
      '<body><div><img src="cover.png" alt="Cover"/></div></body></html>'],
    ['OEBPS/ch1.xhtml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<!DOCTYPE html>\n' +
      '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch1</title></head>\n' +
      '<body><h1>Chapter 1</h1><p>Body text.</p></body></html>'],
    ['OEBPS/content.opf',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<package xmlns="http://www.idpf.org/opf" version="3.0" unique-identifier="bid">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<dc:identifier id="bid">urn:folio:test:bl11</dc:identifier>\n' +
      '<dc:title>Cover Right Test</dc:title><dc:language>en</dc:language>\n' +
      '</metadata>\n' +
      '<manifest><item id="c0" href="cover.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="img0" href="cover.png" media-type="image/png"/></manifest>\n' +
      '<spine><itemref idref="c0"/><itemref idref="c1"/></spine>\n</package>'],
  ];
  const buf = Buffer.from(zipStore(files));
  await page.setInputFiles('#file', { name: 'bl11.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 15000 });
  await page.waitForTimeout(1000);

  const r = await page.evaluate(() => {
    // Also verify a transient total=0 relocation does not strip folio-first-leaf
    const loc = state.rendition.currentLocation();
    onRelocatedCold(loc, 0, 'Cover', { page: 1, total: 0 });
    const v = document.getElementById('viewer');
    const vr = v.getBoundingClientRect();
    const f = v.querySelector('iframe');
    const d = f.contentDocument;
    const img = d.querySelector('img');
    const ir = img.getBoundingClientRect();
    const pcs = d.getElementById('folio-pcs');
    return {
      vw: vr.width,
      imgLeftInIframe: ir.left,
      vLeaf: v.classList.contains('folio-first-leaf'),
      htmlLeaf: d.documentElement.classList.contains('folio-first-leaf'),
      vBg: getComputedStyle(v).backgroundColor,
      htmlBgImg: getComputedStyle(d.documentElement).backgroundImage,
      pcsDisplay: pcs ? getComputedStyle(pcs).display : 'none',
    };
  });
  expect(r.vLeaf, 'viewer keeps folio-first-leaf').toBe(true);
  expect(r.htmlLeaf, 'cover html keeps folio-first-leaf').toBe(true);
  expect(r.vBg, 'viewer background transparent for left desk').toBe('rgba(0, 0, 0, 0)');
  expect(r.htmlBgImg, 'html blocks canvas propagation').not.toBe('none');
  expect(r.imgLeftInIframe, 'cover image sits on the right-hand page').toBeGreaterThanOrEqual(r.vw / 2 - 2);
  expect(r.pcsDisplay, 'page corner ornaments hidden on image-only cover').toBe('none');
});
