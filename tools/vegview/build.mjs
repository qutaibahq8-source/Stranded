// bundle the viewer + impostor baker: node tools/vegview/build.mjs
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
for (const [src, out] of [['main.js', 'bundle.js'], ['impostor_main.js', 'impostor_bundle.js']]) {
  await build({ entryPoints: [join(here, src)], bundle: true, format: 'iife', outfile: join(here, out), logLevel: 'warning' });
  console.log('built tools/vegview/' + out);
}
