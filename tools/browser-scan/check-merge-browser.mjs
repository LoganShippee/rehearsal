import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const project = process.env.SCAN_PLAYWRIGHT_DIR ?? resolve(homedir(), 'Rehearsal/tools/ui-tests');
const { chromium, webkit } = createRequire(resolve(project, 'package.json'))('playwright');
const browser = process.env.SCAN_BROWSER === 'chrome' ?
  await chromium.launch({ channel: 'chrome' }) : await webkit.launch();

try {
  const cases = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const page = await browser.newPage();
  // Give the ES modules an origin without starting a server.
  await page.route('https://merge.test/**', async route => {
    const name = new URL(route.request().url()).pathname;
    if (name === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (['/merge.js', '/merge-lines.js'].includes(name)) {
      const body = await readFile(new URL('.' + name, import.meta.url), 'utf8');
      return route.fulfill({ contentType: 'text/javascript', body });
    }
    return route.abort();
  });
  await page.goto('https://merge.test/');
  const results = await page.evaluate(async cases => {
    const { mergePages } = await import('/merge.js');
    return cases.map(({ pages, options }) => {
      try {
        return mergePages(pages, options);
      } catch (error) {
        return { error: String(error) };
      }
    });
  }, cases);
  process.stdout.write(JSON.stringify(results));
} finally {
  await browser.close();
}
