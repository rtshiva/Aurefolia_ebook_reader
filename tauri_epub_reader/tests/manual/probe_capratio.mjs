import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'http-server', 'bin', 'http-server'), path.join(ROOT, 'src'), '-p', '8142', '--silent'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto('http://127.0.0.1:8142/');
await page.waitForTimeout(1200);
const out = await page.evaluate(async () => {
  const res = {};
  for (const [key, fam] of [['literata','Literata'], ['atkinson','Atkinson Hyperlegible'], ['lexend','Lexend'], ['opendyslexic','OpenDyslexic']]) {
    try{
      await document.fonts.load('700 100px "' + fam + '"');
      const c = document.createElement('canvas');
      const x = c.getContext('2d');
      x.font = '700 100px "' + fam + '"';
      const m = x.measureText('I');
      const ink = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      const fb = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      res[key] = { ink, cap: +(ink / 100).toFixed(3), fontBox: +fb.toFixed(1), loaded: document.fonts.check('700 100px "' + fam + '"') };
    }catch(e){ res[key] = String(e).slice(0, 80); }
  }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close(); srv.kill();
