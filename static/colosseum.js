import { sandBed, sandMesh, sandShaders, adaptSand } from "./sand-bed.js";
import { groundRays } from "./ground-rays.js";
import * as THREE from "three";

import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { shadowSample } from "./gallery-light.js";
import { addSpectators } from "./crowd.js";
import { masonry } from "./cavea.js";
import { addVelarium, addStandards } from "./velarium.js";

const { PI, cos, sin, max, abs } = Math;
const TAU = 2 * PI;
const { smoothstep, lerp } = THREE.MathUtils;
const asset = (file) => new URL("./assets/arena/" + file, import.meta.url).href;

function seeded(seed) {
  return () => ((seed = (Math.imul(1664525, seed) + 1013904223) | 0) >>> 0) / 4294967296;
}

// Physical section through the podium, seating rake and upper gallery. Texture
// coordinates are survey points in the panoramic plate (bottom to top).
const section = [
  [0, 25, -0.16],
  [0.025, 25, 0.56],
  [0.11, 25, 2.6],
  [0.117, 24.85, 2.65],
  [0.124, 24.86, 2.8],
  [0.178, 24.99, 4.05],
  [0.19, 24.76, 4.18],
  [0.2, 24.76, 4.42],
  [0.21, 25.3, 4.47],
  [0.265, 26.8, 5.85],
  [0.3, 28, 6.8],
  [0.31, 27.8, 7],
  [0.33, 27.8, 7.55],
  [0.34, 28.4, 7.61],
  [0.398, 30.5, 9],
  [0.41, 30.25, 9.06],
  [0.43, 30.25, 9.64],
  [0.44, 30.7, 9.7],
  [0.49, 32.4, 11.05],
  [0.55, 34.1, 12.7],
  [0.6, 35.7, 14.15],
  [0.65, 37.6, 15.6],
  [0.712, 39.2, 17.05],
  [0.724, 39, 17.15],
  [0.738, 39, 17.64],
  [0.75, 39.45, 17.81],
  [0.85, 39.45, 20.85],
  [0.863, 39, 21.05],
  [0.88, 39, 21.7],
  [1, 39, 25.7],
];
function stands(group, map) {
  const pos = [],
    uv = [],
    indices = [],
    depth = [];
  const columns = 512;
  const rows = section.length;
  for (let i = 0; i <= columns; i++) {
    const angle = TAU * (i / columns - 0.5);
    // Mirrored end returns join the two long sides continuously.
    const u = 0.5 + Math.asin(sin(angle)) / PI;
    const x = abs(u - 0.5);
    const porch = 1 - smoothstep(x, 0.081, 0.094);
    for (const [v, radius, height] of section) {
      const front = porch * (1 - smoothstep(v, 0.48, 0.57));
      const gate =
        max(0, 1 - smoothstep(x, 0.025, 0.03)) * (1 - smoothstep(v, 0.18 - 32 * x * x, 0.195 - 32 * x * x));
      const recess = 0.48 * gate;
      const trim = (1 - smoothstep(abs(x - 0.064), 0.003, 0.008)) * (1 - smoothstep(v, 0.46, 0.5));
      const behindSeats = 0.87 * smoothstep(v, 0.17, 0.215) * (1 - smoothstep(v, 0.72, 0.75));
      const r = lerp(radius + behindSeats, 23.62 + recess - trim * 0.42, front);
      const j = pos.length / 3;
      pos.push(r * sin(angle), height, -r * cos(angle));
      uv.push(u, v);
      depth.push(front);
      if (i && j % rows) indices.push(j - rows - 1, j - 1, j, j - rows - 1, j, j - rows);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("portico", new THREE.Float32BufferAttribute(depth, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { mural: { value: map } },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float portico;
      varying vec2 tex;
      varying float front;
      void main(){
        tex=uv;
        front=portico;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 tex;
      varying float front;
      uniform sampler2D mural;
      void main(){
        vec3 rgb=texture2D(mural,tex).rgb;
        float height=tex.y;
        float sky=smoothstep(.84,1.,height);
        float haze=.084+.17*height-.055*front;
        vec3 lit=rgb*vec3(.79,.78,.78)*(.68+.6*height);
        lit *= 1. - .58*exp(-height*37.);
        lit += rgb*rgb*sky*1.3;
        vec3 stone=mix(lit,vec3(.39,.36,.32),haze);
        gl_FragColor = vec4(mix(stone,vec3(.83,1.04,1.38),smoothstep(.91,1.,height)),1.);
      }`,
  });
  const amphitheatre = new THREE.Mesh(geo, material);
  amphitheatre.name = "Flavian amphitheatre • podium, portico and galleries";
  group.add(amphitheatre);
}

function daylight(scene, probe, quality) {
  scene.background = new THREE.Color(0.83, 1.04, 1.38);
  scene.fog = new THREE.FogExp2(0xd7bb93, 0.013);
  const sunLight = new THREE.DirectionalLight(0xffdfb0, 7.7);
  sunLight.position.set(-16, 20, -16);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.setScalar(quality.shadowMapSize);
  Object.assign(sunLight.shadow.camera, { left: -14, right: 14, top: 13, bottom: -13, near: 1, far: 55 });
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.shadow.normalBias = 0.019;
  sunLight.shadow.bias = -0.00013;
  sunLight.shadow.radius = 2.2;
  const fill = new THREE.HemisphereLight(0xd0e0ff, 0xffad74, 0.64);
  const bounce = new THREE.DirectionalLight(0xffefdf, 1.14);
  bounce.position.set(5, 5, 10);
  const rim = new THREE.DirectionalLight(0xffe8bf, 2.35);
  rim.position.set(6, 1, -10);
  scene.add(sunLight, fill, bounce, rim);

  // Cycles integrated direct and bounced light at the center of the pit.
  // Three prefilters the high-dynamic-range image for each material roughness.
  probe.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = probe;
  scene.environmentIntensity = 0.46;
  // A broad camera-side bounce follows the line of action through a
  // full orbit. Preserve the world-space sun and the baked specular probe.
  return { sunLight, bounce, rim };
}

function terrain(group, map, floorY, time, quartz, detailed, bed, rays) {
  // Linear directional reflectance from the offline CUDA integration.
  quartz.wrapS = quartz.wrapT = THREE.RepeatWrapping;
  quartz.anisotropy = 8;
  map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
  map.repeat.set(6, 6);
  map.anisotropy = 8;
  const sand = new THREE.MeshStandardMaterial({
    color: 0xdbb998,
    map,
    bumpMap: map,
    bumpScale: 0.22,
    roughness: 0.94,
  });
  sand.onBeforeCompile = (shader) => {
    shader.uniforms.sunTime = time;
    shader.uniforms.grainResponse = { value: quartz };
    shader.vertexShader =
      "varying vec2 ground;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nground=position.xy;");
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <shadowmap_pars_fragment>",
      "#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      vec3 eye = normalize(cameraPosition - vec3(ground.x,0.,-ground.y));
      float glint = pow(max(dot(eye,normalize(vec3(.8,.64,.8))),0.),7.);
      outgoingLight += vec3(1.,.86,.65)*sheen*(.23+glint*2.5)*border*(1.-shade);
      outgoingLight *= mix(vec3(.48,.51,.59), vec3(1.),getShadowMask());
      #include <opaque_fragment>`,
    );
    shader.fragmentShader =
      "uniform float sunTime; uniform sampler2D grainResponse; varying vec2 ground;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      #include <map_fragment>
      // Cross two scales at an oblique angle to break up repetition.
      vec3 mineral=texture2D(map,mat2(.59,.81,-.81,.59)*vMapUv*2.79).rgb;
      diffuseColor.rgb *= .6 + 1.08*mineral;
      vec2 p=ground;
      // Match the arena key and keep the smaller crystals anchored when
      // the camera orbits. Anisotropic mips integrate subpixel flecks.
      vec3 crystal=texture2D(grainResponse, vec2(p.x,-p.y)/15.36).rgb;
      float sheen = max(0.,crystal.b-.39);
      float scatter = (crystal.r-.44)*.94 - (crystal.g-.64)*.46;
      diffuseColor.rgb *= 1. + scatter;
      float d=length(p);
      float border=1.-smoothstep(16.,24.,d);
      float beam = p.x*.61 + .92*p.y + sin(p.x*.32+sunTime*.14)*.46;
      float shade = max(smoothstep(4.,6.8,beam),smoothstep(4.6,7.8,-beam));
      diffuseColor.rgb *= mix(vec3(.255,.30,.38),vec3(1.),border*(1.-shade*.88));
      diffuseColor.rgb *= 1.-.13*exp(-.36*abs(d-8.));
      `,
      );
    sandShaders(shader, bed, rays);
  };
  const geo = sandMesh(detailed);
  const vertices = geo.attributes.position;
  function relief(x, y) {
    return (
      smoothstep(abs(y - 0.8), 2.4, 5.8) *
      0.08 *
      (sin(x * 1.4) * sin(y) + 0.56 * cos(y * 2.3 - x * 2.8) + 0.4 * sin(x * 5 + y * 5))
    );
  }
  for (let i = 0; i < vertices.count; i++) {
    vertices.setZ(i, relief(vertices.getX(i), vertices.getY(i)));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, sand);
  mesh.rotation.x = -PI / 2;
  mesh.position.y = floorY;
  mesh.receiveShadow = true;
  mesh.name = "Trampled sand";
  adaptSand(mesh, bed.info);
  group.add(mesh);

  const random = seeded(8471);
  const chips = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1),
    new THREE.MeshStandardMaterial({ roughness: 0.93 }),
    3800,
  );
  const colors = [0x996337, 0xa2744a, 0xc79c67, 0x744832, 0x684634];
  const obj = new THREE.Object3D(),
    color = new THREE.Color();
  for (let i = 0; i < chips.count; i++) {
    const x = (random() - 0.5) * 29,
      z = (random() - 0.48) * 19;
    const size = 0.009 + 0.057 * random() ** 3;
    obj.position.set(x, floorY + relief(x, -z), z);
    obj.scale.set(size * (0.7 + random()), size * (0.31 + random() * 0.45), size);
    obj.rotation.set(random() * 0.56, random() * TAU, random() * 0.31);
    obj.updateMatrix();
    chips.setMatrixAt(i, obj.matrix);
    chips.setColorAt(
      i,
      color.setHex(colors[Math.floor(random() * colors.length)]).multiplyScalar(0.37 + 0.51 * random()),
    );
  }
  chips.receiveShadow = true;
  group.add(chips);
}

function airborneDust(group, time, cheer) {
  const random = seeded(83);
  const count = 1700;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (random() - 0.5) * 32;
    positions[i + 1] = random() ** 2 * 12;
    positions[i + 2] = (random() - 0.7) * 25;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const specks = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { time, cheer },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
      uniform float time,cheer;
      varying float light;
      void main(){
        float id=position.x*41.+position.z;
        float phase=id+time*.7;
        vec3 p=position+vec3(1.75*sin(phase*.39)+.45*cos(phase),.26+.26*sin(phase*.78),.42*cos(phase*.73));
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp((26.+19.*sin(id*1.7))/-mv.z,1.,6.);
        light=(.47+.27*cheer)*pow(.5+.5*sin(phase*1.35),2.)*smoothstep(3.,12.,-mv.z);
      }`,
      fragmentShader: `
      varying float light;
      void main(){
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(1.,.73,.39,light*(1.-smoothstep(.05,.5,r)));
      }`,
    }),
  );
  group.add(specks);
}

// Translucent eddies between the action and the wall. A low, opaque base
// hides the join between the projection and the sand at grazing angles.
function groundHaze(group, time) {
  const geometry = new THREE.CylinderGeometry(19, 19, 4, 80, 1, true);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { time },
    vertexShader: `
      varying vec3 pos;
      void main(){pos=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader: `
      varying vec3 pos;
      uniform float time;
      float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711,.00584))));}
      float noise(vec2 p){
        vec2 f=fract(p); f=f*f*(3.-2.*f); p=floor(p);
        return mix(mix(hash(p),hash(p+vec2(1.,0.)),f.x),
                   mix(hash(p+vec2(0.,1.)),hash(p+1.),f.x),f.y);
      }
      void main(){
        vec2 q=vec2(pos.x+.86*pos.z-.5*time,pos.y*2.);
        float f=.56*noise(q*.61)+.29*noise(q*1.4)+.15*noise(q*3.);
        float fog=(.27+.7*f)*pow(max(0.,.5-.25*pos.y),3.);
        gl_FragColor=vec4(.72,.425,.21,fog);
      }
    `,
  });
  const haze = new THREE.Mesh(geometry, material);
  haze.position.y = 1.9;
  group.add(haze);
}

export async function buildColosseum(scene, renderer, quality, floorY) {
  const load = new THREE.TextureLoader();
  const [map, sand, quartz, aquila, probe, light, travertine] = await Promise.all([
    ...["flavian-empty.webp", "sand.webp", "quartz.webp"].map((file) => load.loadAsync(asset(file))),
    new GLTFLoader().loadAsync(asset("aquila.glb")),
    new HDRLoader().loadAsync(asset("imperial.hdr")),
    new THREE.FileLoader().setResponseType("arraybuffer").loadAsync(asset("seats.bin")),
    load.loadAsync(asset("travertine.webp")),
  ]);
  map.colorSpace = sand.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.MirroredRepeatWrapping;
  const time = { value: 0 },
    cheer = { value: 0 },
    wind = { value: 0 };
  const group = new THREE.Group();
  scene.add(group);
  stands(group, map);
  travertine.wrapS = travertine.wrapT = THREE.RepeatWrapping;
  travertine.anisotropy = 4;
  const { position, cut, tone, index } = masonry(quality.shadowMapSize >= 2048, true);
  const stonework = new THREE.BufferGeometry();
  stonework.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  stonework.setAttribute("cut", new THREE.Float32BufferAttribute(cut, 4));
  stonework.setAttribute("tone", new THREE.Float32BufferAttribute(tone, 1));
  stonework.setIndex(index);
  const tiers = new THREE.Mesh(
    stonework,
    new THREE.ShaderMaterial({
      uniforms: { travertine: { value: travertine } },
      side: THREE.DoubleSide,
      vertexShader: `
      attribute float tone;
      attribute vec4 cut;
      varying vec3 finish;
      varying vec4 block;
      varying vec3 world;
      void main() {
        world=position;
        block=cut;
        // All four corners of an ashlar share their own sampling origin.
        float seed=fract(float(gl_VertexID / 4)*.618034);
        finish=vec3(mod(tone,4.),floor(tone*.25),seed);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec3 finish;
      varying vec4 block;
      varying vec3 world;
      uniform sampler2D travertine,occlusion;
      ${shadowSample}
      void main(){
        vec3 dx=dFdx(world),dy=dFdy(world);
        vec3 n=normalize(cross(dx,dy));
        int profile=int(finish.y+.5);
        float seed=finish.z;
        vec2 p=block.xy;
        vec2 uv=p*(profile==6?vec2(2.8,.14):vec2(.81))+vec2(seed,seed*7.47);
        if(profile==6) uv.x+=.017*sin(13.*p.y+9.*seed);
        vec3 rock=texture2D(travertine,uv).rgb;
        float grain=rock.g-.46;
        vec2 edge=min(p,block.zw-p);
        vec2 footprint=fwidth(p);
        float fade=1.-smoothstep(.012,.056,max(footprint.x,footprint.y));
        float gap=min(edge.x,edge.y)+.017*grain;
        float narrow=min(block.w,block.z);
        float joint=clamp(.073*narrow,.002,.012);
        float mortar=smoothstep(.0,joint,gap);
        vec3 stone=mix(vec3(.264,.208,.154),vec3(.38,.314,.249),seed);
        // Compressed bedding planes, chipped arrises and a dark contact
        // line where dust has settled under each projecting edge.
        float tone=1.+grain*1.68;
        tone*=mix(1.,.32+.68*mortar,fade);
        if(profile==1) tone*=.64+.36*smoothstep(0.,.18,block.w-p.y);
        if(profile==2) tone*=(.59+.41*smoothstep(.0,.11,p.y))*(.46+.54*smoothstep(.0,.071,block.w-p.y));
        if(profile==3) tone*=1.06;
        if(profile==4) stone=vec3(.079,.065,.048);
        if(profile==5) stone=vec3(.008,.006,.003);
        if(profile==6) stone=vec3(.132,.058,.023)*(.45+.28*seed+1.77*grain);
        if(profile==7) stone=vec3(.44,.185,.039);
        // Egg-and-dart relief on the lintel.
        if(profile==8) {
          vec2 bead=vec2(fract(p.x*16./block.z)-.5,p.y/block.w-.5);
          float arc=length(bead*vec2(1.+bead.y*.54,1.22));
          tone*=1.+fade*(.35*bead.y-.56*(1.-smoothstep(.018,.085,abs(arc-.32)))
                        -.39*(1.-smoothstep(.012,.05,abs(abs(bead.y)-.38))));
        }
        vec3 lightDir=vec3(-.53,.66,-.53);
        vec3 normal=n;
        if(nearStands) {
          vec2 u=dFdx(p),v=dFdy(p);
          vec3 t=dx*v.y-dy*u.y, b=dy*u.x-dx*v.x;
          float scale=sign(u.x*v.y-u.y*v.x)*inversesqrt(max(1.e-15,max(dot(t,t),dot(b,b))));
          vec2 slope=(rock.rb-.5)*1.43;
          slope+=mix(vec2(-.31),vec2(.31),step(.5*block.zw,p))*(1.-smoothstep(.0,1.55*joint,edge))*fade;
          normal=normalize(n+scale*(slope.x*t+slope.y*b));
          if(profile==4||profile==7) {
            vec3 halfway=normalize(lightDir+normalize(cameraPosition-world));
            stone*=.84+2.4*pow(max(0.,dot(normal,halfway)),18.);
          }
        }
        float key=.51+.66*max(0.,dot(normal,lightDir));
        stone*=max(.13,tone)*finish.x*key;
        float sun=max(0.,dot(normalize(world.xz),vec2(.707,.707)));
        float angle=atan(world.z,world.x),radius=length(world.xz);
        float ao=texture2D(occlusion,vec2(.5+angle/6.2831853,(radius-23.)/17.)).r;
        float seating=smoothstep(4.,4.36,world.y)*(1.-smoothstep(17.,17.62,world.y));
        stone*=sunlightAt(world,n);
        gl_FragColor=vec4((stone*(.81+.58*sun)+vec3(.024,.022,.02))*(1.-.86*ao*seating),1.);
      }`,
    }),
  );
  tiers.name = "Cavea • nineteen rows, fifty-two bays";
  group.add(tiers);
  // Align the gilded bronze with the center of the imperial pediment.
  aquila.scene.position.set(0, 11.48, -23.33);
  aquila.scene.scale.setScalar(1.18);
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.86, 1.04, 0.59, 8),
    new THREE.MeshStandardMaterial({ color: 0x9e7040, roughness: 0.46, metalness: 0.72 }),
  );
  plinth.position.set(0, 11.24, -23.33);
  group.add(aquila.scene, plinth);
  const audience = addSpectators(
    scene,
    group,
    time,
    quality.shadowMapSize >= 2048,
    new Float32Array(light),
    tiers.material,
  );
  tiers.material.uniforms.occlusion = { value: audience.occlusion };
  groundHaze(group, time);
  addVelarium(group, time, wind);
  addStandards(group, map, time, wind);
  const detailed = quality.shadowMapSize >= 2048;
  const bed = sandBed(detailed),
    rays = groundRays(!detailed);
  terrain(group, sand, floorY, time, quartz, detailed, bed, rays);
  airborneDust(group, time, cheer);
  const { sunLight, bounce, rim } = daylight(scene, probe, quality);
  return {
    sunLight,
    bed,
    rays,
    audience: audience.stats,
    update(t, state, gust, center, centerZ, yaw) {
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      bounce.position.set(5 * c + 10 * s, 5, 10 * c - 5 * s);
      rim.position.set(6 * c - 10 * s, 1, -10 * c - 6 * s);
      const backlit = Math.max(0, (c + s) * 0.707);
      rim.intensity = 2.6 - 0.45 * backlit;
      bounce.intensity = 0.72 + 0.53 * backlit;
      audience.targetX.value.set(center, centerZ);
      wind.value = gust;
      time.value = t;
      audience.update(t, state);
      cheer.value = state.crowdSurge * 0.6 + state.crowdKoSurge + (state.spectacleLevel - 1) * 0.5;
    },
  };
}
