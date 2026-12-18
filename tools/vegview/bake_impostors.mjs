// Drive impostor.html headless and save raw atlases (called by blender/veg_impostors.py).
// usage: node tools/vegview/bake_impostors.mjs <outdir> <name> <item,item,...> [frame=256] [views=8] [port=8082]
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const [outdir, name, items, frame = '256', views = '8', port = '8082'] = process.argv.slice(2);
mkdirSync(outdir, { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:${port}/impostor.html?items=${items}&frame=${frame}&views=${views}`);
await page.waitForFunction('window.__ready === true', null, { timeout: 600000 });
const err = await page.evaluate('window.__error || null');
if (err) { console.log(err); await browser.close(); process.exit(1); }
const res = await page.evaluate('window.__result');
await browser.close();
const dec = (u) => Buffer.from(u.split(',')[1], 'base64');
writeFileSync(`${outdir}/${name}_albedo_raw.png`, dec(res.albedo));
writeFileSync(`${outdir}/${name}_normal_raw.png`, dec(res.normal));
writeFileSync(`${outdir}/${name}_raw.json`, JSON.stringify(res.meta, null, 1));
console.log('baked', name, JSON.stringify(res.meta.atlas));
