// Reproduce the in-buildCSS measurement failure with full instrumentation.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'G:/books/Overwhelmed - Claudia Hammond.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8141', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('console', m => { const t = m.text(); if (t.includes('[dcap]') || m.type() === 'error') console.log('[c]', t.slice(0, 220)); });
await page.goto('http://127.0.0.1:8141/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; settings.dropCaps = true; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'overwhelmed.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(2500);
const g = await page.evaluate(() => {
  // instrument dcInkMeasure in place: wrap the original
  const orig = dcInkMeasure;
  const calls = [];
  window.__dcLog = calls;
  dcInkMeasure = function(){
    const r = orig.apply(this, arguments);
    calls.push({ r, font: settings.font, ink: _dcInk100 });
    return r;
  };
  _dcInk100 = 0; _dcInkFont = '';
  const css = buildCSS();
  return { calls, ink100: _dcInk100, hasMeasuredRule: css.includes('float:left !important;'), cssSnippet: (css.match(/first-letter\{[^}]{0,120}/) || [''])[0] };
});
console.log(JSON.stringify(g, null, 1));
await browser.close(); srv.kill();
