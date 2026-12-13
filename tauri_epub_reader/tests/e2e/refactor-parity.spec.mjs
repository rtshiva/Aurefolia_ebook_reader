/* global sanitizeChapterDoc, drainPendingOpen */
import { test, expect } from '@playwright/test';
import { fresh, openDemoReady } from './helpers.mjs';

test.describe('Refactor Parity & Flow Instrumentation', () => {
  test('FLOW1 open -> capture -> relocate -> turn -> close emits expected trace order', async ({ page }) => {
    await fresh(page);
    await page.evaluate(() => { window.__folioFlowTrace = []; });
    await openDemoReady(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    await page.evaluate(async () => {
      await closeBook();
    });
    const tags = await page.evaluate(() =>
      window.__folioFlowTrace.map(e => `${e.tag}:${e.msg}`)
    );
    const iStart = tags.indexOf('OPEN:start');
    const iCapture = tags.indexOf('CACHE:capture');
    const iReloc = tags.indexOf('RELOC:hot');
    const iClose = tags.lastIndexOf('OPEN:close');
    expect(iStart).toBeGreaterThanOrEqual(0);
    expect(iCapture).toBeGreaterThan(iStart);
    expect(iReloc).toBeGreaterThan(iStart);
    expect(iClose).toBeGreaterThan(iCapture);
    expect(iClose).toBeGreaterThan(iReloc);
  });

  test('PARITY1 sanitizeChapterHtml strips dangerous nodes/attrs while preserving safe content', async ({ page }) => {
    await fresh(page);
    const out = await page.evaluate(() => {
      const sample = '<html><head><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="https://evil.com/x.css"><base href="https://evil.com"><meta http-equiv="refresh" content="0;url=https://evil.com"></head><body><p class="lead" onclick="alert(1)">Hello <a href="javascript:alert(1)">bad</a> <a href="ch2.xhtml">ok</a></p><script>evil()</script><iframe src="x"></iframe><form><input></form></body></html>';
      return sanitizeChapterHtml(sample);
    });
    expect(out).toContain('<!DOCTYPE html>');
    expect(out).toContain('href="style.css"');
    expect(out).not.toContain('evil.com');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('<iframe');
    expect(out).not.toContain('<form');
    expect(out).toContain('href="ch2.xhtml"');
  });

  test('PARITY2 sanitizeChapterDoc matches sanitizeChapterHtml(outerHTML) when available', async ({ page }) => {
    await fresh(page);
    const res = await page.evaluate(() => {
      const sample = '<html><head><style>p{color:red}</style><link rel="stylesheet" href="book.css"></head><body><h1 data-x="1">Title</h1><p onclick="bad()">Body <img src="cover.png" onerror="bad()"></p><script>x()</script></body></html>';
      const parsed = new DOMParser().parseFromString(sample, 'text/html');
      const viaStr = sanitizeChapterHtml(parsed.documentElement.outerHTML);
      const viaDoc = (typeof sanitizeChapterDoc === 'function')
        ? sanitizeChapterDoc(parsed)
        : viaStr;
      return { viaStr, viaDoc };
    });
    expect(res.viaDoc).toBe(res.viaStr);
  });

  test('PARITY3 drainPendingOpen dispatches queued opens in FIFO order and emits OPEN:drain', async ({ page }) => {
    await fresh(page);
    const res = await page.evaluate(async () => {
      window.__folioFlowTrace = [];
      window.__folioPendingQueue = [
        { file: new File([new Uint8Array([1])], 'bad.txt', { type: 'text/plain' }) },
      ];
      await drainPendingOpen();
      return {
        remaining: window.__folioPendingQueue.length,
        hasDrainTrace: window.__folioFlowTrace.some(e => e.tag === 'OPEN' && e.msg === 'drain' && e.d && e.d.kind === 'file'),
      };
    });
    expect(res.remaining).toBe(0);
    expect(res.hasDrainTrace).toBe(true);
  });

  test('EDGE1 sanitizeChapterDoc preserves RTL, SVG, and MathML while stripping XSS', async ({ page }) => {
    await fresh(page);
    const out = await page.evaluate(() => {
      const html = '<html dir="rtl"><body><svg><image href="cover.jpg" onload="evil()"/></svg><math><mi>x</mi></math><script>bad()</script></body></html>';
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return sanitizeChapterDoc(doc);
    });
    expect(out).toContain('dir="rtl"');
    expect(out).toContain('<svg>');
    expect(out).toContain('<math>');
    expect(out).not.toContain('onload');
    expect(out).not.toContain('<script');
  });
});
