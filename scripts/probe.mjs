// The runtime and the lighting bake share the seating plan. Send only
// geometry, numeric placements, bare architecture and the bake script.
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { masonry } from "../static/cavea.js";
import { citizen } from "../static/citizen.js";
import { gallery } from "../static/seats.js";
const dir = "output/refine/light";
await mkdir(dir, { recursive: true });
const round = (_, x) => (typeof x === "number" ? +x.toFixed(6) : x);
const actors = Array.from({ length: 6 }, (_, kind) => {
  const model = citizen(kind, 0);
  return {
    position: Array.from(model.attributes.position.array),
    index: Array.from(model.index.array),
  };
});
await writeFile(dir + "/bowl.json", JSON.stringify({ ...masonry(), actors, people: gallery() }, round));
await copyFile("static/assets/arena/flavian-empty.webp", dir + "/flavian-empty.webp");
await copyFile("scripts/probe.py", dir + "/probe.py");
