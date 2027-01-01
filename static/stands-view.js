import * as THREE from "three";
import { galleryLight, shadowSample } from "./gallery-light.js";
import { threadColor } from "./fighter-condition.js";
import { audiencePose } from "./audience-motion.js";
import { citizen } from "./citizen.js";

// One rig shared by all levels of detail. +Z points toward the sand. The
// rotations pivot around each elbow first, then its shoulder, finally hips.
// A given seat always uses the same motion, even across camera cuts.
const vertexShader = /* glsl */ `
  attribute float joint, fabric;
  attribute vec3 irradiance,portrait;
  uniform vec2 targetX;
  ${audiencePose}
  varying vec3 lit,point,direction,skinLight,face;
  varying vec4 surface;
  varying float distanceFog;
  mat2 turn(float a) { float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
  void main(){
    vec3 seat=instanceMatrix[3].xyz;
    float seed=fract(52.982*fract(.06711*seat.x + .00584*seat.z + seat.y*.243));
    float energy=fract(seed*53.431);
    pose(seed,energy);
    vec3 p=position,n=normal;
    // Keep feet and shoulder pivots aligned, vary waist, jaw and locks.
    float build=fract(seed*89.);
    if(joint==0.){
      float mid=smoothstep(.59,.97,p.y)*(1.-smoothstep(1.11,1.42,p.y));
      p.xz*=1.+mid*(build-.4)*.26;
    }
    if(abs(joint)==3.){
      vec3 pivot=vec3(0.,1.49,.012);
      p.x*=.93+.14*fract(seed*157.);
      p.y+=.025*fract(seed*137.)*smoothstep(1.46,1.69,p.y);
      if(fabric<-.5){
        float trim=smoothstep(1.60,1.68,position.y);
        p.y+=trim*((fract(seed*64.)-.5)*.039+.004*sin(p.x*346.+seed*20.));
        p.xz*=1.+trim*(build-.56)*.12;
      }
      mat2 tilt=turn(-.012+seat.y*.02-.14*excited+.047*pulse+.42*lean);
      mat2 yaw=turn(.74*glance+.16*sin(phase*.67)-dot(targetX,instanceMatrix[0].xz)*.031);
      p-=pivot;
      p.yz=tilt*p.yz; p.xz=yaw*p.xz; p+=pivot;
      n.yz=tilt*n.yz;n.xz=yaw*n.xz;
    }else if(joint!=0.){
      float side=sign(joint);
      float arm=side<0. ? arms.x : arms.y;
      float rest=(1.-arm)*smoothstep(.17,.81,fract(seed*143.23+side*.106));
      float leanIn=sit*(1.-arm);
      float palm=rest*(.5+.36*side*sin(phase*.76));
      float lift=mix(-.01+.28*leanIn+.27*palm+arm*(2.38+.18*sin(phase*2.2+side)),.53,clap);
      vec3 elbow=vec3(.228*side,1.08,.028);
      vec3 shoulder=vec3(.205*side,1.39,0.);
      if(abs(joint)>1.5){
        mat2 bend=turn(-mix(.16+.81*palm+arm*(.62-.13*side*pulse),1.33,clap));
        mat2 inward=turn(side*mix(.48*rest+.18*leanIn,.32+beat*.18,clap));
        p-=elbow;p.yz=bend*p.yz;p.xz=inward*p.xz;p+=elbow;
        n.yz=bend*n.yz;n.xz=inward*n.xz;
      }
      mat2 swing=turn(-lift);
      mat2 outward=turn(side*(mix(.05+.17*arm+.045*sin(phase+side),-.05,clap)));
      p-=shoulder;
      p.xy=outward*p.xy;p.yz=swing*p.yz;p+=shoulder;
      n.xy=outward*n.xy;n.yz=swing*n.yz;
    }
    float upper=joint==0.? smoothstep(.62,1.12,p.y) : 1.;
    mat2 tip=turn((.027+lean+.041*pulse+.092*build*sit)*upper);
    p.y-=.87;
    p.yz=tip*p.yz; n.yz=tip*n.yz;
    p.y+=.87;
    p.z+=.09*(1.-excited)*upper;
    p.x+=upper*(.022+.024*excited)*sin(phase*.85);
    // Rotate the seated lap between the knee and the back of the tread,
    // fixing the feet. A few people stay on their feet during quiet play.
    float lap=joint==0. ? smoothstep(.37,.94,position.y):1.;
    if(joint==0.)p.y+=.8*position.z*sit*(smoothstep(.37,.53,position.y)-smoothstep(.7,.93,position.y));
    p.y-=lap*(.315*sit+.036*(1.-excited));
    p.z+=sit*(.13*smoothstep(0.,.46,position.y)-.32*lap);
    p.y+=upper*.023*pulse*(.17+excited);
    vec3 world=(instanceMatrix*vec4(p,1.)).xyz;
    vec3 N=normalize(mat3(instanceMatrix)*n);
    float sun=dot(N,vec3(-.53,.66,-.53));
    float up=max(.0,N.y);
    vec3 accent=mix(vec3(.118,.039,.018),vec3(.43,.28,.106),fract(seed*3.6));
    accent=mix(accent,instanceColor,.29+.38*fract(seed*8.13));
    vec3 dye=fabric<.5 ? vec3(.53+.48*fract(seed*29.46)) : fabric<1.5 ? instanceColor:accent;
    point=world;
    direction=N;
    surface=vec4(position,fabric);
    float high=smoothstep(.26,1.67,p.y);
    dye=mix(dye,vec3(dot(dye,vec3(.26,.61,.13))),.24*step(.5,fabric));
    vec3 bounce=clamp(irradiance,vec3(.27),vec3(1.75));
    vec3 lighting=(.31+.73*bounce)*vec3(.82,.77,.72)*(.63+.6*up)
      +vec3(1.,.82,.56)*max(0.,sun)*(.37+.87*bounce.r);
    float ao=.24+.61*high;
    lit=color*dye*lighting*ao;
    face=portrait;
    skinLight=lighting*ao*dye;
    lit*=.87+.13*smoothstep(.95,1.2,p.y);
    if(fabric<-.5) {
      float tint=fract(seed*76.14);
      vec3 locks=mix(vec3(.016,.009,.006),vec3(.173,.079,.042),tint*tint);
      locks=mix(locks,vec3(.265,.223,.172),smoothstep(.77,.97,tint));
      lit=mix(color,locks,.85)*lighting*ao;
    }
    float rim=pow(1.-abs(dot(normalize(cameraPosition-world),N)),3.);
    lit+=vec3(.19,.132,.085)*max(.0,sun)*rim*high;
    vec4 eye=viewMatrix*vec4(world,1.);
    distanceFog=smoothstep(3.,63.,-eye.z);
    gl_Position=projectionMatrix*eye;
  }`;

const fragmentShader = /* glsl */ `
  varying vec3 lit,point,direction,skinLight,face;
  varying vec4 surface;
  varying float distanceFog;
  uniform sampler2D threadColor,portraits;
  ${shadowSample}
  void main(){
    vec3 result=lit;
    if(nearStands){
      vec3 n=normalize(direction);
      vec2 uv=vec2(surface.x*.92+surface.z*.49,surface.y+.43*surface.z)*1.72;
      vec2 dx=dFdx(uv),dy=dFdy(uv);
      float cloth=smoothstep(.26,.7,surface.w);
      vec2 loc=(vec2(step(.4,cloth),0.)+clamp(fract(uv),.018,.982))*.5;
      vec3 grain=textureGrad(threadColor,loc,dx*.5,dy*.5).rgb;
      float thread=sin(surface.x*97.+sin(surface.y*13.+surface.z*31.)*1.2);
      float fold=sin(surface.y*41.+surface.x*23.+surface.z*13.+thread*.2);
      result*=clamp(1.+(grain-.5)*3.6+cloth*(.084*thread+.098*fold),.42,1.8);
      vec3 complexion=texture2D(portraits,face.xy).rgb;
      result=mix(result,complexion*skinLight,.88*face.z);
      if(surface.w<-.5){
        float lock=sin(surface.x*493.+surface.y*173.+surface.z*248.);
        result*=.94+.22*lock;
      }
      result*=sunlightAt(point,n);
    }
    gl_FragColor=vec4(mix(result,vec3(.30,.255,.215),.27*distanceFog),1.);
  }`;

export function standsView(group, people, motionUniforms, detailed, lights, tiers, portraits, stats, targetX) {
  const mat = new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: { ...motionUniforms, targetX, threadColor, portraits: { value: portraits } },
    vertexShader,
    fragmentShader,
  });
  const hall = new THREE.Scene();
  const shadows = galleryLight(hall, mat, tiers, detailed);
  hall.name = "Stands detail";
  group.add(hall);
  const batches = [];
  for (let variant = 0; variant < 6; variant++) {
    const capacity = people.filter((person) => person.variant === variant).length;
    for (let lod = 0; lod < 3; lod++) {
      const geo = citizen(variant, lod);
      geo.setAttribute(
        "seatId",
        new THREE.InstancedBufferAttribute(new Uint16Array(capacity), 1).setUsage(THREE.DynamicDrawUsage),
      );
      geo.setAttribute(
        "irradiance",
        new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage),
      );
      const mesh = new THREE.InstancedMesh(geo, mat, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.name = "Spectators " + variant + " · " + lod;
      mesh.frustumCulled = false;
      hall.add(mesh);
      batches.push({ mesh, lod, ids: new Int32Array(capacity).fill(-1), dirty: false });
    }
  }
  const dummy = new THREE.Object3D();
  people.forEach((person, id) => {
    dummy.position.set(person.x, person.y, person.z);
    dummy.rotation.y = person.yaw;
    dummy.scale.set(person.width, person.scale, person.width);
    dummy.updateMatrix();
    person.pose = dummy.matrix.clone();
    person.center = new THREE.Vector3(person.x, person.y + 0.97, person.z);
    person.tint = new THREE.Color(person.dye);
    person.id = id;
    person.lod = 0;
  });
  const vp = new THREE.Matrix4(),
    frustum = new THREE.Frustum(),
    bounds = new THREE.Sphere();
  bounds.radius = 1.39;
  // Compact the visible instances before Three.js builds its render list.
  // Only changed batches upload data. No frame allocates per-person objects.
  const render = (renderer, camera) => {
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp);
    for (const { mesh } of batches) mesh.count = 0;
    const scale = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.8;
    stats.visible = stats.triangles = 0;
    stats.lod.fill(0);
    for (const person of people) {
      bounds.center = person.center;
      if (!frustum.intersectsSphere(bounds)) continue;
      const pixels = (scale * person.scale) / camera.position.distanceTo(person.center);
      const mid = detailed ? 50 : 76;
      const near = detailed ? 207 : 315;
      const lod =
        pixels > (person.lod === 2 ? near - 18 : near) ? 2 : pixels > (person.lod >= 1 ? mid - 4 : mid) ? 1 : 0;
      person.lod = lod;
      const batch = batches[person.variant * 3 + lod],
        mesh = batch.mesh;
      const index = mesh.count++;
      if (batch.ids[index] !== person.id) {
        batch.ids[index] = person.id;
        batch.dirty = true;
        mesh.setMatrixAt(index, person.pose);
        mesh.setColorAt(index, person.tint);
        mesh.geometry.attributes.seatId.setX(index, person.id);
        const k = person.id * 3;
        mesh.geometry.attributes.irradiance.setXYZ(index, lights[k], lights[k + 1], lights[k + 2]);
      }
    }
    for (const batch of batches) {
      const { mesh, lod } = batch;
      mesh.visible = mesh.count > 0;
      if (batch.dirty) {
        for (const data of [
          mesh.instanceMatrix,
          mesh.instanceColor,
          mesh.geometry.attributes.irradiance,
          mesh.geometry.attributes.seatId,
        ]) {
          data.clearUpdateRanges();
          data.addUpdateRange(0, mesh.count * data.itemSize);
          data.needsUpdate = true;
        }
        batch.dirty = false;
      }
      stats.lod[lod] += mesh.count;
      stats.visible += mesh.count;
      stats.triangles += (mesh.count * mesh.geometry.index.count) / 3;
    }
    shadows(renderer, camera);
  };
  return { hall, render };
}
