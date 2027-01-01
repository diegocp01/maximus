// Run from the repo root with sharp installed. Keep authoring data out of static/.
import { createRequire } from "node:module";
import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
const sharp = createRequire(import.meta.url)("sharp");
const work = "output/refine/bake";
const dir = "static/assets/textures";
const width = 1024;
if (process.argv.includes("--stage")) {
  await mkdir(work, { recursive: true });
  for (const material of ["skin", "cloth", "leather", "bronze"]) {
    const map =
      material === "bronze"
        ? sharp(dir + "/fighter-surfaces.webp")
        : sharp("output/refine/sources/" + material + ".png");
    if (material === "bronze") {
      const info = await map.metadata();
      map.extract({ left: 0, top: 0, width: Math.floor(info.width / 2), height: Math.floor(info.height / 2) });
    }
    const data = await map.removeAlpha().resize(width, width, { fit: "cover" }).raw().toBuffer();
    if (data.length !== width * width * 3) throw Error(material + " needs an RGB swatch");
    await writeFile(work + "/" + material + ".rgb", data);
  }
  await copyFile("scripts/materials/forge.py", work + "/forge.py");
} else {
  for (const file of ["albedo", "detail"]) {
    const data = await readFile(work + "/baked/" + file + ".rgb");
    const raw = { width: width * 2, height: width * 2, channels: 3 };
    const out = await sharp(data, { raw })
      .webp({ quality: file === "detail" ? 93 : 89, smartSubsample: true, effort: 6 })
      .toFile(dir + "/forge-" + file + ".webp");
    const small = await sharp(data, { raw })
      .resize(width, width)
      .webp({ quality: 90, smartSubsample: true, effort: 5 })
      .toFile(dir + "/forge-" + file + "-compact.webp");
    console.log(file, out.size, small.size);
  }
}
