import { test, expect } from '@playwright/test';
import { fresh } from './helpers.mjs';
import { zipStore } from './helpers.mjs';

// Fixed-layout (rendition:layout=pre-paginated) books — scanned picture books
// with page-spread-paired full-page images. epub.js has a native FXL path
// (slot-locked views + Contents.fit() scaling); these tests pin the app-side
// integration: the opening-leaf must NOT flatten the fit() scaler (the
// empty-title-page regression), the stage must follow the page aspect, and
// spread pairing must assemble left/right scans flush at the fold.

// Page scans are drawn on canvas in the app context and come back as base64
// PNGs; the EPUB is assembled node-side (setInputFiles needs a real buffer).
async function buildFxlBuf(page, { pairs = 3 } = {}) {
  const art = await page.evaluate(async (PAIRS) => {
    const draw = (fill, tag) => {
      const c = document.createElement('canvas');
      c.width = 400; c.height = 600;
      const x = c.getContext('2d');
      x.fillStyle = fill; x.fillRect(0, 0, 400, 600);
      x.fillStyle = '#ffffff'; x.font = '700 60px sans-serif';
      x.fillText(tag, 140, 320);
      return c;
    };
    const b64 = async (canvas) => {
      const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      const buf = await blob.arrayBuffer();
      let s = '';
      const u8 = new Uint8Array(buf);
      for (let i = 0; i < u8.length; i += 0x8000) {
        s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      }
      return btoa(s);
    };
    const out = { coverB64: await b64(draw('#1a5c3a', 'COVER')), pages: [] };
    for (let i = 1; i <= PAIRS * 2; i++) {
      const side = (i % 2 === 1) ? 'left' : 'right';
      out.pages.push({
        n: String(i).padStart(3, '0'),
        side,
        b64: await b64(draw(side === 'left' ? '#26547c' : '#7a3b2e', 'P' + i)),
      });
    }
    return out;
  }, pairs);

  const pageXhtml = (n) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><meta charset="utf-8"/><meta name="viewport" content="width=400, height=600"/><title>Page ${n}</title>
<link href="style.css" rel="stylesheet" type="text/css"/></head>
<body><div class="page"><img class="page-img" src="img_${n}.png" alt=""/></div></body>
</html>`;
  const titleXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><meta charset="utf-8"/><meta name="viewport" content="width=400, height=600"/><title>Cover</title>
<link href="style.css" rel="stylesheet" type="text/css"/></head>
<body><div class="page"><img class="page-img" src="cover.png" alt="cover"/></div></body>
</html>`;
  const spine = ['<itemref idref="titlepage" properties="rendition:page-spread-center"/>'];
  const manifest = [
    '<item href="cover.png" id="covimg" media-type="image/png"/>',
    '<item href="style.css" id="css" media-type="text/css"/>',
    '<item href="titlepage.xhtml" id="titlepage" media-type="application/xhtml+xml"/>',
  ];
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '  <rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n' +
      '</container>'],
    ['style.css',
      '@page{margin:0}html,body{margin:0;padding:0;width:100%;height:100%;background:#fff}' +
      'div.page{width:100%;height:100%;display:flex;align-items:center;justify-content:center}' +
      'img.page-img{max-width:100%;max-height:100%}'],
    ['cover.png', Buffer.from(art.coverB64, 'base64')],
    ['titlepage.xhtml', titleXhtml],
  ];
  for (const p of art.pages) {
    files.push([`img_${p.n}.png`, Buffer.from(p.b64, 'base64')]);
    files.push([`p_${p.n}.xhtml`, pageXhtml(p.n)]);
    manifest.push(`<item href="img_${p.n}.png" id="i_${p.n}" media-type="image/png"/>`);
    manifest.push(`<item href="p_${p.n}.xhtml" id="p_${p.n}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="p_${p.n}" properties="page-spread-${p.side}"/>`);
  }
  files.push(['content.opf',
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">\n' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
    '<dc:identifier id="bid">urn:folio:test:fxl</dc:identifier>\n' +
    '<dc:title>FXL Test Book</dc:title><dc:language>en</dc:language>\n' +
    '<meta property="rendition:layout">pre-paginated</meta>\n' +
    '<meta property="rendition:spread">landscape</meta>\n' +
    '</metadata>\n' +
    `<manifest>${manifest.join('')}</manifest>\n` +
    `<spine>${spine.join('')}</spine>\n</package>`]);
  return Buffer.from(zipStore(files));
}

async function openFxl(page, opts = {}) {
  await fresh(page);
  const buf = await buildFxlBuf(page, opts);
  await page.setInputFiles('#file', { name: 'fxl-test.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 15000 });
  await page.waitForTimeout(1200);
}

// Frame snapshot: manager view sections + per-frame image geometry in page coords.
async function fxlSnapshot(page) {
  return await page.evaluate(() => {
    const mgr = state.rendition.manager;
    const views = mgr.views.all().map(v => v.section ? v.section.index : '?');
    const imgs = [];
    for (const f of document.querySelectorAll('#viewer iframe')) {
      const fr = f.getBoundingClientRect();
      const img = f.contentDocument && f.contentDocument.querySelector('img');
      if (!img) continue;
      const r = img.getBoundingClientRect();
      imgs.push({
        px: fr.x + r.x, py: fr.y + r.y, w: r.width, h: r.height,
        natural: [img.naturalWidth, img.complete],
        scale: (() => { const m = new DOMMatrixReadOnly(getComputedStyle(f.contentDocument.body).transform); return [m.a, m.d, m.e, m.f]; })(),
      });
    }
    imgs.sort((a, b) => a.px - b.px);
    const midGap = imgs.length >= 2 ? imgs[1].px - (imgs[0].px + imgs[0].w) : null;
    return { views, imgs, midGap, spreadOn: !!state.spreadOn };
  });
}

test.describe('fixed-layout (pre-paginated) books', () => {
  // fresh() + canvas PNG build + FXL open don't fit the default 15s budget.
  test.setTimeout(45000);

  test('FXL1 opening title page renders scaled in the right slot (empty-leaf regression)', async ({ page }) => {
    await openFxl(page);
    const snap = await fxlSnapshot(page);
    // FXL engine active
    const fx = await page.evaluate(() => ({
      meta: state.book.package.metadata.layout,
      name: state.rendition.manager.layout.name,
      divisor: state.rendition.manager.layout.divisor,
    }));
    expect(fx.meta, 'OPF rendition:layout parsed').toBe('pre-paginated');
    expect(fx.name, 'epub.js FXL layout active').toBe('pre-paginated');
    expect(fx.divisor, 'spread divisor').toBe(2);
    // cover view alone, in the RIGHT slot, scaled (not translated!) and visible
    expect(snap.views).toEqual([0]);
    expect(snap.imgs.length, 'cover image present').toBe(1);
    const img = snap.imgs[0];
    const vw = await page.evaluate(() => document.getElementById('viewer').getBoundingClientRect().width);
    expect(img.scale[2], 'no leaf translateX on the fit()-scaled body').toBe(0);
    expect(img.scale[3], 'no leaf translateY').toBe(0);
    expect(img.scale[0], 'uniform fit scale applied (not flattened by the leaf CSS)').toBeGreaterThan(0.3);
    expect(img.scale[0], 'uniform — x and y match').toBe(img.scale[1]);
    expect(img.w, 'scan fills the slot width (aspect-fit stage)').toBeGreaterThan(vw * 0.45);
    expect(img.py, 'scan starts at the slot top (full-bleed height)').toBeLessThan(120);
  });

  test('FXL2 turns pair page-spread-left/right scans flush at the fold', async ({ page }) => {
    await openFxl(page);
    await page.evaluate(() => turn(1));
    await page.waitForTimeout(1300);
    let snap = await fxlSnapshot(page);
    expect(snap.views, 'left+right paired after a turn').toEqual([1, 2]);
    expect(snap.imgs.length).toBe(2);
    expect(snap.midGap, 'scans meet at the spine (<= 2px)').toBeLessThanOrEqual(2);
    expect(snap.midGap).toBeGreaterThanOrEqual(-2);
    for (const im of snap.imgs) {
      expect(im.natural[1], 'image loaded').toBe(true);
      expect(im.scale[2], 'no leaf translate on content pages').toBe(0);
    }
    // second turn keeps pairing
    await page.evaluate(() => turn(1));
    await page.waitForTimeout(1300);
    snap = await fxlSnapshot(page);
    expect(snap.views).toEqual([3, 4]);
    // and back returns to the previous pair
    await page.evaluate(() => turn(-1));
    await page.waitForTimeout(1300);
    snap = await fxlSnapshot(page);
    expect(snap.views).toEqual([1, 2]);
  });

  test('FXL3 direct jump onto a right page assembles its pair', async ({ page }) => {
    await openFxl(page);
    // si=4 is page-spread-right — a TOC/resume-style jump must show [3|4]
    await page.evaluate(() => state.rendition.display(4));
    await page.waitForTimeout(1400);
    const snap = await fxlSnapshot(page);
    expect(snap.views, 'right-page jump pairs its left partner').toEqual([3, 4]);
    expect(snap.midGap).toBeLessThanOrEqual(2);
  });

  test('FXL4 single-page mode fits the scan full-height', async ({ page }) => {
    await openFxl(page);
    await page.evaluate(() => { settings.spread = 'off'; save(); });
    await page.evaluate(() => applySpread());
    await page.waitForTimeout(1500);
    const snap = await fxlSnapshot(page);
    expect(snap.spreadOn).toBe(false);
    expect(snap.views.length).toBe(1);
    expect(snap.imgs.length).toBe(1);
    const im = snap.imgs[0];
    const vh = await page.evaluate(() => document.getElementById('viewer').getBoundingClientRect().height);
    expect(im.h, 'scan fills the single-page slot height').toBeGreaterThan(vh * 0.9);
  });

  test('FXL5 reflowable books keep the leaf body shift (non-FXL regression)', async ({ page }) => {
    await fresh(page);
    await page.click('#btnDemo');
    await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 12000 });
    await page.waitForTimeout(900);
    const st = await page.evaluate(() => ({
      fxl: !!(state.book.package.metadata && state.book.package.metadata.layout === 'pre-paginated'),
      css: (state.rendition.manager.views.all()
        .map(v => v.contents && v.contents.document && v.contents.document.getElementById('folio-dyn'))
        .filter(Boolean)[0] || {}).textContent || '',
    }));
    expect(st.fxl, 'demo book is reflowable').toBe(false);
    expect(st.css, 'reflowable leaf CSS keeps the body shift').toContain('html.folio-first-leaf body{transform');
  });
});
