import { DataTexture, LinearFilter, Vector3 } from "three";

// Screen-independent irradiance on a 20 x 20 patch. Each ray tests the posed
// limbs as capsules. Use the result for bounce and occlusion of sky light.
// The key light still has exact triangle shadows from the directional pass.
const kernel = /* wgsl */ `
struct Capsule { a: vec4f, b: vec4f };
struct Scene { bones: array<Capsule,24>, rays: array<vec4f,16> };
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read_write> result: array<u32>;

fn obstruct(origin:vec3f, ray:vec3f, body:Capsule) -> f32 {
  let axis=body.b.xyz-body.a.xyz;
  let v=origin-body.a.xyz;
  let along=dot(axis,ray);
  let vv=dot(v,ray);
  let aa=dot(axis,axis);
  let av=dot(axis,v);
  let s=clamp((av-vv*along)/max(.000001,aa-along*along),0.,1.);
  let t=max(0.,along*s-vv);
  let delta=v+ray*t-axis*s;
  let edge=dot(delta,delta)/(body.a.w*body.a.w);
  return (1.-smoothstep(.62,1.38,edge))/(1.+.28*t*t);
}

@compute @workgroup_size(8,8)
fn traceRays(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) groups:vec3u) {
  let size=groups.xy*8u;
  let uv=(vec2f(id.xy)+.5)/vec2f(size);
  let p=vec3f((uv.x-.5)*20.,.088,(uv.y-.5)*20.);
  let playerA=distance(p.xz,scene.bones[0].a.xz)<5.;
  let playerB=distance(p.xz,scene.bones[12].a.xz)<5.;
  var shadow=vec2f(0.);
  if(playerA || playerB){
    for(var j=0u;j<16u;j++){
      let dir=scene.rays[j].xyz;
      var a=0.;
      var b=0.;
      for(var i=0u;i<12u;i++){
        if(playerA){a=max(a,obstruct(p,dir,scene.bones[i]));}
        if(playerB){b=max(b,obstruct(p,dir,scene.bones[i+12u]));}
      }
      shadow+=vec2f(a,b)/16.;
    }
  }
  result[id.x+id.y*size.x]=pack4x8unorm(vec4f(shadow,0.,1.));
}`;

// Only one asynchronous readback may be in flight. The main loop never waits
// for the compute adapter. Retain the baked image and contact shadows on loss.
export function groundRays(compact) {
  const width = compact ? 88 : 168,
    height = width;
  const bytes = new Uint8Array(width * height * 4);
  const texture = new DataTexture(bytes, width, height);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  const info = { backend: "baked", frames: 0 };
  let compute = null,
    busy = false,
    last = -1;
  const constants = new Float32Array(24 * 8 + 16 * 4);
  for (let i = 0; i < 16; i++) {
    const t = i * 2.399963,
      r = Math.sqrt((i + 0.5) / 16);
    constants.set([r * Math.cos(t), Math.sqrt(1 - r * r), r * Math.sin(t), 0], 24 * 8 + i * 4);
  }
  function fallback(err) {
    info.reason = err?.error?.message || err?.message || "device lost";
    compute = null;
    info.backend = "baked";
    bytes.fill(0);
    texture.needsUpdate = true;
  }
  async function init() {
    if (!navigator.gpu) return;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter || adapter.info?.isFallbackAdapter) return;
    const device = await adapter.requestDevice({ label: "Maximus indirect lighting" });
    device.lost.then(fallback);
    device.addEventListener("uncapturederror", fallback);
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module: device.createShaderModule({ code: kernel }), entryPoint: "traceRays" },
    });
    const buffer = (size, usage) => device.createBuffer({ size, usage });
    const inputs = buffer(constants.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const result = buffer(bytes.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const read = buffer(bytes.byteLength, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: inputs } },
        { binding: 1, resource: { buffer: result } },
      ],
    });
    compute = async () => {
      device.queue.writeBuffer(inputs, 0, constants);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(width / 8, height / 8);
      pass.end();
      encoder.copyBufferToBuffer(result, 0, read, 0, bytes.byteLength);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      bytes.set(new Uint8Array(read.getMappedRange()));
      read.unmap();
      texture.needsUpdate = true;
      info.backend = "webgpu";
      info.frames++;
    };
  }
  init().catch(fallback);
  const a = new Vector3(),
    b = new Vector3();
  let cursor = 0;
  function bone(start, end, r) {
    a.setFromMatrixPosition(start.matrixWorld);
    b.setFromMatrixPosition(end.matrixWorld);
    a.toArray(constants, cursor);
    constants[cursor + 3] = r;
    b.toArray(constants, cursor + 4);
    cursor += 8;
  }
  function update(players, t) {
    if (!compute || busy || t - last < (compact ? 0.044 : 0.024)) return;
    last = t;
    cursor = 0;
    for (const { fighter: f } of players) {
      bone(f.pelvisRig, f.neckRig, 0.72);
      bone(f.neckRig, f.neckRig, 0.49);
      bone(f.swordArm, f.swordElbow, 0.26);
      bone(f.swordElbow, f.hand, 0.2);
      bone(f.shieldArm, f.shieldElbow, 0.26);
      bone(f.shieldElbow, f.shield, 0.35);
      bone(f.leftLeg, f.leftKnee, 0.36);
      bone(f.leftKnee, f.leftFoot, 0.245);
      bone(f.rightLeg, f.rightKnee, 0.36);
      bone(f.rightKnee, f.rightFoot, 0.245);
      bone(f.leftFoot, f.soles[0], 0.215);
      bone(f.rightFoot, f.soles[1], 0.215);
    }
    busy = true;
    compute()
      .catch(fallback)
      .finally(() => {
        busy = false;
      });
  }
  return { texture, update, info };
}
