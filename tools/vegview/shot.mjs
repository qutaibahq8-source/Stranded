// Screenshot the veg viewer with Playwright (software GL).
// usage: node tools/vegview/shot.mjs out.png "query=string" [width] [height] [port]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const [out, query = '', w = '1280', h = '720', port = '8082'] = process.argv.slice(2);
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
await page.goto(`http://localhost:${port}/index.html?${query}`);
await page.waitForFunction('window.__ready === true', null, { timeout: 600000 });
await page.waitForTimeout(500);
const err = await page.evaluate('window.__error || null');
await page.screenshot({ path: out });
await browser.close();
const bad = logs.filter((l) => /error|warn/i.test(l));
if (bad.length || err) console.log(err || '', bad.slice(0, 10).join('\n'));
console.log('saved', out);
