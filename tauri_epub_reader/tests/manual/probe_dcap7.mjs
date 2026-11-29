// User's exact scenario: Overwhelmed ch.3, dropCaps OFF (default) — the
// publisher span must neutralize + re-render aligned, ink-colored.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'G:/books/Overwhelmed - Claudia Hammond.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8143', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8143/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; settings.pageOrnaments = false; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'overwhelmed.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(1000);
await page.evaluate((i) => { try { jumpToTocIndex(i); } catch(e){} }, 9);
await page.waitForTimeout(2500);
const g = await page.evaluate(() => {
  const frs = [...document.querySelectorAll('#viewer iframe')]
    .map(f => ({ f, r: f.getBoundingClientRect() }))
    .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
  const d = frs[0].f.contentDocument;
  const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
  const kid = p && p.firstElementChild;
  const cs = getComputedStyle(p, '::first-letter');
  return {
    para: (p.textContent || '').slice(0, 30),
    dropCapsSetting: settings.dropCaps,
    marked: kid ? !!kid.dataset.folioPubDropcap : false,
    hasClass: d.documentElement.classList.contains('folio-has-pub-dropcap'),
    kidFloat: kid ? getComputedStyle(kid).cssFloat : null,
    letterColor: cs.color, letterFs: cs.fontSize, letterLh: cs.lineHeight, paraLh: getComputedStyle(p).lineHeight,
  };
});
console.log(JSON.stringify(g));
const box = await page.evaluate(() => {
  const frs = [...document.querySelectorAll('#viewer iframe')]
    .map(f => f.getBoundingClientRect());
  return frs.sort((a, b) => (b.width * b.height) - (a.width * a.height))[0].toJSON();
});
await page.screenshot({ path: 'tests/manual/seuss-probe/dcap-final3.png', clip: { x: box.x, y: Math.max(0, box.y), width: Math.min(box.width, 700), height: 420 } });
await browser.close(); srv.kill();
console.log('done');
