// Real-book verification: Taoism — the duplicate-href TOC run. Reading inside
// 04_part2_1_inaction (Part Two divider + "1. Inaction"), Next must cross
// into 05_part2_2 ("2. The Uncarved Block") instead of no-opping.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BOOK = 'D:/calibre_common_library/calibre/Holmes Welch/Taoism_ The Parting of the Way (3372)/Taoism_ The Parting of the Way - Holmes Welch.epub';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8144', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await page.goto('http://127.0.0.1:8144/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; save(); } catch(e){} });
const buf = readFileSync(BOOK);
await page.setInputFiles('#file', { name: 'taoism.epub', mimeType: 'application/epub+zip', buffer: buf });
await page.waitForFunction(() => document.body.classList.contains('state-reading'), null, { timeout: 20000 });
await page.waitForTimeout(1500);
await page.evaluate(() => jumpToTocIndex(4));   // Part Two / 1. Inaction file
await page.waitForTimeout(2500);
const snap = (label) => page.evaluate((lb) => JSON.stringify({
  label: lb,
  chNavIdx, label2: tocItems[chNavIdx] ? tocItems[chNavIdx].label : null,
  spine: state.rendition.currentLocation().start.index,
  href: state.rendition.currentLocation().start.href,
  header: document.getElementById('runHeadRight').textContent.slice(0, 40),
}), label);
console.log('AFTER-JUMP4:', await snap('jump4'));
await page.locator('#chLabelNext').click();
await page.waitForTimeout(2000);
console.log('AFTER-NEXT:', await snap('next'));
await page.locator('#chLabelNext').click();
await page.waitForTimeout(2000);
console.log('AFTER-NEXT2:', await snap('next2'));
// same-file no-fragment seek: TOC-jump back to the divider entry while inside 05
await page.evaluate(() => jumpToTocIndex(4));
await page.waitForTimeout(2200);
const b0 = await page.evaluate(() => document.getElementById('pageBadge').textContent);
await page.evaluate(() => turn(1));
await page.waitForTimeout(1200);
await page.evaluate(() => jumpToTocIndex(4));
await page.waitForTimeout(2200);
const b1 = await page.evaluate(() => document.getElementById('pageBadge').textContent);
console.log('SAME-FILE SEEK:', b0, '->page-turn->', '(page2)', '->jump(4)->', b1);
await browser.close(); srv.kill();
