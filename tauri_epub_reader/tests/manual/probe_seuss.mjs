// FXL acceptance probe: Seuss picture books — opening leaf, paired spreads,
// turns, badges, single-page mode. Usage: node tests/manual/probe_seuss.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = 'tests/manual/seuss-probe';
mkdirSync(OUT, { recursive: true });

const BOOKS = {
  yertle: 'F:/Siva_f/fix_ebooks/Yertle the Turtle and Other Stories - Dr. Seuss (Fixed).epub',
  sneetches: 'F:/Siva_f/fix_ebooks/The Sneetches and Other Stories - Dr. Seuss (Fixed).epub',
};

const srv = spawn(process.execPath, [
  path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'),
  path.join(ROOT, 'src'), '-p', '8124', '--silent',
], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));

function jval(s) { try { return JSON.parse(s); } catch (e) { return { _parse_err: String(s).slice(0, 300) }; } }

async function framesSnapshot() {
  return jval(await page.evaluate(() => {
    const mgr = state.rendition && state.rendition.manager;
    const out = {
      currentSpine: state.currentSpine,
      badge: (document.getElementById('pageBadge') || {}).textContent || '',
      posPill: (document.getElementById('posPill') || {}).textContent || '',
      pct: (document.getElementById('pct') || {}).textContent || '',
      mgrSections: mgr && mgr.views ? mgr.views.all().map(v => v.section ? v.section.index : '?') : [],
      frames: [...document.querySelectorAll('#viewer iframe')].map(f => {
        const r = f.getBoundingClientRect();
        const c = f.contentDocument;
        const img = c && c.querySelector('img');
        const g = img ? (q => [q.x | 0, q.y | 0, q.width | 0, q.height | 0])(img.getBoundingClientRect()) : null;
        return { fx: [r.x | 0, r.width | 0, r.height | 0], img: g, src: img ? (img.currentSrc || '').slice(-18) : null, natural: img ? [img.naturalWidth, img.complete] : null };
      }),
    };
    // gap between the two innermost image edges across the spread
    const imgs = out.frames.filter(f => f.img).sort((a, b) => a.img[0] - b.img[0]);
    if (imgs.length >= 2) out.midGap = imgs[1].img[0] - (imgs[0].img[0] + imgs[0].img[2]);
    return JSON.stringify(out);
  }));
}

async function probeBook(name, file) {
  console.log('\n================ ' + name + ' ================');
  await page.goto('http://127.0.0.1:8124/');
  await page.evaluate(() => {
    localStorage.clear();
    try { indexedDB.deleteDatabase('folio-kv-db'); } catch (e) {}
  });
  await page.reload();
  await page.locator('#btnDemo').waitFor({ timeout: 9000 });
  await page.evaluate(() => { try { settings.themeAuto = false; save(); } catch (e) {} });

  const buf = readFileSync(file);
  await page.setInputFiles('#file', { name: name + '.epub', mimeType: 'application/epub+zip', buffer: buf });
  await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
  await page.waitForTimeout(1800);

  console.log('OPENING:', JSON.stringify(await framesSnapshot(), null, 1));
  await page.screenshot({ path: OUT + '/' + name + '-open.png' });

  // two forward turns
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => { try { turn(1); } catch (e) {} });
    await page.waitForTimeout(1300);
    console.log('TURN+' + (i + 1) + ':', JSON.stringify(await framesSnapshot(), null, 1));
    await page.screenshot({ path: OUT + '/' + name + '-turn' + (i + 1) + '.png' });
  }

  // one back turn (should return to the previous pair, and to [desk|cover] at start)
  await page.evaluate(() => { try { turn(-1); } catch (e) {} });
  await page.waitForTimeout(1300);
  console.log('TURN-1:', JSON.stringify(await framesSnapshot(), null, 1));

  // direct jump onto a right-page section (TOC-style) — pair fix-up
  await page.evaluate(() => { try { state.rendition.display(4); } catch (e) {} });
  await page.waitForTimeout(1400);
  console.log('JUMP-to-4:', JSON.stringify(await framesSnapshot(), null, 1));

  // single-page mode
  await page.evaluate(() => { try { settings.spread = 'off'; save(); await0(); } catch (e) {} });
  await page.evaluate(() => { try { applySpread(); } catch (e) {} });
  await page.waitForTimeout(1800);
  console.log('SINGLE:', JSON.stringify(await framesSnapshot(), null, 1));
  await page.screenshot({ path: OUT + '/' + name + '-single.png' });

  // back to spread + home
  await page.evaluate(() => { try { settings.spread = 'auto'; save(); applySpread(); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { try { state.rendition.display(0); } catch (e) {} });
  await page.waitForTimeout(1400);
  await page.evaluate(() => { try { closeBook(); } catch (e) {} });
  await page.waitForTimeout(400);
}

for (const [name, file] of Object.entries(BOOKS)) {
  await probeBook(name, file);
}

await browser.close();
srv.kill();
console.log('\nprobe done →', OUT);
