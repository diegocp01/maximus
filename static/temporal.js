import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

// Eight centred subpixel samples. Keep the footprint under a pixel wide.
const offsets = [1, -3, -1, 3, 5, 1, -3, -5, -5, 5, -7, -1, 3, 7, 7, -7];

export function createTemporal(renderer, camera, source, quality) {
  // Storing eye depth in the HDR alpha channel avoids another depth buffer.
  // The low-memory tier keeps the spatial filter without either history target.
  if (quality.shadowMapSize < 2048 || source.texture.type !== THREE.HalfFloatType) return null;
  const buffer = () =>
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
  let history = buffer(),
    output = buffer();
  const uniforms = {
    current: { value: source.texture },
    depth: { value: source.depthTexture },
    previous: { value: source.texture },
    reproject: { value: new THREE.Matrix4() },
    clip: { value: new THREE.Vector2() },
    blend: { value: 0 },
    blades: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    motion: { value: new THREE.Vector2() },
    actors: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  };
  const quad = new FullScreenQuad(
    new THREE.ShaderMaterial({
      name: "Arena temporal resolve",
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
      fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D current, previous, depth;
      uniform mat4 reproject;
      uniform vec2 clip;
      uniform float blend;
      uniform vec4 actors[2], blades[2];
      uniform vec2 motion;
      float bladeMask(vec4 endpoints, float velocity, vec2 size) {
        vec2 line=(endpoints.zw-endpoints.xy)*size;
        vec2 offset=(vUv-endpoints.xy)*size;
        float t=clamp(dot(offset,line)/max(1.,dot(line,line)),0.,1.);
        return velocity*(1.-smoothstep(3.,11.,length(offset-t*line)));
      }

      float movement(vec4 actor, float z) {
        vec2 dist = vec2(abs(vUv.x-actor.x)*actor.y,abs(z-actor.z));
        return actor.w*(1.-smoothstep(1.7,3.2,max(dist.x,dist.y)));
      }

      // Separating intensity from chroma keeps highlights neutral when
      // clipping an old sample against a differently coloured edge.
      vec3 ycocg(vec3 c) {
        return vec3(dot(c, vec3(.25,.5,.25)), .5*(c.r-c.b), .5*c.g-.25*(c.r+c.b));
      }
      vec3 rgb(vec3 c) {
        return vec3(c.x+c.y-c.z, c.x+c.z, c.x-c.y-c.z);
      }
      void main() {
        float d = texture2D(depth, vUv).r;
        float z = clip.x * clip.y / (clip.y - d * (clip.y - clip.x));
        vec3 color = texture2D(current, vUv).rgb;
        vec4 p = reproject * vec4(vec3(vUv,d)*2.-1.,1.);
        vec2 uv = .5 + .5 * p.xy / max(.0001,p.w);
        if (blend <= 0. || p.w <= 0. || any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) {
          gl_FragColor = vec4(color,z);
          return;
        }
        vec4 old = texture2D(previous, uv);
        float expected = p.w * z;
        float dz = abs(old.a - expected) / (.014 + .005 * expected);
        float valid = 1. - smoothstep(.8, 2.5, dz);

        vec2 size = vec2(textureSize(current,0));
        vec2 pixel = 1. / size;
        vec3 c = ycocg(color);
        vec3 n = ycocg(texture2D(current, vUv + vec2(0.,pixel.y)).rgb);
        vec3 s = ycocg(texture2D(current, vUv - vec2(0.,pixel.y)).rgb);
        vec3 e = ycocg(texture2D(current, vUv + vec2(pixel.x,0.)).rgb);
        vec3 w = ycocg(texture2D(current, vUv - vec2(pixel.x,0.)).rgb);
        vec3 lo = min(c,min(min(n,s),min(e,w)));
        vec3 hi = max(c,max(max(n,s),max(e,w)));
        // Jitter moves the sample across subpixel silhouettes. Accept partial
        // coverage only if the old surface is still visible next door.
        if (valid < .99) {
          vec4 depths = vec4(
            texture2D(depth,vUv+vec2(pixel.x,0.)).r, texture2D(depth,vUv-vec2(pixel.x,0.)).r,
            texture2D(depth,vUv+vec2(0.,pixel.y)).r, texture2D(depth,vUv-vec2(0.,pixel.y)).r
          );
          float prior = clip.y*(1.-clip.x*p.w/max(.01,old.a))/(clip.y-clip.x);
          vec4 gap = abs(depths-prior);
          float close = min(min(gap.x,gap.y),min(gap.z,gap.w));
          valid = max(valid, .91*(1.-smoothstep(.00012,.00045,close)));
        }
        vec3 past = ycocg(old.rgb);
        // Depth reprojection accounts for camera motion. Fast moving swords
        // and sparks need an independent response to changes in radiance.
        float delta = abs(past.x-c.x) / (.12 + max(c.x,past.x));
        float reactive = smoothstep(.24,.86,delta);
        float travel = smoothstep(1.,12.,length((vUv-uv)*size));
        float action = max(movement(actors[0],z),movement(actors[1],z));
        // Small bright edges move independently of the torso. Suppress
        // history along a fast blade without softening still etched metal.
        float edge=max(bladeMask(blades[0],motion.x,size),bladeMask(blades[1],motion.y,size));
        float weight = (1.-.94*edge)*blend * valid * (1.-.46*reactive) * (1.-.48*travel) * (1.-.82*action);
        vec3 resolved = mix(c,clamp(past,lo,hi),weight);
        // Restore local detail lost when sampling a moving history grid.
        resolved = clamp(resolved + weight*.19*(c-.25*(n+s+e+w)),lo,hi);
        gl_FragColor = vec4(max(vec3(0.),rgb(resolved)),z);
      }
    `,
    }),
  );

  const projection = new THREE.Matrix4(),
    inverse = new THREE.Matrix4();
  const previousView = new THREE.Matrix4();
  const position = new THREE.Vector3(),
    orientation = new THREE.Quaternion();
  const hilt = new THREE.Vector3(),
    tip = new THREE.Vector3();
  const lastTip = [new THREE.Vector3(), new THREE.Vector3()];
  const chest = new THREE.Vector3(),
    lastChest = [new THREE.Vector3(), new THREE.Vector3()];
  let frames = 0,
    lastView,
    lastReplay,
    lastRound,
    lastFov;
  function reset() {
    frames = 0;
  }
  renderer.domElement.addEventListener("webglcontextrestored", reset);

  function resize() {
    history.setSize(source.width, source.height);
    output.setSize(source.width, source.height);
    reset();
  }
  function begin(view, replay, round, players) {
    if (
      view !== lastView ||
      replay !== lastReplay ||
      round !== lastRound ||
      position.distanceToSquared(camera.position) > 2 ||
      Math.abs(orientation.dot(camera.quaternion)) < 0.995 ||
      Math.abs(lastFov - camera.fov) > 4
    )
      reset();
    lastView = view;
    lastReplay = replay;
    lastRound = round;
    lastFov = camera.fov;
    position.copy(camera.position);
    orientation.copy(camera.quaternion);

    // History is resolved on the unjittered pixel grid. Only the main scene
    // draw uses the offset perspective, never reprojection or UI placement.
    camera.updateMatrixWorld();
    projection.copy(camera.projectionMatrix);
    inverse.copy(camera.projectionMatrixInverse);
    uniforms.reproject.value.multiplyMatrices(previousView, camera.matrixWorld).multiply(inverse);
    previousView.multiplyMatrices(projection, camera.matrixWorldInverse);
    // A small motion mask around each fighter avoids the cost of drawing
    // a velocity buffer. Measure actual poses so replay follows the same path.
    if (players)
      for (let i = 0; i < 2; i++) {
        const { spineRig: rig, gladius } = players[i].fighter;
        gladius.updateWorldMatrix(true, false);
        hilt.set(0, -0.214, 0).applyMatrix4(gladius.matrixWorld).project(camera);
        tip.set(0, -1.69, 0).applyMatrix4(gladius.matrixWorld);
        uniforms.motion.value.setComponent(
          i,
          THREE.MathUtils.smoothstep(tip.distanceTo(lastTip[i]), 0.035, 0.23),
        );
        lastTip[i].copy(tip);
        tip.project(camera);
        uniforms.blades.value[i].set(
          0.5 + 0.5 * hilt.x,
          0.5 + 0.5 * hilt.y,
          0.5 + 0.5 * tip.x,
          0.5 + 0.5 * tip.y,
        );
        rig.updateWorldMatrix(true, false);
        chest.set(0, 0.92, 0.07).applyMatrix4(rig.matrixWorld);
        const movement = THREE.MathUtils.smoothstep(chest.distanceTo(lastChest[i]), 0.012, 0.085);
        lastChest[i].copy(chest);
        chest.applyMatrix4(camera.matrixWorldInverse);
        const span = (-2 * chest.z) / projection.elements[0];
        uniforms.actors.value[i].set(0.5 + chest.x / span, span, -chest.z, movement);
      }
    uniforms.clip.value.set(camera.near, camera.far);
    uniforms.blend.value = Math.min(0.875, frames / (frames + 1));
    uniforms.previous.value = frames ? history.texture : source.texture;
    if (frames) {
      const i = ((frames - 1) % 8) * 2;
      const m = camera.projectionMatrix;
      m.elements[8] += offsets[i] / (11 * source.width);
      m.elements[9] += offsets[i + 1] / (11 * source.height);
      camera.projectionMatrixInverse.copy(m).invert();
    }
  }
  function resolve() {
    camera.projectionMatrix.copy(projection);
    camera.projectionMatrixInverse.copy(inverse);
    renderer.setRenderTarget(output);
    quad.render(renderer);
    const swap = history;
    history = output;
    output = swap;
    frames++;
    return history.texture;
  }
  return { resize, begin, resolve };
}
