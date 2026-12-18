// Render a contact sheet of web/assets/cc0 with tools/assetview (three.js, sun + room env, ACES, sRGB).
// Usage: node tools/cc0_contact.mjs <out.png> [query]   e.g. query 'cat=rock,cliff&cols=6&cell=300'
// Builds the viewer into $SCRATCH/assetview (default /tmp/cc0_assetview), serves it on port 8083, screenshots with Playwright.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { createReadStream, statSync, mkdirSync, copyFileSync, symlinkSync, existsSync, rmSync } from 'node:fs';
import { join, extname, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || 'contact.png');
const query = process.argv[3] || '';
const dir = process.env.ASSETVIEW_DIR || '/tmp/cc0_assetview';
const port = +(process.env.ASSETVIEW_PORT || 8083);
mkdirSync(dir, { recursive: true });
await build({ entryPoints: [join(root, 'tools/assetview/main.js')], bundle: true, format: 'esm', outfile: join(dir, 'main.bundle.js'),
  nodePaths: [join(root, 'node_modules')], logLevel: 'warning' });
copyFileSync(join(root, 'tools/assetview/index.html'), join(dir, 'index.html'));
const link = join(dir, 'assets');
if (existsSync(link)) rmSync(link, { recursive: true, force: true });
symlinkSync(join(root, 'web/assets'), link);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(dir, p));
  let st; try { st = statSync(f); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream', 'Content-Length': st.size });
  createReadStream(f).pipe(res);
}).listen(port);

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node-tools/node_modules/playwright'); }
const browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
  await page.goto(`http://localhost:${port}/?${query}`);
  await page.waitForFunction(() => document.title === 'done' || document.title === 'error', null, { timeout: 900000 });
  const canvas = await page.$('canvas');
  await canvas.screenshot({ path: out });
  console.log('wrote', out, await page.title());
} finally {
  await browser.close();
  server.close();
}
