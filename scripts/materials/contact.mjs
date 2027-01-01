// Export each surface once, with the exact topology seen by the game.
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { dressGladiator } from "../../static/fighter-art.js";
import { createHash } from "node:crypto";

globalThis.ProgressEvent ??= class {};
const source = await readFile("static/assets/fighters/gladiator_base.gltf", "utf8");
const { scene } = await new GLTFLoader().parseAsync(source, "");
const out = "output/refine/contact";
await mkdir(out, { recursive: true });
const assets = new Map();
const models = {};
for (const size of ["full", "compact"]) {
  for (const side of [1, -1]) {
    const root = scene.clone();
    dressGladiator(root, { side, shieldType: side === 1 ? "round" : "rect", detailed: size === "full" });
    const set = (models[size + side] = {});
    root.traverse((mesh) => {
      if (!mesh.geometry?.attributes.threadUV) return;
      const { position } = mesh.geometry.attributes;
      const v = position.array;
      const f = new Uint32Array(mesh.geometry.index.array);
      const hash = createHash("sha256").update(v).update(f).digest("hex").slice(0, 16);
      if (!assets.has(hash)) {
        assets.set(hash, {
          vertices: position.count,
          indices: f.length,
          bytes: Buffer.concat([Buffer.from(v.buffer), Buffer.from(f.buffer)]),
        });
      }
      set[mesh.name] = hash;
    });
  }
}
const shapes = [...assets].map(([id, { vertices, indices }]) => ({ id, vertices, indices }));
const raw = Buffer.concat([...assets.values()].map(({ bytes }) => bytes));
await writeFile(out + "/mesh.gz", gzipSync(raw));
await writeFile(out + "/index.json", JSON.stringify({ models, shapes }));
for (const file of ["contact.py", "contact.cu"]) await copyFile("scripts/materials/" + file, out + "/" + file);
await copyFile("scripts/sand/bake.py", out + "/bake.py");
console.log(shapes.length, "unique parts /", raw.length, "bytes");
if (process.argv.includes("--pack")) {
  const baked = JSON.parse(await readFile(out + "/baked/shapes.json", "utf8"));
  if (JSON.stringify(baked) !== JSON.stringify(shapes)) throw Error("Rebake for the current geometry");
  const ao = await readFile(out + "/baked/visibility.bin");
  let start = 0;
  const values = new Map();
  for (const { id, vertices } of shapes) {
    values.set(id, ao.subarray(start, start + vertices));
    start += vertices;
  }
  if (start !== ao.length) throw Error("Rebake for the current geometry");
  for (const size of ["full", "compact"]) {
    const coords = {},
      pages = [],
      offsets = new Map();
    let count = 0;
    for (const side of [1, -1]) {
      for (const [name, id] of Object.entries(models[size + side])) {
        const bytes = values.get(id);
        if (!offsets.has(id)) {
          offsets.set(id, count);
          pages.push(bytes);
          count += bytes.length;
        }
        coords[side + name] = [offsets.get(id), bytes.length];
      }
    }
    const header = Buffer.from(JSON.stringify(coords) + "\n");
    await writeFile("static/assets/fighters/contact-" + size + ".bin", Buffer.concat([header, ...pages]));
    console.log(size, count, "unique vertices");
  }
}
