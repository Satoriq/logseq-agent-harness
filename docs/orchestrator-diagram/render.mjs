/** Makes orchestrator.png from orchestrator.html, and reports boxes whose words do not fit. */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const output = process.argv[2] ?? fileURLToPath(new URL('orchestrator.png', import.meta.url));
const plugin = process.env.PLAYWRIGHT_FROM ?? fileURLToPath(new URL('../../plugin/package.json', import.meta.url));

const { chromium } = createRequire(plugin)('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2400, height: 1700 }, deviceScaleFactor: 1.5 });
page.on('pageerror', (error) => console.error(error.message));
await page.goto(new URL('orchestrator.html', import.meta.url).href);
await page.evaluate(() => document.fonts.ready);

const tooFull = await page.$$eval('section, article:not(.ways article, .story .next)', (boxes) =>
  boxes
    .map((box) => ({
      box: box.id || box.textContent.trim().slice(0, 40),
      high: box.scrollHeight - box.clientHeight,
      wide: box.scrollWidth - box.clientWidth,
    }))
    .filter(({ high, wide }) => high > 1 || wide > 1),
);
if (tooFull.length > 0) console.table(tooFull);

await page.screenshot({ path: output, fullPage: true });
await browser.close();
