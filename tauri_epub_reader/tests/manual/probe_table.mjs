// Table-fragmentation probe: open the Taoism book, jump to the parallels
// table, measure wrapper overflow + per-row column positions.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'D:/calibre_common_library/calibre/Holmes Welch/Taoism_ The Parting of the Way (3372)/Taoism_ The Parting of the Way - Holmes Welch.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8136', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8136/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'taoism.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(1200);
// jump: the table chapter is 03_part1 — find its TOC index by title
const toc = await page.evaluate(() => tocItems.map((t, i) => i + ':' + (t.label || t.title || '')).slice(0, 12));
console.log('TOC:', JSON.stringify(toc));
await page.evaluate((idx) => { try { jumpToTocIndex(idx); } catch(e){} }, 3);
await page.waitForTimeout(2500);
const geo = await page.evaluate(() => {
  const frs = [...document.querySelectorAll('#viewer iframe')]
    .map(f => ({ f, r: f.getBoundingClientRect() }))
    .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
  const d = frs[0].f.contentDocument;
  const wrap = d.querySelector('.table-container');
  const table = d.querySelector('.comparison-table');
  if (!wrap || !table) return { err: 'no table', para: (d.body.textContent || '').slice(0, 60) };
  const cs = getComputedStyle(wrap);
  const wr = wrap.getBoundingClientRect();
  const tr = table.getBoundingClientRect();
  const rows = [...table.querySelectorAll('tbody tr')].map(r => {
    const rr = r.getBoundingClientRect();
    return { y: Math.round(rr.y), x: Math.round(rr.x), h: Math.round(rr.height), w: Math.round(rr.width) };
  });
  return {
    wrapOverflowX: cs.overflowX, wrapOverflowY: cs.overflowY, wrapH: Math.round(wr.height), wrapW: Math.round(wr.width),
    tableH: Math.round(tr.height), frameH: Math.round(frs[0].r.height),
    rowCount: rows.length, rowXs: [...new Set(rows.map(r => r.x))], firstRows: rows.slice(0, 4), lastRows: rows.slice(-4),
  };
});
console.log(JSON.stringify(geo, null, 1));
// visual: page through the chapter and screenshot each spread
for (let i = 0; i < 8; i++) {
  await page.screenshot({ path: 'tests/manual/seuss-probe/table-seq-' + i + '.png' });
  await page.evaluate(() => turn(1));
  await page.waitForTimeout(1300);
}
console.log('seq screenshots done');
await browser.close(); srv.kill();
