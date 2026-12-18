const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// The CI runner provides one filename prefix per invocation. Normal local runs
// and the real backend acceptance entry point do not collect any images.
const prefix = process.env.PLANNER_CI_SCREENSHOT;
const browsers = new Set();
const captured = new Set();
let serial = 0;

async function launch(options) {
  const browser = await chromium.launch(options);
  browsers.add(browser);
  browser.once('disconnected', () => browsers.delete(browser));
  return browser;
}

async function captureFailure(error) {
  if (!prefix || captured.has(error)) return;
  captured.add(error);
  const pages = [...browsers].flatMap((browser) => browser.contexts().flatMap((context) => context.pages()));
  if (pages.length === 0) console.error('No open browser page available for a screenshot.');
  await Promise.allSettled(
    pages.map(async (page) => {
      try {
        const file = prefix + '-' + String(++serial).padStart(2, '0') + '.png';
        const image = await page.screenshot({
          timeout: 3500,
          mask: [
            page.locator(
              'input[type=password],input[name=key],input[name=userId],input[autocomplete=username]',
            ),
          ],
        });
        fs.writeFileSync(file, image);
      } catch (cause) {
        console.error('Screenshot unavailable:', cause.message);
      }
    }),
  );
}

if (prefix && process.channel) {
  process.on('message', async (message) => {
    if (message === 'timeout') {
      await captureFailure(new Error('timeout'));
      await Promise.allSettled([...browsers].map((browser) => browser.close()));
      if (process.connected) process.send('captured');
    }
  });
  process.channel.unref();
}

module.exports = { chromium: prefix ? { launch } : chromium, captureFailure };
