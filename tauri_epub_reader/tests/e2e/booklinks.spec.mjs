// In-book link navigation on books whose OPF sits ABOVE their content dir
// (Calibre layout: root content.opf + OEBPS/*.xhtml). Two independent bugs
// made every such link dead in both packaged and web modes:
//   1. The chapter click handler parsed the raw href against the APP's
//      baseURI (srcdoc frames inherit the app URL), so "c2.xhtml" resolved
//      to http://<app-origin>/c2.xhtml and hit the external-link branch
//      (junk browser tab / system browser).
//   2. epub.js's Contents wiring installs an onclick property per anchor
//      that emits LINK_CLICKED with a <base>-resolved path — no <base> in
//      srcdoc frames — so rendition.display() got the bare relative href
//      and died in "No Section Found".
// LNK1 covers plain cross-file links, LNK2 cross-file fragments.
import { test, expect } from '@playwright/test';
import { fresh } from './helpers.mjs';

const para = (s) => s.repeat(40);

async function openSubdirBook(page) {
  await fresh(page);
  await page.evaluate(async (repeat) => {
    const chapter = (n, extra) => '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch' + n + '</title></head><body>' +
      '<h1>Chapter ' + n + '</h1><p id="anchor' + n + '">' + repeat + '</p>' + (extra || '') + '</body></html>';
    const filler = 'Alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima. '.repeat(40);
    const files = {
      'mimetype': 'application/epub+zip',
      'META-INF/container.xml':
        '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      'content.opf':
        '<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.w3.org/2007/opf" version="2.0" unique-identifier="bid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><dc:identifier id="bid">urn:folio:subdir</dc:identifier><dc:title>Subdir Links</dc:title><dc:creator>Tester</dc:creator><dc:language>en</dc:language></metadata>' +
        '<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="c1" href="OEBPS/c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="OEBPS/c2.xhtml" media-type="application/xhtml+xml"/><item id="c3" href="OEBPS/c3.xhtml" media-type="application/xhtml+xml"/></manifest>' +
        '<spine toc="ncx"><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine></package>',
      'toc.ncx':
        '<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:folio:subdir"/></head><docTitle><text>Subdir</text></docTitle><navMap>' +
        '<navPoint id="n1" playOrder="1"><navLabel><text>Contents</text></navLabel><content src="OEBPS/c1.xhtml"/></navPoint>' +
        '<navPoint id="n2" playOrder="2"><navLabel><text>Chapter 2</text></navLabel><content src="OEBPS/c2.xhtml"/></navPoint>' +
        '<navPoint id="n3" playOrder="3"><navLabel><text>Chapter 3</text></navLabel><content src="OEBPS/c3.xhtml"/></navPoint>' +
        '</navMap></ncx>',
      'OEBPS/c1.xhtml': chapter(1, '<p><a href="c2.xhtml" id="lnk2">Go to Chapter 2</a></p><p><a href="c3.xhtml#anchor3" id="lnk3">Go to Chapter 3 anchor</a></p>'),
      'OEBPS/c2.xhtml': chapter(2, filler),
      // c3 is built by hand: one h1, three filler pages of paragraphs, then
      // a UNIQUE anchor several pages deep (chapter()'s own anchor#<n> p is
      // deliberately not used — a duplicated id would make getElementById
      // resolve to the first, top-of-file paragraph and the LNK2 assertion
      // would pass/fail on book structure, not on the link jump).
      'OEBPS/c3.xhtml': '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch3</title></head><body>' +
        '<h1>Chapter 3</h1><p>' + filler + '</p><p>' + filler + '</p><p>' + filler + '</p>' +
        '<p id="anchor3">THE ANCHOR TARGET - deep in chapter three. ' + filler + '</p>' +
        '<p>' + filler + '</p><p>' + filler + '</p></body></html>',
    };
    const zip = new JSZip();
    for (const [k, v] of Object.entries(files)) zip.file(k, v);
    const b = await zip.generateAsync({ type: 'arraybuffer' });
    await openBuffer(b, 'Subdir Links');
  });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 12000 });
  await page.waitForFunction(() => tocItems && tocItems.length === 3, null, { timeout: 12000 });
  await page.waitForTimeout(600);
}

const loc = (page) => page.evaluate(() => {
  const l = state.rendition.currentLocation();
  return { href: l && l.start ? l.start.href : null };
});

test('LNK1 in-book relative link navigates on root-OPF/OEBPS layout', async ({ page }) => {
  await openSubdirBook(page);

  // in-book Contents page is the first section: click its link physically
  const frame = await (await import('./helpers.mjs')).viewerFrame(page);
  const st = await frame.evaluate(() => {
    const a = document.getElementById('lnk2');
    return { found: !!a, onclick: a ? String(a.onclick) : null };
  });
  expect(st.found).toBe(true);
  expect(st.onclick).toBe('null'); // epub.js's broken LINK_CLICKED wiring must be cleared
  await frame.locator('#lnk2').click();
  await page.waitForFunction(() => {
    try { return state.rendition.currentLocation().start.href === 'OEBPS/c2.xhtml'; } catch (e) { return false; }
  }, null, { timeout: 9000 });
  expect(await loc(page)).toEqual({ href: 'OEBPS/c2.xhtml' });
});

test('LNK2 cross-file fragment link lands on the anchor', async ({ page }) => {
  await openSubdirBook(page);

  const frame = await (await import('./helpers.mjs')).viewerFrame(page);
  await frame.evaluate(() => document.getElementById('lnk3').click());
  await page.waitForFunction(() => {
    try {
      const h = state.rendition.currentLocation().start.href;
      return h === 'OEBPS/c3.xhtml';
    } catch (e) { return false; }
  }, null, { timeout: 9000 });
  const l = await loc(page);
  expect(l.href).toBe('OEBPS/c3.xhtml');
  // anchor3 sits several pages deep (filler paragraphs above it); the first
  // relocated CFI can be the pre-pagination location, so wait a settle
  // cycle, then require the view to sit past the file's first spread.
  await page.waitForTimeout(1600);
  const pos = await page.evaluate(() => {
    const s = state.rendition.currentLocation().start;
    return { page: s.displayed ? s.displayed.page : 0 };
  });
  expect(pos.page).toBeGreaterThanOrEqual(2);
});
