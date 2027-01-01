import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { createTemporal } from "./temporal.js";

const { clamp, damp, radToDeg } = THREE.MathUtils;

// One HDR resolve handles lens focus, edge filtering, highlight scatter,
// tone mapping and film response. The arena depth is from the main draw.
export function createLens(renderer, scene, camera, quality) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthTexture: new THREE.DepthTexture(1, 1),
  });
  const temporal = createTemporal(renderer, camera, target, quality);
  const uniforms = {
    sceneColor: { value: target.texture },
    sceneDepth: { value: target.depthTexture },
    clip: { value: new THREE.Vector2(camera.near, camera.far) },
    focus: { value: 14 },
    time: { value: 0 },
    sun: { value: new THREE.Vector2() },
    lensSize: { value: 1 },
  };
  const quad = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
    `,
      fragmentShader: `
      uniform sampler2D sceneColor, sceneDepth;
      uniform float focus, time, lensSize;
      uniform vec2 clip, sun;
      varying vec2 vUv;

      void main(){
        vec2 pixel = 1. / vec2(textureSize(sceneColor, 0));
        float depth = texture2D(sceneDepth,vUv).r;
        float z = clip.x*clip.y/(clip.y-depth*(clip.y-clip.x));
        float coc = smoothstep(.14,.70, abs(1. - focus/z));
        vec3 source = texture2D(sceneColor,vUv).rgb;
        vec3 color = vec3(0.);
        // Fixed lens samples keep the image stable while tracking. A small
        // subpixel footprint in focus softens just the geometric edges.
        vec2 dir = vec2(.83,.55);
        float radius = .49 + coc * lensSize;
        for(int i=0;i<8;i++){
          dir = mat2(-.73737,.67549,-.67549,-.73737)*dir;
          color += texture2D(sceneColor, vUv+dir*pixel*radius*sqrt((float(i)+1.)/8.)).rgb;
        }
        color = mix(source, color*.125, .56 + .42*coc);
        // Warm halation is limited to bright reflected sunlight.
        vec3 halo = vec3(0.);
        for(int i=0;i<6;i++){
          dir = mat2(-.73737,.67549,-.67549,-.73737)*dir;
          halo += max(texture2D(sceneColor,vUv + dir*pixel*(2.+float(i))*lensSize).rgb - 1.6,0.);
        }
        color += min(halo,vec3(12.)) * vec3(.012,.009,.006);
        vec2 p = vUv-.5;
        color *= 1.02 - 1.16*dot(p,p);
        vec2 beam = (vUv - sun)*vec2(1.45,1.);
        float ray = exp(-dot(beam,beam)*3.);
        float facing = smoothstep(.05, .87, coc);
        color += vec3(1.,.63,.33)*ray*(.18+.26*facing);
        float slope = p.x + p.y*.8;
        float shaft = .55+.26*sin(31.*slope)+.19*cos(49.*slope);
        color += vec3(.082,.048,.022)*shaft*facing*exp(-6.*abs(slope+.10));
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 graded = gl_FragColor.rgb;
        float y = dot(graded,vec3(.2126,.7152,.0722));
        graded = mix(graded,vec3(y),.07);
        graded += vec3(-.014,.006,.024) * (1.-smoothstep(.1,.65,y));
        float grain = fract(52.982*fract(dot(gl_FragCoord.xy + mod(time,10.),vec2(.06711,.00584))));
        gl_FragColor.rgb = graded + (grain-.5)*.016;
      }
    `,
    }),
  );
  function resize() {
    const { innerWidth: w, innerHeight: h, devicePixelRatio } = window;
    // Cap total fill cost as well as DPR on large Retina panels.
    const scale = Math.min(devicePixelRatio, quality.pixelRatioMax, Math.sqrt(quality.pixelBudget / (w * h)));
    renderer.setPixelRatio(scale);
    renderer.setSize(w, h, false);
    // On 1x displays, cover subpixel sword edges and individual plume fibers.
    const samples = scale <= 1.15 && quality.shadowMapSize >= 2048 && w * h * scale * scale < 2300000 ? 2 : 0;
    if (target.samples !== samples) {
      target.dispose();
      target.samples = samples;
    }
    target.setSize(renderer.domElement.width, renderer.domElement.height);
    temporal?.resize();
    camera.aspect = w / h;
    uniforms.lensSize.value = clamp((h * scale) / 540, 1.45, 4.3);
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);

  const views = ["Director", "Ringside", "Wide", "Stands", "Close-up"];
  let mode = 0,
    yaw = 0,
    tilt = 0,
    zoom = 1,
    manual = false;
  let panX = 0,
    panY = 0;
  const surface = renderer.domElement;
  const button = document.querySelector("#cameraToggle");
  const pointers = new Map();
  function label() {
    if (!button) return;
    button.querySelector("span").textContent = manual ? "Free camera" : views[mode];
    button.title = manual ? "Resume director" : "Switch camera · C";
  }
  function cycle() {
    mode = manual ? 0 : (mode + 1) % views.length;
    manual = false;
    zoom = 1;
    panX = panY = 0;
    label();
  }
  button?.addEventListener("click", cycle);
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.code === "KeyC") cycle();
    if (e.code === "Escape" && manual) cycle();
  });
  function pinch() {
    const [a, b] = pointers.values();
    return b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0;
  }
  surface.addEventListener("pointerdown", (e) => {
    surface.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  });
  surface.addEventListener("lostpointercapture", (e) => pointers.delete(e.pointerId));
  surface.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const before = pinch();
    pointers.set(e.pointerId, e);
    if (e.shiftKey || pointers.size > 1) {
      const span = height / (surface.clientHeight * pointers.size);
      panX = clamp(panX - (e.clientX - prev.clientX) * span, -5, 5);
      panY = clamp(panY + (e.clientY - prev.clientY) * span, -3.2, 3.5);
    }
    if (pointers.size === 1 && !e.shiftKey) {
      yaw -= (e.clientX - prev.clientX) * 0.006;
      tilt = clamp(tilt + (e.clientY - prev.clientY) * 0.004, -0.2, 0.76);
    } else if (before > 0) {
      zoom = clamp((zoom * before) / Math.max(1, pinch()), 0.235, 1.4);
    }
    manual = true;
    label();
  });
  surface.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      manual = true;
      zoom = clamp(zoom * Math.exp(clamp(e.deltaY, -80, 80) * 0.0018), 0.235, 1.4);
      label();
    },
    { passive: false },
  );

  const aim = new THREE.Vector3(),
    offset = new THREE.Vector3();
  let azimuth = 0,
    elevation = 0,
    distance = 0,
    height = 0;
  let inReplay = false,
    priorMode = 0,
    section = 1.7;
  const neck = new THREE.Vector3(),
    victim = new THREE.Vector3();
  function render(dt, t, players, state) {
    const [a, b] = players;
    const middle = (a.x + b.x) / 2;
    const spread = Math.hypot(a.x - b.x, a.z - b.z);
    const director = state.director;
    director.koTime = Math.max(0, director.koTime - dt);
    director.shakeTime = Math.max(0, director.shakeTime - dt);
    if (director.shakeTime === 0) director.shakeStrength = 0;
    const ko = state.isOver ? 1 - director.koTime / 1.9 : 0;
    const still = reducedMotion.matches;
    const cut = inReplay !== Boolean(state.replay) || (mode !== priorMode && Math.max(mode, priorMode) >= 3);
    priorMode = mode;
    inReplay = Boolean(state.replay);
    const spring = distance && !cut ? dt : 5;
    const low = mode === 1;
    const wide = mode === 2;
    const gallery = mode === 3,
      close = mode === 4;
    // On narrow screens an oblique close lens foreshortens the trailing
    // leg. Give both fighters more working distance and limit side travel.
    const portrait = clamp((1 - camera.aspect) / 0.47, 0, 1);
    const travel = still
      ? 0
      : (Math.sin(t * 0.31 - 0.6) * 0.32 + Math.sin(t * 0.173) * 0.12) * (1 - 0.42 * portrait);
    if (!manual) {
      // Stay on the same side of the line of action during automatic coverage.
      yaw = low ? -0.46 : wide ? 0.14 : travel + ko * 0.28;
      tilt = low ? -0.16 : wide ? 0.21 : -0.112 + (still ? 0 : 0.044 * Math.sin(t * 0.42)) + ko * 0.16;
    }
    if (!manual && gallery) {
      section = 1.965 + (still ? 0 : 0.043 * Math.sin(t * 0.34));
      yaw = -section - 0.78;
      tilt = 0.075;
    }
    if (!manual && close) {
      yaw = portrait > 0.65 ? 0.52 : travel * 0.56;
      tilt = -0.074;
    }
    if (!manual && !gallery) yaw += a.yaw;
    azimuth +=
      Math.atan2(Math.sin(yaw - azimuth), Math.cos(yaw - azimuth)) *
      (1 - Math.exp(-spring * (manual ? 18 : 3)));
    elevation = damp(elevation, tilt, manual ? 18 : 3, spring);
    const loser = a.ko ? a : b;
    const fall = ko * -loser.facing;
    const framing = Math.max(
      wide ? 13.7 : low ? 9.22 : 10.14,
      (spread + 4.35 + Math.abs(fall) * 4.5) / camera.aspect,
    );
    const dolly = clamp(framing * 1.54, 11.9, 18.2 + 3.2 * portrait);
    distance = damp(distance, dolly, 4, spring);
    height = damp(height, framing * zoom * (1 + 0.06 * ko), 8, spring);
    const centerHeight = low ? 3.98 : 3.84;
    aim.x = damp(aim.x, middle + fall * 1.22 * Math.cos(a.yaw) + panX * Math.cos(azimuth), 7, spring);
    aim.y = damp(aim.y, centerHeight - ko * 0.23 + panY, manual ? 14 : 4, spring);
    aim.z = damp(
      aim.z,
      (a.z + b.z) * 0.5 - fall * 1.22 * Math.sin(a.yaw) - panX * Math.sin(azimuth),
      7,
      spring,
    );
    if (!manual && !gallery && !close && portrait > 0 && !state.isOver) {
      // The planted foot can trail the pelvis during a fast retreat. Fit
      // the moving silhouette even while the camera center is catching up.
      let extent = 0;
      for (const { fighter } of players) {
        for (const leg of fighter.footwork.pair) {
          extent = Math.max(
            extent,
            Math.abs((leg.x - aim.x) * Math.cos(azimuth) - (leg.z - aim.z) * Math.sin(azimuth)) +
              (leg.sign > 0 ? 0.96 : 0.66),
          );
        }
      }
      const fit = (2 * extent) / camera.aspect;
      if (height < 1.12 * fit) height = Math.max(fit, damp(height, 1.12 * fit, 11, spring));
    }
    if (gallery) {
      // Cruise along the front row on the arena side of the balustrade.
      // Keep the same aim after a pinch or drag takes manual control.
      distance = 5.7;
      height = (4.39 + portrait * 0.94) * zoom;
      aim.set(
        25.98 * Math.sin(section) + panX * Math.cos(azimuth),
        6.46 + panY,
        -25.98 * Math.cos(section) - panX * Math.sin(azimuth),
      );
    } else if (close) {
      distance = 12.6;
      height = zoom * (4.65 + portrait * 0.74);
      // A lunge can put a helmet well ahead of the pelvis. On a phone,
      // follow the leading shoulder and keep the plume inside the crop.
      a.fighter.neckRig.getWorldPosition(neck);
      const favor = portrait * (1 - 0.95 * ko);
      const x = middle + favor * (neck.x - middle + 0.12) + fall * 1.4 * Math.cos(a.yaw);
      const z = (a.z + b.z) * 0.5 - fall * 1.4 * Math.sin(a.yaw);
      aim.set(
        x + panX * Math.cos(azimuth),
        5.16 + panY - ko * 1.1,
        z + favor * (neck.z - z) - panX * Math.sin(azimuth),
      );
    }
    if (inReplay) {
      const { progress: u } = state.replay;
      const winner = a.ko ? b : a;
      loser.fighter.neckRig.getWorldPosition(victim);
      winner.fighter.neckRig.getWorldPosition(neck);
      // Track the two faces, with more room for the shoulder nearest the
      // lens. Pull out as the defeated fighter leaves the line of action.
      const pull = Math.max(0, 2 * u - 1) ** 2;
      const push = Math.sin(Math.PI * u);
      const bias = 0.53 + 0.08 * push;
      aim.lerpVectors(neck, victim, bias);
      aim.y -= 0.45 + 0.35 * pull;
      azimuth =
        Math.atan2((neck.z - victim.z) * winner.facing, (victim.x - neck.x) * winner.facing) +
        winner.facing * (-0.86 + 0.79 * u);
      elevation = 0.09 - 0.23 * push + 0.13 * pull;
      height = Math.max(
        6.75 - 2.02 * push + 1.4 * pull,
        (Math.abs((neck.x - victim.x) * Math.cos(azimuth) - (neck.z - victim.z) * Math.sin(azimuth)) + 2.9) /
          camera.aspect,
      );
      distance = 12.7 - 2.45 * push + pull * 2.9 + portrait * 2.2;
    }
    offset.setFromSphericalCoords(distance, Math.PI / 2 - elevation, azimuth);
    camera.position.copy(aim).add(offset);
    camera.position.y = Math.max(0.68, camera.position.y);
    const jolt =
      still || gallery ? 0 : (director.shakeTime / director.shakeDuration) ** 2 * director.shakeStrength;
    camera.position.x += Math.sin(t * 68) * jolt;
    camera.position.y += Math.cos(t * 52) * jolt * 0.48;
    camera.userData.viewingCrowd = gallery && !inReplay;
    camera.lookAt(aim);
    camera.fov = clamp(2 * radToDeg(Math.atan(height / (2 * distance))), 8, 98);
    camera.updateProjectionMatrix();
    uniforms.focus.value = camera.position.distanceTo(aim);
    uniforms.time.value = still ? 0 : t;
    uniforms.sun.value.set(
      0.025 - Math.sin(azimuth) * 0.64,
      1.09 + elevation + 0.77 * (1 - Math.cos(azimuth)),
    );
    temporal?.begin(manual ? -1 : mode, Boolean(state.replay), state.startedPerformanceMs, players);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (temporal) uniforms.sceneColor.value = temporal.resolve();
    renderer.setRenderTarget(null);
    quad.render(renderer);
  }
  return { render, autoReplay: () => !manual && mode === 0 && !reducedMotion.matches };
}
