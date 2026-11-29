import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'G:/books/Overwhelmed - Claudia Hammond.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8139', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
await page.goto('http://127.0.0.1:8139/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; settings.dropCaps = true; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'overwhelmed.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(2500);
const g = await page.evaluate(async () => {
  const out = {};
  out.ink100_now = _dcInk100;
  out.inkFont_now = _dcInkFont;
  // what does the shell canvas measure RIGHT NOW (fonts loaded state)?
  const stack = (FONTS[settings.font] || FONTS.literata).stack;
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  x.font = '700 100px ' + stack;
  const m = x.measureText('I');
  out.shellMeasure_now = +(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent).toFixed(1);
  out.fontStatus = document.fonts.check('700 100px "Literata"');
  // the baked dropcap rule in the live doc
  const d = [...document.querySelectorAll('#viewer iframe')].map(f => f.contentDocument).find(Boolean);
  const dyn = d.getElementById('folio-dyn').textContent;
  const mm = /first-letter\s*\{[^}]*font-size:([^;]+);\s*line-height:([^;]+);/.exec(dyn.replace(/\n/g, ' '));
  out.baked = mm ? { fs: mm[1].trim(), lh: mm[2].trim() } : null;
  // wait for fonts.ready then re-measure
  await document.fonts.ready;
  x.font = '700 100px ' + stack;
  const m2 = x.measureText('I');
  out.shellMeasure_afterReady = +(m2.actualBoundingBoxAscent + m2.actualBoundingBoxDescent).toFixed(1);
  // force the memo reset + rebuild and see what lands
  _dcInk100 = 0; _dcInkFont = '';
  const css = buildCSS();
  const mm2 = /first-letter\s*\{[^}]*font-size:([^;]+);\s*line-height:([^;]+);/.exec(css.replace(/\n/g, ' '));
  out.baked_afterRebuild = mm2 ? { fs: mm2[1].trim(), lh: mm2[2].trim() } : null;
  out.ink100_after = _dcInk100;
  return out;
});
console.log(JSON.stringify(g, null, 1));
await browser.close(); srv.kill();
