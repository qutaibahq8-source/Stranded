// Adds lighter versions of every animal to its own file: <name>_lod1 and <name>_lod2 are extra meshes that reuse the
// vertices, skin and textures of the full one and only bring a shorter list of triangles, so they cost almost no memory.
//   npm i --no-save meshoptimizer@0.22.0 && node tools/dino/lod.mjs
// Run it again after rebuilding a model; files that already have them are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const from = process.env.MESHOPT || path.resolve('node_modules/meshoptimizer');
const { MeshoptSimplifier: M } = await import(pathToFileURL(path.join(from, 'meshopt_simplifier.module.js')).href); void createRequire;
await M.ready; M.useExperimentalFeatures = true;
const DIR = 'web/assets/dino', KEEP = [[.36, .30, .25], [.12, .10, 0]], ERR = [.006, .025];   // share of the triangles of skin, claws and teeth, eyes; allowed error

for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.glb'))) {
  const buf = fs.readFileSync(path.join(DIR, f)), jl = buf.readUInt32LE(12), j = JSON.parse(buf.subarray(20, 20 + jl)), bin = buf.subarray(28 + jl, 28 + jl + buf.readUInt32LE(20 + jl)), name = f.slice(0, -4);
  if (j.meshes.some((m) => /_lod1$/.test(m.name))) { console.log(name, 'has them'); continue; }
  const raw = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType], size = T.BYTES_PER_ELEMENT, stride = v.byteStride || n * size, off = (v.byteOffset || 0) + (a.byteOffset || 0), out = new Float32Array(a.count * n), d = new DataView(bin.buffer, bin.byteOffset), rd = { 5120: 'getInt8', 5121: 'getUint8', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType], max = a.normalized ? { 5120: 127, 5121: 255, 5123: 65535 }[a.componentType] : 1; for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = d[rd](off + k * stride + c * size, true) / max; return { a: out, n, count: a.count }; };
  const add = []; let end = bin.length; const nodeI = j.nodes.findIndex((n) => n.mesh === 0), base = j.nodes[nodeI], parent = j.nodes.find((n) => n.children?.includes(nodeI)), log = [];
  KEEP.forEach((keep, lod) => {
    const prims = [];
    j.meshes[0].primitives.forEach((p, k) => {
      if (!keep[k]) return; const pos = raw(p.attributes.POSITION), nor = raw(p.attributes.NORMAL), uv = p.attributes.TEXCOORD_0 != null ? raw(p.attributes.TEXCOORD_0) : null, ix = Uint32Array.from(raw(p.indices).a), A = new Float32Array(pos.count * 5);
      for (let i = 0; i < pos.count; i++) { A[i * 5] = nor.a[i * 3]; A[i * 5 + 1] = nor.a[i * 3 + 1]; A[i * 5 + 2] = nor.a[i * 3 + 2]; if (uv) { A[i * 5 + 3] = uv.a[i * 2]; A[i * 5 + 4] = uv.a[i * 2 + 1]; } }
      const want = Math.floor(ix.length * keep[k] / 3) * 3, [out, e] = M.simplifyWithAttributes(ix, pos.a, 3, A, 5, [.25, .25, .25, .5, .5], null, want, ERR[lod] * (k ? 3 : 1)); let list = out; if (out.length > want * 1.3) { const [o2] = M.simplifySloppy ? M.simplify(ix, pos.a, 3, want, ERR[lod] * 4) : [out]; if (o2.length < out.length) list = o2; }
      const b = Buffer.from(new Uint16Array(list).buffer), pad = (4 - (end % 4)) % 4; add.push(Buffer.alloc(pad), b); end += pad; j.bufferViews.push({ buffer: 0, byteOffset: end, byteLength: b.length, target: 34963 }); end += b.length;
      j.accessors.push({ bufferView: j.bufferViews.length - 1, componentType: 5123, type: 'SCALAR', count: list.length }); prims.push({ ...p, indices: j.accessors.length - 1 }); log.push(`lod${lod + 1}.${k} ${ix.length / 3}→${list.length / 3} (${e.toFixed(4)})`);
    });
    j.meshes.push({ name: `${name}_lod${lod + 1}`, primitives: prims }); j.nodes.push({ ...base, name: `${name}_lod${lod + 1}`, mesh: j.meshes.length - 1 }); const ni = j.nodes.length - 1; if (parent) parent.children.push(ni); else j.scenes[0].nodes.push(ni);
  });
  const B = Buffer.concat([bin, ...add]), tail = Buffer.alloc((4 - (B.length % 4)) % 4); j.buffers[0].byteLength = B.length + tail.length; let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4, 32)]);
  const h = Buffer.alloc(12), c1 = Buffer.alloc(8), c2 = Buffer.alloc(8); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + B.length + tail.length, 8); c1.writeUInt32LE(t.length, 0); c1.write('JSON', 4); c2.writeUInt32LE(B.length + tail.length, 0); c2.write('BIN\0', 4);
  fs.writeFileSync(path.join(DIR, f), Buffer.concat([h, c1, t, c2, B, tail])); console.log(name, log.join('  '), `+${((end - bin.length) / 1024) | 0} KB`);
}
