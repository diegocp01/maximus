import * as THREE from "three";

const LEAN = 1,
  FLINCH = 2,
  CLAP = 3,
  HAIL = 4,
  BOTH = 5,
  PUMP = 6,
  GLANCE = 7;
const width = 128;

// One random stream per seat. Culling a sector or changing the camera can't
// change what a neighbor decides, and the simulation never draws game RNG.
export function createAudienceMotion(people) {
  const count = people.length;
  const stream = new Uint32Array(count);
  const random = (i) => {
    let x = stream[i];
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    stream[i] = x;
    return stream[i] / 4294967296;
  };
  const energy = new Float32Array(count),
    favorite = new Int8Array(count);
  const ready = new Float32Array(count),
    idle = new Float32Array(count);
  const height = Math.ceil(count / width);
  // Pack start, reciprocal duration, signed action (active arm) and
  // amplitude (+2 for standing up). One upload for every sector and LOD.
  const poses = new Float32Array(width * height * 4);
  const texture = new THREE.DataTexture(poses, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;

  function schedule(i, start, action, intensity) {
    const spirited = energy[i];
    const duration = (action === FLINCH ? 0.55 : action === CLAP ? 1.6 : 1.05) * (1 + random(i) * 0.94);
    const rise = action >= CLAP && action <= PUMP && random(i) < intensity * (0.14 + 0.64 * spirited);
    const k = i * 4;
    poses[k] = start;
    poses[k + 1] = 1 / duration;
    poses[k + 2] = random(i) < 0.5 ? -action : action;
    poses[k + 3] = (favorite[i] > 0 ? 4 : 0) + (0.78 + 0.22 * random(i)) * intensity + (rise ? 2 : 0);
    ready[i] = start + duration + 0.15 + random(i) * (0.98 - 0.69 * spirited);
    idle[i] = ready[i] + 0.6 + random(i) * (6 - 4 * spirited);
  }

  function spontaneous(i, now, boost) {
    const r = random(i);
    const loud = random(i) < energy[i] * (boost ? 0.98 : 0.48);
    const action = loud ? (r < 0.46 ? CLAP : r < 0.74 ? HAIL : PUMP) : r < 0.64 ? LEAN : GLANCE;
    schedule(i, now, action, loud ? 0.79 + 0.2 * random(i) : 0.55 + 0.42 * random(i));
  }

  for (let i = 0; i < count; i++) {
    stream[i] = Math.imul(i + 1, 0x9e3779b1);
    energy[i] = random(i);
    favorite[i] = random(i) < 0.5 ? -1 : 1;
    poses[4 * i + 3] = favorite[i] > 0 ? 4 : 0;
    if (random(i) < 0.34) spontaneous(i, -random(i) * 1.5, false);
    else idle[i] = 0.1 + 5 * random(i);
  }

  // Separate the standing ovation from normal gestures so that even
  // spectators in mid-clap or resting take part without snapping to a pose.
  const ovation = new THREE.Vector2(-1, -1);
  const champion = { value: 0 };
  let lastEvent = 0,
    nextTick = 0,
    wasBoosted = false;
  function update(now, state) {
    const hit = state.crowdReaction;
    const boost = state.spectacleLevel > 1.3;
    const contact = hit.serial !== lastEvent;
    const rally = boost && !wasBoosted;
    const event = contact || rally;
    wasBoosted = boost;
    lastEvent = hit.serial;
    if (state.isOver) {
      champion.value = state.winnerId === "p1" ? 1 : -1;
      if (ovation.x < 0 || ovation.y >= 0) ovation.set(now, -1);
      return;
    }
    // Re-stagger the idle clocks after a replay or a sleeping tab.
    if (now - nextTick > 0.5 || (ovation.x >= 0 && ovation.y < 0)) {
      for (let i = 0; i < count; i++) if (idle[i] <= now) idle[i] = now + random(i) * 5;
    }
    if (ovation.x >= 0) {
      if (ovation.y < 0) ovation.y = now;
      if (now - ovation.y > 1.6) ovation.set(-1, -1);
    }
    if (!event && now < nextTick) return;
    const struck = hit.struck === "p1" ? 1 : -1;
    nextTick = now + 0.125;
    let changed = false;
    for (let i = 0; i < count; i++) {
      // Even a second impact can't interrupt a gesture or its recovery.
      if (now < ready[i]) continue;
      const spirit = energy[i];
      const chance = rally
        ? 0.36 + 0.52 * spirit
        : (0.17 + 0.52 * spirit) * hit.strength + (boost ? 0.17 : 0);
      if (event && random(i) < chance) {
        // Winning a block or turning a blade rewards the defender's section.
        const favored = hit.kind === "body" ? -struck : struck;
        const opposed = contact && hit.struck && favorite[i] !== favored;
        const r = random(i);
        let action;
        if (opposed) action = r < 0.53 ? FLINCH : r < 0.87 ? LEAN : GLANCE;
        else if (r < 0.34 * (1 - spirit)) action = LEAN;
        else if (r < 0.48) action = CLAP;
        else if (r < 0.66) action = HAIL;
        else if (r < 0.84) action = PUMP;
        else action = BOTH;
        const delay = 0.08 + 0.009 * people[i].y + random(i) ** 2 * (1.05 - 0.43 * spirit);
        schedule(i, now + delay, action, rally ? 1 : 0.72 + 0.28 * hit.strength);
        changed = true;
      } else if (now >= idle[i]) {
        spontaneous(i, now + random(i) * 0.13, boost);
        changed = true;
      }
    }
    if (changed) texture.needsUpdate = true;
  }
  return { texture, ovation, champion, update };
}

// Only interpolate the selected gesture each frame. The same seat index
// drives the combat mesh, detailed joints, and their sun shadow.
export const audiencePose = /* glsl */ `
  uniform sampler2D gestures;
  uniform vec2 ovation;
  uniform float champion;
  uniform float time;
  attribute float seatId;
  float phase,pulse,sit,excited,lean,clap,beat,glance;
  vec2 arms;
  void pose(float seed, float energy){
    int id=int(seatId);
    vec4 cue=texelFetch(gestures,ivec2(id%${width},id/${width}),0);
    float loyalty=step(4.,cue.w)*2.-1.;
    cue.w=mod(cue.w,4.);
    float age=(time-cue.x)*cue.y;
    float effort=smoothstep(0.,.21,age)*(1.-smoothstep(.62,1.,age));
    float amount=effort*mod(cue.w,2.);
    int action=int(abs(cue.z));
    phase=seed*74.+time*(1.22+energy*1.44);
    pulse=sin(phase);
    beat=sin((time-cue.x)*(11.+9.*fract(seed*27.))+seed*37.);
    float rise=step(2.,cue.w)*smoothstep(0.,.29,age)*(1.-smoothstep(.63,1.,age));
    sit=smoothstep(.21,.63,fract(seed*31.447))*(1.-rise);
    glance=action==${GLANCE} ? sign(cue.z)*amount : 0.;
    clap=action==${CLAP} ? effort : 0.;
    excited=action>=${CLAP} && action<=${PUMP} ? amount : 0.;
    lean=action==${LEAN} ? .235*amount : action==${FLINCH} ? -.24*amount : -.081*excited;
    float lift=action==${PUMP} ? amount*(.83+.17*sin((time-cue.x)*(7.+4.*energy))) :
               action==${HAIL} || action==${BOTH} ? amount : 0.;
    float other=action==${BOTH} ? lift*(.93+.07*pulse) : 0.;
    arms=cue.z<0. ? vec2(lift,other) : vec2(other,lift);

    if(ovation.x>=0.){
      // One shared result, separate recognition delays, tempos and gestures.
      float style=fract(seed*83.7+ovation.x*.71);
      float wait=.09+.84*pow(fract(seed*57.31+ovation.x*.33),1.55);
      float disappointed=step(loyalty*champion,0.);
      float t=time-ovation.x-wait-disappointed*(.28+.35*energy);
      style*=1.-.42*disappointed;
      float stand=smoothstep(0.,.34+.36*energy,t);
      float cheer=smoothstep(.08,.46+.43*energy,t);
      if(ovation.y>=0.){
        float end=time-ovation.y-.73*fract(seed*39.);
        stand*=1.-smoothstep(.09,.83,end);
        cheer*=1.-smoothstep(0.,.61,end);
      }
      sit*=1.-stand;
      lean=mix(lean,-.068+.035*pulse,stand);
      glance*=1.-stand;
      excited=mix(excited,.96-.55*disappointed,cheer);
      clap=mix(clap,style<.62 ? 1.-.24*disappointed : 0.,cheer);
      float pump=.88+.12*sin(t*(5.+energy*5.)+phase*.35);
      vec2 salute=style>.83 ? vec2(pump,.86+.14*pulse) :
                   style>.62 ? (energy<.5 ? vec2(pump,0.) : vec2(0.,pump)) : vec2(0.);
      arms=mix(arms,salute,cheer);
    }
  }
`;
