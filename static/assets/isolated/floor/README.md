Single-plane sand-look debug floor.

This pass intentionally has no floor GLTF, decals, puffs, footprint meshes, or
shadow overlays. The only active floor is the runtime
`singlePlaneSandLookFloor` mesh in `static/app.js`: one flat plane using the
procedural arena sand material with `depthWrite` disabled.
