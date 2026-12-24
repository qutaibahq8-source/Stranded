// Switch the game's voices: node tools/voice/use.mjs elevenlabs|kokoro   (then npm run build)
// kokoro is Apache-2.0 and free to sell with; see web/assets/voice/CREDITS.md for what the ElevenLabs set allows.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
const sets = readdirSync(join(here, 'packs')).map((f) => f.replace('.json', ''));
const name = process.argv[2], file = join(here, 'packs', `${name}.json`);
if (!sets.includes(name) || !existsSync(file)) { console.error(`usage: node tools/voice/use.mjs ${sets.join('|')}`); process.exit(1); }
const pack = JSON.parse(readFileSync(file, 'utf8'));
const ids = JSON.parse(readFileSync(join(root, 'web/js/voice/script.json'), 'utf8')).lines.map((l) => l.id);
const missing = ids.filter((id) => !pack.lines[id] || !pack.durations[id]);
if (missing.length) { console.error(`${name} is missing: ${missing.join(', ')}`); process.exit(1); }
writeFileSync(join(root, 'web/assets/voice/lines.json'), JSON.stringify(pack.lines));
writeFileSync(join(root, 'web/js/voice/durations.json'), JSON.stringify(pack.durations) + '\n');
writeFileSync(join(root, 'web/js/voice/set.js'), `export default '${name}';\n`);
console.log(`${name}: ${ids.length} lines. Now run npm run build.`);
