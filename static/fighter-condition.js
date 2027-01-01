import * as THREE from "three";

const conditions = new WeakMap();
const contact = new THREE.Vector3();
const clamp = (x) => Math.max(0, Math.min(1, x));
const bell = (x) => Math.exp(-x * x);
const smooth = THREE.MathUtils.smoothstep;

const threadRelief = { value: null };
export const threadColor = { value: null };
export async function loadForge(loader, compact) {
  const suffix = compact ? "-compact" : "";
  await Promise.all(
    ["albedo", "detail"].map(async (channel) => {
      const map = await loader.loadAsync(
        new URL(`./assets/textures/forge-${channel}${suffix}.webp`, import.meta.url).href,
      );
      map.flipY = false;
      map.colorSpace = THREE.NoColorSpace;
      map.anisotropy = 4;
      if (channel === "albedo") threadColor.value = map;
      else threadRelief.value = map;
    }),
  );
}

export function recordShieldStrike(player, point) {
  const fighter = player.fighter;
  const state = conditions.get(fighter.poseRoot);
  const cut = state.cuts.find((c) => !c.w);
  if (!cut) return;
  fighter.shield.worldToLocal(contact.copy(point));
  const high = contact.y > 0.15;
  const direction = state.cuts[0] === cut ? 1 : -1;
  const slope = direction * (high ? 1.17 : -0.58) + 0.32 * Math.sin(4.83 * player.gearHits + state.build);
  cut.set(contact.x, contact.y, slope, player.gearHits);
}

// Store the closest exposed patch in bind space. A strike stays on its
// own limb as the fighter turns, and disappears before its replay frame.
const skinParts = ["trunk", "swordShoulder", "shieldShoulder", "rightThigh", "leftThigh"];
export function recordWound(player, hit) {
  const state = conditions.get(player.fighter.poseRoot);
  if (hit.zone === "head") {
    player.gearHits += 0.4;
    return;
  }
  const ids = hit.zone === "arm" ? [1, 2] : hit.zone === "leg" ? [3, 4] : [0];
  const mark = state.marks[state.markIndex++ % state.marks.length];
  let best = Infinity;
  for (const id of ids) {
    const mesh = state[skinParts[id]];
    mesh.worldToLocal(contact.copy(hit.position));
    const { position, uv } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i += 5) {
      if (uv.getX(i) >= 0.5 || uv.getY(i) < 0.5) continue;
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const d = (x - contact.x) ** 2 + (y - contact.y) ** 2 + (z - contact.z) ** 2;
      if (d < best) {
        best = d;
        mark.set(x, y, z, (id + 1) * 128 + player.health);
      }
    }
  }
}

// The lower left quadrant is skin, the upper two are metal and leather.
// Local rest coordinates keep a mark on the same patch of skin during
// animation. The last component measures height above the dusty ground.
const surfaceResponse = /* glsl */ `
  // Material IDs belong to the base atlas. Convert to the detail layout
  // (skin / linen above hide / bronze). Differentiate *before* wrapping
  // so the mip level remains stable across each repeat and on folds.
  vec2 cell = floor(2.0*vMapUv);
  float bareSkin = (1.0-cell.x)*cell.y;
  float fabric = cell.x*cell.y;
  float leather = cell.x*(1.0-cell.y);
  vec2 tile = vec2(1.-abs(cell.x-cell.y),1.-cell.y);
  vec2 dx=dFdx(vThreadUV), dy=dFdy(vThreadUV);
  float footprint=max(length(dx),length(dy));
  float margin=clamp(footprint*.86,.0016,.21);
  vec2 sampleUV=(tile+clamp(fract(vThreadUV),margin,1.-margin))*.5;
  vec3 dye = 2.*textureGrad(threadColor,sampleUV,dx*.5,dy*.5).rgb;
  vec3 relief = textureGrad(threadRelief,sampleUV,dx*.5,dy*.5).rgb;
  float resolved = 1.-smoothstep(.06,.32,footprint);
  float contrast = (.55 + .7*bareSkin + .56*leather + .85*fabric)*resolved;
  diffuseColor.rgb *= max(vec3(.085),1.+(dye-1.)*contrast);
  vec2 tangentDetail = (relief.rg*2.-1.)*(.52+.69*bareSkin+.47*leather+.74*fabric)*resolved;
  normal=normalize(normal+tbn*vec3(tangentDetail,0.));
  roughnessFactor=mix(roughnessFactor,relief.b,
      resolved*(.18+.48*bareSkin+.62*leather+.66*fabric));
  // Use the prefiltered environment for metal reflections. Preserve a
  // broad lobe on worn bronze and a tighter highlight on honed steel.
  if (metalnessFactor > .55) {
    float polished = smoothstep(.43,.79,sampledDiffuseColor.g);
    roughnessFactor = clamp(roughnessFactor * mix(.94,.68,polished) + .11*battle.y, .185, .74);
  }
  float grain = sampledDiffuseColor.g;
  vec3 p = restPosition.xyz;
  float soil = (1.0-smoothstep(.08, 2.87, restPosition.w)) * (.045 + battle.w*.44);
  if (bareSkin > .5) {
    // Retain broad mottling from the old atlas without enlarging its
    // individual pores across a whole arm or chest.
    diffuseColor.rgb *= mix(vec3(1.),clamp(vec3(.6,.4,.32)/max(sampledDiffuseColor.rgb,vec3(.08)),.63,1.35),.32);
    vec3 ribs = (p - vec3(.235,.445,.314)) * vec3(5.6,9.0,7.4);
    vec3 chest = (p - vec3(-.309,.667,.327)) * vec3(6.3,11.0,8.0);
    vec3 arm = (p - vec3(.153,-.231,.146)) * vec3(8.,6.,8.);
    ribs.y += ribs.x*.61;
    chest.y -= chest.x*.75;
    float bruise = exp(-dot(ribs,ribs)) * smoothstep(.0,.36,battle.x)
                 + exp(-dot(chest,chest)) * smoothstep(.30,.74,battle.x)
                 + exp(-dot(arm,arm)) * smoothstep(.54,.96,battle.x);
    bruise = saturate(bruise*(1.52-grain));
    diffuseColor.rgb *= mix(vec3(1.), vec3(.66,.29,.43), bruise);
    if(partID>.5){
      for(int i=0; i<6; i++){
        vec4 mark = wounds[i];
        if(abs(floor(mark.w/128.)-partID)>.1 || 100.-100.*battle.x > mod(mark.w,128.)+.1) continue;
        vec3 d = p-mark.xyz;
        float slant = (mod(float(i),2.)-.5)*.91;
        float line = abs(d.y + d.x*slant + .004*sin(67.*d.x) + .018*(grain-.48));
        float edge = 1.-smoothstep(.005,.015+fwidth(p.y),line);
        float taper = 1.-smoothstep(.055,.19,length(d));
        float welt = taper*exp(-line*26.);
        diffuseColor.rgb *= 1.-vec3(.21,.58,.48)*welt;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21,.009,.005), edge*taper);
        roughnessFactor = mix(roughnessFactor,.29,edge*taper);
      }
    }
    // The men enter the ring already warm. Sweat gathers first on the raised
    // skin, then breaks up into distinct beads as exertion increases.
    float sweat = (.24+.76*battle.z) * smoothstep(.27,.57,grain + .11*(1.-relief.b));
    roughnessFactor = max(.279, roughnessFactor - .204*sweat);
    diffuseColor.rgb *= 1.0 - .073*sweat;
    // Rivulets remain on the same strip of skin as the chest flexes.
    // Each bead collects, accelerates, and leaves a thin reflective wake.
    float band=atan(p.x,abs(p.z)+.0001)*6.8;
    float seed=fract(sin(floor(band)*24.72+8.13)*412.1);
    float phase=fract(skinTime*(.17+seed*.13)+seed*93.);
    float dropY=fract(p.y*.93+phase*phase+seed*19.1+.5)-.5;
    float side=fract(band)-.25-.45*seed+.063*sin(p.y*18.+seed*24.);
    float bead=smoothstep(.36,.85,battle.z) * smoothstep(.06,.3,phase)
        * (1.-smoothstep(.77,1.,phase)) * smoothstep(.07,.23,abs(p.z));
    vec2 q=vec2(side*7.5,dropY*82.);
    float lens=bead*exp(-dot(q,q));
    float trail=bead*exp(-side*side*218.-abs(dropY)*16.)*step(.0,dropY);
    roughnessFactor=mix(roughnessFactor,.13,max(lens,trail*.51));
    diffuseColor.rgb*=1.-.19*trail;
    normal=normalize(normal+tbn*vec3(q*lens*.52,0.));
    diffuseColor.rgb+=vec3(.36,.32,.28)*bead*exp(-dot(q+vec2(.41,.36),q+vec2(.41,.36))*4.);

  } else {
    if(fabric>.5) {
      diffuseColor.rgb *= mix(vec3(1.),vec3(.89,.8,.71)/max(sampledDiffuseColor.rgb,vec3(.48)),.71);
    }
    // Worn edges keep a warm leather core beneath the darkened grain.
    float bound = smoothstep(.38,.48,abs(fract(vMapUv.x*2.)-.5));
    diffuseColor.rgb*=1.+leather*bound*.37;
    float pits = 1.0 - smoothstep(.31, .52, grain);
    float wear = battle.y * pits;
    diffuseColor.rgb *= 1.0 - .59*wear;
    roughnessFactor += .17*wear;
    if(vMapUv.x<.5 && p.y<-.32 && abs(p.z)<.024 && abs(p.x)<.09){
      float angle = sin(9.1*p.y)*.29+.63;
      float nick = abs(fract(p.y*3.99 + angle*p.x*4.73 + .27*cos(p.y*7.1))-.5);
      float score = (1.-smoothstep(.012,.034,nick))*battle.y*smoothstep(.008,.069,abs(p.x));
      diffuseColor.rgb *= 1.-.64*score;
      roughnessFactor += .21*score;
    }
  }
  soil *= smoothstep(.16,.56,grain);
  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.44,.255,.136),soil);
  roughnessFactor = mix(roughnessFactor,.84,soil);
  metalnessFactor *= 1.0-soil;
`;

// Approximate shallow warm scattering at the terminator and along
// backlit contours. Match the strength to the existing diffuse irradiance.
const scatter = /* glsl */ `
  if (fabric>.5 || leather>.5) {
    float rim=1.-saturate(dot(normal,normalize(vViewPosition)));
    outgoingLight += rim*rim*(.36*fabric+.083*leather)*sqrt(max(totalDiffuse,vec3(0.)));
  }
  #if NUM_DIR_LIGHTS > 0
    if (bareSkin > .5) {
      float nl = dot(normal,directionalLights[0].direction);
      float grazing = 1.0 - saturate(dot(normal,normalize(vViewPosition)));
      float transmission = grazing*grazing * saturate(.63-nl);
      float wrap = max(0., .46-abs(nl));
      vec3 irradiance = min(vec3(1.25), totalDiffuse/max(diffuseColor.rgb,vec3(.015)));
      outgoingLight += irradiance * diffuseColor.rgb * vec3(.53,.246,.139) * (wrap+.85*transmission);
    }
  #endif
`;

// The chipped grooves line up with the actual hammered-in geometry.
// fwidth softens edges as the blade scars become smaller than a pixel.
const shieldResponse = /* glsl */ `
  // Isolate the crimson and indigo fields in the source atlas. Keep the
  // gilded relief, feather inlay and the original bump signal intact.
  vec3 ink = sampledDiffuseColor.rgb;
  bool roundFace = vMapUv.x < .5;
  float field = roundFace ? 1.-smoothstep(.09,.32,ink.g/max(ink.r,.01))
                          : smoothstep(.04,.48,(ink.b-ink.r)/max(ink.b,.01));
  float shade = roundFace ? ink.r*5.4 : ink.b*6.1;
  diffuseColor.rgb = mix(diffuseColor.rgb, enamelDye*min(.94,shade), field);
  vec2 p = restPosition.xy;
  float gouge = 0.;
  float edge = 0.;
  for(int i=0; i<3; i++){
    vec2 q = p - cuts[i].xy;
    float slope = cuts[i].z;
    float grain = sampledDiffuseColor.g;
    float line = abs(q.y + slope*q.x + .003*sin(59.*p.x) + .006*grain);
    float width = max(.001,fwidth(line));
    float visible = step(.01,cuts[i].w)*step(cuts[i].w,gearHits);
    float mark = visible * (1.-smoothstep(.13,.272,abs(q.x)));
    gouge = max(gouge, mark*(1.0-smoothstep(.002,.006+width,line))*(.71+.29*grain));
    edge = max(edge, mark*(1.0-smoothstep(.008,.012+width,line)));
  }
  diffuseColor.rgb *= 1.-.77*edge;
  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.54,.337,.151),gouge);
  metalnessFactor = mix(metalnessFactor,.79,gouge);
  roughnessFactor = mix(roughnessFactor,.39,gouge);
`;

// Existing instance matrices encode lift and side bend. Apply curvature
// below the attachment so the rivet, edging and sewn leather bend together.
const flexTab = /* glsl */ `
  #ifdef USE_INSTANCING
    float down = min(0.,position.y);
    float lift = clamp(instanceMatrix[2].y,-.07,.59);
    transformed.z += down*down*(.187*lift + .43*position.x*instanceMatrix[0].y);
    transformed.x -= down*down*.092*instanceMatrix[0].y;
  #endif
`;

// Project penetrating pleats out of a tapered thigh in bone space.
// A soft margin keeps fine corrugations visible across the contact patch.
// Both the live pose and a replay supply the same bone transforms.
const drape = /* glsl */ `
  #if defined(USE_INSTANCING) || (defined(USE_MORPHTARGETS) && !defined(USE_SKINNING))
    vec3 clothPoint = transformed;
    #ifdef USE_INSTANCING
      clothPoint = (instanceMatrix * vec4(clothPoint,1.)).xyz;
    #endif
    mat4 leg = clothPoint.x < 0. ? leftHip : rightHip;
    vec3 rel = clothPoint-leg[3].xyz;
    float along = clamp(-dot(rel,leg[1].xyz),0.,.98);
    vec3 radial = rel+along*leg[1].xyz;
    // Hang close on the outside of the thigh, leaving more depth for
    // the quadriceps and hamstrings as the leg rises beneath the pleat.
    float r=max(.001,length(radial));
    float front=dot(radial,leg[2].xyz)/r;
    float radius=.26+.017*smoothstep(.09,.39,along)-.063*smoothstep(.61,.97,along)+.038*front*front;
    #ifdef USE_INSTANCING
      radius += .024;
    #else
      radius += .014*smoothstep(-.765,-.53,position.y);
    #endif
    float reach = max(0.,radius-r+.039);
    vec3 offset = radial * (reach*reach/(reach+.031)/r)*smoothstep(.15,.335,-clothPoint.y);
    #ifdef USE_INSTANCING
      offset=transpose(mat3(instanceMatrix))*offset;
    #endif
    transformed+=offset;
  #endif
`;

function conditionedMaterial(source, state, shield) {
  const material = source.clone();
  material.envMapIntensity = shield ? 1.17 : 1.09;
  material.customProgramCacheKey = () => (shield ? "chasedShield" : "arenaSurface");
  material.onBeforeCompile = (shader) => {
    shader.uniforms.skinTime = state.age;
    shader.uniforms.battle = { value: state.wear };
    if (shield) {
      shader.uniforms.enamelDye = { value: state.enamelDye };
      shader.uniforms.cuts = { value: state.cuts };
      shader.uniforms.gearHits = state.hits;
      shader.fragmentShader = "uniform vec3 enamelDye; uniform vec4 cuts[3];\nuniform float gearHits;\n" + shader.fragmentShader;
    } else {
      shader.uniforms.wounds = { value: state.marks };
      shader.uniforms.worldToChest = state.worldToChest;
      shader.uniforms.leftHip = state.leftHip;
      shader.uniforms.rightHip = state.rightHip;
      shader.uniforms.threadColor = threadColor;
      shader.uniforms.threadRelief = threadRelief;
      shader.vertexShader =
        "varying float partID; attribute float skinPart; uniform mat4 worldToChest, leftHip, rightHip; attribute vec2 threadUV; varying vec2 vThreadUV;\n" +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>
          partID=0.;
          #ifdef USE_SKINNING
            partID=skinPart;
          #endif
          vThreadUV = threadUV/2048.;
          #ifdef USE_INSTANCING
            vThreadUV += vec2(.616,.352)*float(gl_InstanceID);
          #endif
        `,
        );
      shader.fragmentShader =
        "varying float partID; uniform vec4 wounds[6]; varying vec2 vThreadUV; uniform sampler2D threadColor; uniform sampler2D threadRelief;\n" +
        shader.fragmentShader;
    }
    shader.vertexShader =
      "varying vec4 restPosition;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + flexTab).replace(
        "#include <project_vertex>",
        `${shield ? "" : drape}\n       #include <project_vertex>
       vec4 located = vec4(transformed,1.);
       #ifdef USE_INSTANCING
         located = instanceMatrix * located;
       #endif
       vec4 skinWorld = modelMatrix*located;
       restPosition = vec4(position, skinWorld.y);
       #if defined(USE_SKINNING) && !defined(FLAT_SHADED)
         // Share the pectoral to deltoid transition in posed chest space.
         // The shoulder and chest have separate bind poses and move independently.
         if(uv.x<.5 && uv.y>.5) {
           vec3 q = (worldToChest*skinWorld).xyz;
           float x=abs(q.x);
           float blend = smoothstep(.31,.445,x)*(1.-smoothstep(.54,.704,x))
             *smoothstep(.59,.76,q.y)*(1.-smoothstep(.973,1.072,q.y))
             *smoothstep(.047,.163,abs(q.z));
           vec3 grad=vec3(sign(q.x)*(.28+max(0.,x-.44)*1.95),(q.y-.796)*3.89,q.z*5.08);
           vec3 sharedNormal=mat3(viewMatrix)*transpose(mat3(worldToChest))*grad;
           vNormal=normalize(mix(vNormal,normalize(sharedNormal),blend*.92));
         }
       #endif`,
      );
    shader.fragmentShader =
      "varying vec4 restPosition;\nuniform vec4 battle; uniform float skinTime;\n" +
      shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\n" + (shield ? shieldResponse : surfaceResponse),
        )
        .replace("#include <opaque_fragment>", (shield ? "" : scatter) + "\n#include <opaque_fragment>");
  };
  return material;
}

// Author each corrective once, including its normal field. Only the weight
// changes during combat. The same mesh therefore casts a matching shadow.
function shape(mesh, modify, permanent = false) {
  const geo = mesh.geometry;
  const { position, normal } = geo.attributes;
  const target = permanent ? position : position.clone();
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    modify(point.fromBufferAttribute(position, i));
    target.setXYZ(i, point.x, point.y, point.z);
  }
  if (permanent) {
    geo.computeVertexNormals();
    return;
  }
  const normals = normal.clone();
  geo.setAttribute("position", target);
  geo.setAttribute("normal", normals);
  geo.computeVertexNormals();
  geo.setAttribute("position", position);
  geo.setAttribute("normal", normal);
  for (let i = 0; i < position.array.length; i++) {
    target.array[i] -= position.array[i];
    normals.array[i] -= normal.array[i];
  }
  geo.morphTargetsRelative = true;
  (geo.morphAttributes.position ??= []).push(target);
  (geo.morphAttributes.normal ??= []).push(normals);
  mesh.updateMorphTargets();
}

// Bake the larger colour variation in bind space. The cephalic vein follows
// the sculpted ridge, with cooler crossings at the chest and inner knee.
// Zero extra texture reads or per-frame skin updates are needed here.
function pigmentation(mesh, build) {
  const { position, color, uv } = mesh.geometry.attributes;
  const arm = mesh.name.endsWith("Shoulder"),
    leg = mesh.name.endsWith("Thigh");
  const side = mesh.name === "shieldShoulder" || mesh.name === "leftThigh" ? -1 : 1;
  for (let i = 0; i < position.count; i++) {
    if (uv.getX(i) > 0.5 || uv.getY(i) < 0.5) continue;
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const sun =
      0.039 * Math.sin(x * 11 - y * 7 + build) * Math.cos(17 * z + y * 5) +
      0.026 * Math.sin(x * 23 + z * 13) * Math.cos(y * 28 + x * 17);
    let vessel, flush;
    if (arm) {
      const vein = (side * x) / 0.209 - 0.39 - 0.112 * Math.cos(17 * y) - 0.21 * y + 0.034 * Math.sin(40 * y);
      vessel = bell(vein / 0.087) * bell((y + 0.293) / 0.198);
      flush = 0.19 * bell((y + 0.785) / 0.158) + 0.12 * bell((y + 0.042) / 0.181);
    } else if (leg) {
      const vein = side * x + 0.145 + 0.019 * Math.cos(11 * y) + 0.005 * Math.sin(43 * y);
      vessel = 0.65 * bell(vein / 0.018) * bell((y + 0.983) / 0.192);
      flush = 0.18 * bell((y + 1.25) / 0.14);
    } else {
      const vein = y - 0.871 + 0.51 * (Math.abs(x) - 0.322) + 0.009 * Math.sin(x * 32 + build);
      vessel = 0.69 * bell(vein / 0.017) * bell((Math.abs(x) - 0.368) / 0.104);
      flush = 0.114 * bell((y - 0.751) / 0.208);
    }
    vessel *= smooth(z, 0.014, 0.135);
    color.setXYZ(
      i,
      color.getX(i) * (1 + sun + 0.14 * flush - 0.173 * vessel),
      color.getY(i) * (1 - sun * 0.25 - 0.41 * flush - 0.028 * vessel),
      color.getZ(i) * (1 - sun * 0.51 - 0.31 * flush + 0.068 * vessel),
    );
  }
}

function conditionTorso(mesh, build) {
  // Alter girth in the same bind space as the fitted leather harness.
  // The narrow band at the waist and the neck attachments stay put.
  shape(
    mesh,
    (p) => {
      const depth = bell((p.y - 0.604) / 0.389);
      p.x *= 1 + build * (0.036 * depth + 0.026 * bell((p.y - 0.194) / 0.21));
      p.z *= 1 + 0.063 * build * depth;
    },
    true,
  );
  shape(mesh, (p) => {
    const ribs = bell((p.y - 0.587) / 0.34);
    const front = smooth(p.z, -0.075, 0.24);
    p.z += ribs * (0.034 * front - 0.005);
    p.x *= 1 + 0.025 * ribs;
    p.y += 0.027 * ribs * front;
  });
  // The pectoral fans lift toward each humerus independently. The harness
  // and its stitching share the deformation to keep contact through a guard.
  for (const side of [-1, 1]) {
    shape(mesh, (p) => {
      const attach = smooth(side * p.x, 0.064, 0.47);
      const lift = attach * bell((p.y - 0.802) / 0.208);
      const clavicle = bell((p.y - 0.979 + 0.21 * Math.abs(p.x)) / 0.072);
      p.x += side * 0.026 * lift;
      p.y += 0.061 * lift;
      p.z += lift * (0.026 * clavicle + 0.042) * smooth(p.z, -0.05, 0.11);
    });
  }
}

function conditionArm(mesh, build) {
  shape(
    mesh,
    (p) => {
      const mass =
        0.044 * bell((p.y + 0.27) / 0.33) +
        build * (0.032 * bell((p.y + 0.436) / 0.24) + 0.021 * bell((p.y + 0.063) / 0.149));
      p.x *= 1 + mass;
      p.z *= 1 + mass;
    },
    true,
  );
  shape(mesh, (p) => {
    const elbow = bell((p.y + 0.785) / 0.115);
    const flex = bell((p.y + 0.387) / 0.171);
    const insertion = bell((p.y + 0.612) / 0.092);
    const vein = bell((p.x - 0.071 - 0.025 * Math.sin(19 * p.y)) / 0.019) * flex;
    const facing = smooth(p.z, -0.06, 0.135);
    p.x *= 1 + 0.038 * flex + 0.043 * elbow - 0.031 * insertion;
    p.z += facing * (0.026 * flex - 0.012 * insertion + 0.003 * vein) + p.z * (0.063 * elbow + 0.03 * flex);
    // Flexor bunching above a folding elbow, with the displaced volume
    // moving outward at the sides rather than through the forearm.
    const fold = bell((p.y + 0.724) / 0.056) * facing;
    p.y += 0.029 * flex * facing + 0.014 * fold;
    p.z -= 0.024 * fold;
    p.x *= 1 + 0.065 * fold;
  });
  shape(mesh, (p) => {
    const shoulder = bell((p.y + 0.106) / 0.149);
    const tendon = bell((Math.abs(p.x) - 0.153 + 0.06 * p.y) / 0.041);
    p.y += 0.018 * shoulder;
    p.z *= 1 + shoulder * (0.054 - 0.038 * tendon);
    p.x *= 1 + 0.029 * shoulder;
  });
}

function conditionLeg(mesh) {
  // Muscle loading and joint flexion are independent. A lifted foot can
  // have a bent knee without the tension of the planted support leg.
  shape(mesh, (p) => {
    const quad = bell((p.y + 0.823) / 0.221);
    const front = smooth(p.z, 0.015, 0.173);
    const tendon = bell((Math.abs(p.x) - 0.083) / 0.035);
    p.x *= 1 + 0.026 * quad;
    p.y += front * quad * 0.019;
    p.z += front * 0.018 * quad * (1 - 0.78 * tendon);
    p.z -= 0.009 * bell((p.y + 1.74) / 0.176) * smooth(-p.z, 0.045, 0.208);
  });
  shape(mesh, (p) => {
    const joint = bell((p.y + 1.27) / 0.147);
    const front = smooth(p.z, 0.015, 0.187);
    const cap = joint * front * bell(p.x / 0.097);
    // The patella rides in front of the hinge. Compensate for the loss
    // of depth from blended bone rotations, tapering into the tendon.
    p.x *= 1 - 0.039 * joint;
    p.z += 0.022 * cap - 0.006 * joint * front;
    p.y -= 0.021 * cap;
    const hollow = bell((p.y + 1.31) / 0.108) * smooth(-p.z, 0.012, 0.136);
    p.z += 0.021 * hollow;
    p.x *= 1 + 0.056 * hollow;
  });
}

function loadLeg(mesh, leg, effort, dt) {
  const flex = bend(leg.knee);
  const weights = mesh.morphTargetInfluences;
  const support = 1 - smooth(leg.lift, 0.002, 0.087);
  const force = support * clamp(0.14 + 1.48 * flex + 0.45 * effort);
  weights[0] += (force - weights[0]) * (1 - Math.exp(-dt * 19));
  weights[1] = smooth(flex, 0.016, 0.35);
}

// Only change the vertex buffer on an impact, round reset or replay crossing.
// Store just one rest depth per vertex.
function dentShield(state, count) {
  if (state.present === count) return;
  const geo = state.board.geometry;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let z = state.depth[i];
    for (let j = 0; j < count; j++) {
      const cut = state.cuts[j];
      const dx = pos.getX(i) - cut.x;
      const dy = pos.getY(i) - cut.y + cut.z * dx;
      if (Math.abs(dx) < 0.32 && Math.abs(dy) < 0.138) z -= 0.021 * bell(dx / 0.174) * bell(dy / 0.046);
    }
    // Multiple strikes can land on the same spot. Keep a skin of wood
    // intact above the fixed leather backing, 0.033 units below the face.
    pos.setZ(i, Math.max(state.depth[i] - 0.026, z));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  state.present = count;
}

export function prepareCondition(root, surface, paint, { isOpenAI, cloth }) {
  const state = {
    age: { value: 0 },
    worldToChest: { value: new THREE.Matrix4() },
    leftHip: { value: new THREE.Matrix4() },
    rightHip: { value: new THREE.Matrix4() },
    wear: new THREE.Vector4(),
    build: isOpenAI ? 1 : -1,
    enamelDye: new THREE.Color(cloth[0]),
    hits: { value: 0 },
    present: 0,
    marks: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)),
    markIndex: 0,
    cuts: Array.from({ length: 3 }, () => new THREE.Vector4(0, 0, 0, 0)),
  };
  const pelvisInverse = new THREE.Matrix4();
  const leftHip = root.getObjectByName("leftLeg"),
    rightHip = root.getObjectByName("rightLeg");
  const body = conditionedMaterial(surface, state, false);
  const enamel = conditionedMaterial(paint, state, true);
  root.traverse((o) => {
    if (o.material === paint) {
      o.material = enamel;
      state.board = o;
      const pos = o.geometry.attributes.position;
      state.depth = Float32Array.from({ length: pos.count }, (_, i) => pos.getZ(i));
    } else if (o.material === surface) {
      o.material = body;
      if (o.isSkinnedMesh) {
        pigmentation(o, state.build);
        const id = skinParts.indexOf(o.name) + 1;
        o.geometry.setAttribute(
          "skinPart",
          new THREE.BufferAttribute(new Uint8Array(o.geometry.attributes.position.count).fill(id), 1),
        );
      }
      if (o.name === "tunic" || o.name.startsWith("pteruges_")) {
        const selectDetail = o.onBeforeRender;
        o.onBeforeRender = (renderer, scene, camera) => {
          selectDetail.call(o, renderer, scene, camera);
          pelvisInverse.copy(o.parent.matrixWorld).invert();
          state.leftHip.value.multiplyMatrices(pelvisInverse, leftHip.matrixWorld);
          state.rightHip.value.multiplyMatrices(pelvisInverse, rightHip.matrixWorld);
        };
      }
      if (o.name === "trunk" || o.name.endsWith("Shoulder")) {
        const selectDetail = o.onBeforeRender;
        o.onBeforeRender = (renderer, scene, camera) => {
          selectDetail.call(o, renderer, scene, camera);
          state.worldToChest.value.copy(state.trunk.parent.matrixWorld).invert();
        };
      }
      if (o.name === "trunk") {
        state.trunk = o;
        conditionTorso(o, state.build);
      } else if (o.name.endsWith("Shoulder")) {
        state[o.name] = o;
        conditionArm(o, state.build);
      } else if (o.name.endsWith("Thigh")) {
        state[o.name] = o;
        conditionLeg(o);
      }
    }
  });
  conditions.set(root, state);
}

function bend(joint) {
  // For the neutral axis 0,-1,0 this equals sin²(half the bend angle),
  // independent of local twist about the limb.
  const q = joint.quaternion;
  return q.x * q.x + q.z * q.z;
}

function strain(mesh, joint, effort, dt) {
  const weights = mesh.morphTargetInfluences;
  const drive = clamp(bend(joint) * 1.19 + 0.46 * effort);
  const response = 1 - Math.exp(-dt * 21);
  weights[0] += (drive - weights[0]) * response;
  if (weights.length > 1) {
    const raised = clamp(1.14 * bend(mesh.parent) + 0.55 * effort);
    weights[1] += (raised - weights[1]) * response;
  }
}

// Replay captures the corrective shapes. Surface changes are reconstructed
// directly from that frame's health, impact count and duel clock.
export function updateCondition(player, dt, elapsed, timeSinceStart = 0, replaying = false) {
  const f = player.fighter;
  const state = conditions.get(f.poseRoot);
  const injury = clamp(1 - player.health / 100);
  const hits = player.gearHits ?? 0;
  if (
    !replaying &&
    (f.motion !== state.motion || timeSinceStart < state.roundTime || hits < state.hitCount)
  ) {
    for (const cut of state.cuts) cut.w = 0;
    for (const mark of state.marks) mark.w = 0;
    state.markIndex = 0;
    for (const name of skinParts) state[name].morphTargetInfluences.fill(0);
    dentShield(state, 0);
  }
  if (!replaying) {
    state.motion = f.motion;
    state.roundTime = timeSinceStart;
    state.hitCount = hits;
  }
  state.hits.value = hits;
  let count = 0;
  for (const cut of state.cuts) if (cut.w && cut.w <= hits) count++;
  dentShield(state, count);
  const wear = clamp(hits / 5);
  const effort = 1 - (player.stamina ?? 100) / 100;
  const exertion = clamp(timeSinceStart / 65 + injury * 0.46 + wear * 0.21 + effort * 0.56);
  const dust = clamp(timeSinceStart / 90 + 0.41 * injury + 0.25 * wear + 0.12 * effort);
  state.age.value = timeSinceStart + state.build * 2.12;
  state.wear.set(injury, wear, exertion, dust);
  if (replaying) return;
  const strike = clamp((f.motion.drive ?? 0) + 0.53 * (f.motion.load ?? 0));
  const impact = clamp(player.hurtTimer * 2.3);
  const moving = clamp(Math.hypot(player.velocityX, player.velocityZ) * 0.36);
  const brace = f.motion.block;
  const grip = (player.grip ?? 100) / 100;
  const breath = clamp(0.5 + 0.5 * (f.motion.breath ?? Math.sin(elapsed * 2.92 + state.build)));
  const chest = state.trunk.morphTargetInfluences;
  chest[0] = player.ko ? 0 : breath * (0.46 + 0.45 * exertion) + 0.19 * brace - 0.53 * impact;
  strain(
    state.swordShoulder,
    f.swordElbow,
    strike * (0.75 + 0.25 * grip) + 0.25 * impact + 0.24 * (1 - grip),
    dt,
  );
  strain(state.shieldShoulder, f.shieldElbow, brace + 0.26 * impact, dt);
  loadLeg(state.leftThigh, f.footwork.pair[0], moving + 0.36 * brace, dt);
  loadLeg(state.rightThigh, f.footwork.pair[1], moving + 0.41 * strike, dt);
  chest[1] = state.shieldShoulder.morphTargetInfluences[1];
  chest[2] = state.swordShoulder.morphTargetInfluences[1];
}
