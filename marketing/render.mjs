// Exports every card in posts/posts.html to images/<id>.png at its exact size.
// Run: node marketing/render.mjs [id ...]   (uses Playwright from tools/ui-tests; no server needed)
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../tools/ui-tests/package.json'));
const { webkit } = require('playwright');

const out = path.join(here, 'images');
fs.mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 2000 } });
await page.goto(pathToFileURL(path.join(here, 'posts/posts.html')).href);
await page.waitForLoadState('load');
const only = process.argv.slice(2);
for (const id of await page.$$eval('.card', els => els.map(e => e.id))) {
  if (only.length && !only.includes(id)) continue;
  await page.locator('#' + id).screenshot({ path: path.join(out, id + '.png') });
  console.log('images/' + id + '.png');
}
await browser.close();
