import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'G:/books/Overwhelmed - Claudia Hammond.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8138', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
await page.goto('http://127.0.0.1:8138/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; settings.dropCaps = true; settings.pageOrnaments = false; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'overwhelmed.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(1000);
await page.evaluate((i) => { try { jumpToTocIndex(i); } catch(e){} }, 8);
await page.waitForTimeout(2500);
const g = await page.evaluate(() => {
  const frs = [...document.querySelectorAll('#viewer iframe')]
    .map(f => ({ f, r: f.getBoundingClientRect() }))
    .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
  const d = frs[0].f.contentDocument;
  const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
  const kid = p.firstElementChild;
  const cs = getComputedStyle(p, '::first-letter');
  const tn = [...p.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
  const rg = d.createRange();
  rg.setStart(tn, 0); rg.setEnd(tn, 1);
  const charRect = rg.getBoundingClientRect().toJSON();
  const spanRect = kid.getBoundingClientRect().toJSON();
  const spanCs = getComputedStyle(kid);
  return {
    pseudoFs: cs.fontSize, pseudoLh: cs.lineHeight, pseudoFloat: cs.cssFloat, pseudoFam: cs.fontFamily.slice(0, 30),
    charRect: [charRect.x | 0, charRect.y | 0, charRect.width | 0, charRect.height | 0],
    spanRect: [spanRect.x | 0, spanRect.y | 0, spanRect.width | 0, spanRect.height | 0],
    spanFs: spanCs.fontSize, spanFloat: spanCs.cssFloat, spanPos: spanCs.position, spanDisplay: spanCs.display,
    pFs: getComputedStyle(p).fontSize, pLh: getComputedStyle(p).lineHeight,
    ink100: typeof _dcInk100 !== 'undefined' ? _dcInk100 : 'undef',
    inkFont: typeof _dcInkFont !== 'undefined' ? _dcInkFont : 'undef',
  };
});
console.log(JSON.stringify(g, null, 1));
await browser.close(); srv.kill();
