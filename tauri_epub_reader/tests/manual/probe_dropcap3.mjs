// Final drop-cap probe on the real book: chapter 1 (publisher .dropcap span,
// TOC index 5) — ornaments off for clean pixel scans.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = 'tests/manual/seuss-probe';
const BOOK = 'G:/books/Overwhelmed - Claudia Hammond.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8135', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8135/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; settings.dropCaps = true; settings.pageOrnaments = false; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'overwhelmed.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(1200);
await page.evaluate((idx) => { try { jumpToTocIndex(idx); } catch(e){} }, 5);
await page.waitForTimeout(2500);
const geo = await page.evaluate(() => {
  const frs = [...document.querySelectorAll('#viewer iframe')]
    .map(f => ({ f, r: f.getBoundingClientRect() }))
    .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
  const d = frs[0].f.contentDocument;
  const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
  const kid = p && p.firstElementChild;
  const cs = getComputedStyle(p, '::first-letter');
  return {
    para: (p.textContent || '').slice(0, 30),
    marked: kid ? !!kid.dataset.folioPubDropcap : false,
    kidFloat: kid ? getComputedStyle(kid).cssFloat : null,
    il: cs.initialLetter, fs: cs.fontSize, float: cs.cssFloat,
  };
});
console.log('CH1:', JSON.stringify(geo));
const box = await page.evaluate(() => {
  const frs = [...document.querySelectorAll('#viewer iframe')]
    .map(f => ({ f, r: f.getBoundingClientRect() }))
    .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
  return frs[0].r.toJSON();
});
await page.screenshot({ path: OUT + '/dropcap-final-ch1.png', clip: { x: box.x, y: Math.max(0, box.y), width: Math.min(box.width, 700), height: 380 } });
await browser.close(); srv.kill();
console.log('done');
