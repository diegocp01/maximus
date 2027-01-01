// Optional authoring dependency, installed outside of the game.
// Run from the project root after the CUDA bake.
import sharp from "sharp";
const source = process.argv[2] ?? "scripts/sand/baked/quartz.webp";
await sharp(source)
  .resize(2048, 2048, { kernel: "linear" })
  .webp({ quality: 80, effort: 6 })
  .toFile("static/assets/arena/quartz.webp");
