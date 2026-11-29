// Visual probe: the recents-shelf ✕ affordance on the user's desk theme (velvet).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = 'tests/manual/seuss-probe';
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8132', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
await page.goto('http://127.0.0.1:8132/');
await page.evaluate(() => { localStorage.clear(); try { indexedDB.deleteDatabase('folio-kv-db'); } catch(e){} });
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.evaluate(() => { try { settings.themeAuto = false; save(); } catch(e){} });
// seed a shelf with two entries (one with a faux cover, one demo)
await page.evaluate(() => {
  localStorage.setItem('folio-recents', JSON.stringify([
    { title: 'Yertle the Turtle and Other Stories', author: 'Dr. Seuss', pct: 34, filePath: null, chLeft: 3, chNext: 'Gertrude McFuzz', timestamp: Date.now() },
    { title: 'The Time Machine', author: 'H. G. Wells', pct: 12, filePath: null, chLeft: null, chNext: null, timestamp: Date.now() - 8e6 },
  ]));
});
await page.reload();
await page.locator('#btnDemo').waitFor({ timeout: 9000 });
await page.screenshot({ path: OUT + '/shelf-idle.png' });
const card = page.locator('.recent-card').first();
await card.hover();
await page.waitForTimeout(350);
await page.screenshot({ path: OUT + '/shelf-hover.png' });
// remove the first entry via the affordance
await card.locator('.recent-remove').click();
await page.waitForTimeout(500);
await page.screenshot({ path: OUT + '/shelf-after-remove.png' });
console.log('recents left:', await page.evaluate(() => localStorage.getItem('folio-recents')));
console.log('toast:', await page.evaluate(() => document.getElementById('toast').textContent));
await browser.close(); srv.kill();
