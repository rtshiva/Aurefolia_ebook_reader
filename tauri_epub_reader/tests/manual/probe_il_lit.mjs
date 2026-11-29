// Lab with the app's EXACT Literata stack (@font-face from src/vendor/fonts)
// + the app's font-size/line-height: float recipe vs initial-letter variants.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const woff = (f) => readFileSync(path.join(ROOT, 'src', 'vendor', 'fonts', f)).toString('base64');
const literata = woff('literata-400-normal.woff2');
const literata700 = woff('literata-700-normal.woff2');
const variants = {
  float:  `font-size:3.1em;float:left;line-height:0.82;margin:0.08em 0.12em 0 0;`,
  il2:    `initial-letter:2;margin:0;`,
  il2fs:  `initial-letter:2;font-size:3.1em;margin:0;`,
};
const html = `<!DOCTYPE html><html><head><style>
@font-face{font-family:'Literata';src:url(data:font/woff2;base64,${literata}) format('woff2');font-weight:400}
@font-face{font-family:'Literata';src:url(data:font/woff2;base64,${literata700}) format('woff2');font-weight:700}
body{margin:40px;background:#f6efe0}
p{font-family:'Literata',Georgia,serif;font-size:18px;line-height:29.52px;margin:0 0 24px;text-indent:0;max-width:640px;color:#1a1712}
p.v-float::first-letter{${variants.float}color:#b0442c}
p.v-il2::first-letter{${variants.il2}color:#b0442c}
p.v-il2fs::first-letter{${variants.il2fs}color:#b0442c;font-weight:700}
</style></head><body>
<p class="v-float">If you agree that a better formula exists, write it down and tell me why it works.</p>
<p class="v-il2">If you agree that a better formula exists, write it down and tell me why it works.</p>
<p class="v-il2fs">If you agree that a better formula exists, write it down and tell me why it works.</p>
</body></html>`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(400);
await page.screenshot({ path: 'tests/manual/seuss-probe/dropcap-lab-lit.png', fullPage: true });
await browser.close();
console.log('done');
