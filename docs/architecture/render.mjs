/** Makes both pictures of architecture.html, and reports boxes whose words do not fit. */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const scale = Number(process.argv[2] ?? 1);
const pictures = { '#diagram': 'architecture.png', '#lists': 'what-leaves-your-computer.png' };

const { chromium } = createRequire(new URL('../../plugin/package.json', import.meta.url))('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 4450, height: 3480 }, deviceScaleFactor: scale });
page.on('pageerror', (error) => console.error(error.message));
await page.goto(new URL('architecture.html', import.meta.url).href);
await page.evaluate(() => document.fonts.ready);

const tooFull = await page.$$eval('section, article, .band', (boxes) =>
  boxes
    .map((box) => ({
      box: box.id || box.textContent.trim().slice(0, 40),
      high: box.scrollHeight - box.clientHeight,
      wide: box.scrollWidth - box.clientWidth,
    }))
    .filter(({ high, wide }) => high > 1 || wide > 1),
);
if (tooFull.length > 0) console.table(tooFull);

for (const [part, file] of Object.entries(pictures))
  await page.locator(part).screenshot({ path: fileURLToPath(new URL(file, import.meta.url)) });
await browser.close();
