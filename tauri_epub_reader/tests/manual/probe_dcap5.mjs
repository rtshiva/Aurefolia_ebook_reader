import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8140', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
page.on('console', m => console.log('[c]', m.text().slice(0, 200)));
await page.goto('http://127.0.0.1:8140/');
await page.waitForTimeout(1500);
const g = await page.evaluate(() => {
  const out = {};
  out.font = settings.font;
  out.stack = (FONTS[settings.font] || FONTS.literata).stack;
  try{ out.direct = dcInkMeasure(); }catch(e){ out.direct = 'threw: ' + e.message; }
  try{ const r = dcDropcapRule(18, 1.64, out.stack); out.ruleSnippet = r.slice(0, 220); }catch(e){ out.ruleErr = String(e).slice(0, 200); }
  return out;
});
console.log(JSON.stringify(g, null, 1));
await browser.close(); srv.kill();
