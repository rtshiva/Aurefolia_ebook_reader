// Chapter-2 drop cap probe (the "If you agree" paragraph): neutralization
// state + ink geometry of the letter vs the first two line boxes.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'G:/books/Overwhelmed - Claudia Hammond.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8137', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
await page.goto('http://127.0.0.1:8137/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; settings.dropCaps = true; settings.pageOrnaments = false; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'overwhelmed.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(1000);
const toc = await page.evaluate(() => tocItems.map((t, i) => i + ':' + (t.label || '')).slice(0, 14));
console.log('TOC:', JSON.stringify(toc));
// find the chapter whose first p starts with the dropcap span
const idx = 8; {
  await page.evaluate((i) => { try { jumpToTocIndex(i); } catch(e){} }, idx);
  await page.waitForTimeout(2200);
  await page.evaluate(() => { try { document.fonts.ready.then(() => refreshCSS()); } catch(e){} });
  await page.waitForTimeout(1200);
  const g = await page.evaluate(() => {
    const frs = [...document.querySelectorAll('#viewer iframe')]
      .map(f => ({ f, r: f.getBoundingClientRect() }))
      .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
    const d = frs[0] && frs[0].f.contentDocument;
    if (!d) return { para: null };
    const p = d.querySelector('body > p:first-of-type, section > p:first-of-type, article > p:first-of-type, div > p:first-of-type');
    if (!p) return { para: null };
    const kid = p.firstElementChild;
    const cs = getComputedStyle(p, '::first-letter');
    return {
      para: (p.textContent || '').slice(0, 24),
      marked: kid ? !!kid.dataset.folioPubDropcap : false,
      kidFloat: kid ? getComputedStyle(kid).cssFloat : null,
      kidFs: kid ? getComputedStyle(kid).fontSize : null,
      letterColor: cs.color, il: cs.initialLetter, fs: cs.fontSize,
    };
  });
  console.log('TOC' + idx + ':', JSON.stringify(g));
  if (g.para && g.para.startsWith('If you agree')) {
    const box = await page.evaluate(() => {
      const frs = [...document.querySelectorAll('#viewer iframe')]
        .map(f => f.getBoundingClientRect());
      const fr = frs.sort((a, b) => (b.width * b.height) - (a.width * a.height))[0];
      return { x: fr.x, y: fr.y };
    });
    for (let i = 0; i < 3; i++) {
      await page.screenshot({ path: 'tests/manual/seuss-probe/dcap2-s' + i + '.png' });
      await page.evaluate(() => turn(1));
      await page.waitForTimeout(1400);
    }
    console.log('seq done');

  }
}
await browser.close(); srv.kill();
console.log('done');
