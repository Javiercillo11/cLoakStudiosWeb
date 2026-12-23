// Mide LCP, CLS y peso transferido en móvil simulado (CPU x4, red 4G lenta). node tools/vitals.mjs
import { chromium, devices } from '@playwright/test';
const url = process.env.URL ?? 'http://localhost:4330/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6e6 / 8), uploadThroughput: (0.75e6 / 8) });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
let bytes = 0; const byType = {};
cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
await page.addInitScript(() => {
  window.__v = { lcp: 0, cls: 0, lcpEl: '' };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__v.lcp = e.startTime; window.__v.lcpEl = e.element?.className || e.element?.tagName; } }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__v.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
});
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(6000);
await page.mouse.wheel(0, 2500);
await page.waitForTimeout(1500);
const v = await page.evaluate(() => window.__v);
console.log(`LCP ${Math.round(v.lcp)} ms (${v.lcpEl}) · CLS ${v.cls.toFixed(4)} · transferido ${(bytes / 1024).toFixed(0)} KB`);
await browser.close();
