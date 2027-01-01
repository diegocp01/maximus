// World placement and wardrobe shared by the live figures and the Cycles
// reflection capture. Angle zero is directly behind the north gate.
import { banks, boxOpening } from "./cavea.js";

const tau = 2 * Math.PI;
const dyes = [
  0xb65537, 0x6d3632, 0xb59474, 0x929987, 0xc67637, 0x443943, 0xc2af93, 0xebe2c9, 0xa9a08d, 0x645239, 0xe1c496,
  0xc3b6a4, 0x564433, 0x8d5340, 0x5a7278, 0x936345, 0xe2d7b9,
];

export function gallery() {
  let seed = 847;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const people = [];
  function stand(a, r, y, privileged = false) {
    const height = 0.85 + rand() * 0.17;
    people.push({
      x: Math.sin(a) * r,
      y,
      z: -Math.cos(a) * r,
      yaw: -a + (rand() - 0.5) * 0.49,
      scale: height,
      width: height * (0.91 + rand() * 0.18),
      variant: Math.floor(rand() * 6),
      dye: privileged ? (rand() < 0.5 ? 0xffe9c5 : 0xa53024) : dyes[Math.floor(rand() * dyes.length)],
    });
  }
  for (const [r, y, , R, Y, , rows] of banks) {
    for (let i = 0; i < rows; i++) {
      const dr = (R - r) / rows;
      const radius = r + (i + 0.56) * dr;
      const floor = y + (i * (Y - y)) / rows;
      const count = Math.floor((tau * radius) / 0.58);
      for (let j = 0; j < count; j++) {
        const a = ((j + rand() * 0.17 + (i % 2) * 0.5) * tau) / count;
        const bay = (a * 52) / tau;
        const aisle = ((Math.abs((bay % 4) - 2.5) * tau) / 52) * radius;
        const nearDoor = floor < 7.6 || (floor > 12.4 && floor < 15);
        if (aisle < (nearDoor ? 1.21 : 0.62) || boxOpening(((Math.floor(bay) + 0.5) * tau) / 52, floor)) continue;
        stand(a, radius + (rand() - 0.5) * 0.11, floor + 0.006);
      }
    }
  }
  for (const gate of [0, Math.PI]) {
    for (let j = -5; j <= 5; j++) stand(gate + j * 0.029, 23.22, 6.57, true);
  }
  return people;
}
