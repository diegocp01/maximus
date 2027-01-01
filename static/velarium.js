import * as THREE from "three";

// Each panel spans two radial stays. The UV borders double as pinned
// edges, leaving a slack catenary and a gust-driven moving belly.
export function addVelarium(group, time, wind) {
  const TAU = Math.PI * 2;
  const count = 42,
    nx = 14,
    ny = 18;
  const vertices = [],
    tex = [],
    faces = [],
    ropes = [],
    shades = [];
  const point = (angle, r, y) => [r * Math.sin(angle), y, -r * Math.cos(angle)];
  function segment(...points) {
    for (let i = 1; i < points.length; i++) ropes.push(...points[i - 1], ...points[i]);
  }
  for (let i = 0; i < count; i++) {
    const angle = (i * TAU) / count;
    const mast = point(angle, 37.5, 28.6);
    const head = point(angle, 17.4, 19.9);
    segment(point(angle, 37.5, 21.4), mast, head, point(angle + TAU / count, 17.4, 19.9));
    segment(mast, point(angle + TAU / count, 17.4, 19.9));
    if (i % 7 === 3) continue;
    for (let y = 0; y <= ny; y++) {
      for (let x = 0; x <= nx; x++) {
        const u = x / nx,
          v = y / ny;
        const slack = Math.sin(u * Math.PI);
        const theta = ((i + 0.01 + u * 0.98) * TAU) / count;
        const k = vertices.length / 3;
        const z = 20.03 + v * 6.7 - 1.1 * Math.sin(v * Math.PI) - slack * (0.44 + 0.82 * v);
        vertices.push(...point(theta, 18.2 + 19.2 * v + 0.64 * slack * (1 - v), z));
        tex.push(u, v);
        shades.push(i % 7 === 0 ? 0.62 : 1 - 0.07 * (i % 3));
        if (x && y) faces.push(k - nx - 2, k - nx - 1, k, k - nx - 2, k, k - 1);
      }
    }
  }
  const canvas = new THREE.BufferGeometry();
  canvas.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  canvas.setAttribute("uv", new THREE.Float32BufferAttribute(tex, 2));
  canvas.setAttribute("dye", new THREE.Float32BufferAttribute(shades, 1));
  canvas.setIndex(faces);
  const shader = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { time, wind },
    vertexShader: `
      uniform float time,wind;
      attribute float dye;
      varying vec2 tex;
      varying vec3 world;
      varying float bleach;
      void main(){
        vec3 p=position;
        float wave=dot(p.xz,vec2(.57,.21));
        float slack=sin(3.14159*uv.x)*(1.-uv.y);
        p.y+=slack*(.65*wind*sin(wave+time*1.7)+.145*cos(wave*4.2+time*2.3));
        p.y+=.085*sin(uv.x*23.+wave*.66);
        bleach=dye;
        tex=uv;
        world=p;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec2 tex;
      varying vec3 world;
      varying float bleach;
      void main(){
        vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
        float trans=abs(dot(normal,normalize(vec3(-.6,.8,-.4))));
        float seam=step(.015,abs(fract(tex.x*4.)-.5));
        float trim=step(.012,min(tex.x,1.-tex.x))*step(.026,tex.y);
        float fold=1.-.12*sin(41.*tex.x+sin(tex.y*8.));
        vec3 linen=mix(vec3(.52,.19,.064),vec3(1.74,1.21,.73),trim);
        gl_FragColor=vec4(linen*bleach*(.5+.62*trans)*fold*(.64+.36*seam),1.);
      }`,
  });
  const sails = new THREE.Mesh(canvas, shader);
  sails.name = "Linen velarium";
  const rig = new THREE.BufferGeometry();
  rig.setAttribute("position", new THREE.Float32BufferAttribute(ropes, 3));
  group.add(sails, new THREE.LineSegments(rig, new THREE.LineBasicMaterial({ color: 0x5a3f2d })));
}

// The two standards are separate cloth meshes so their folds retain depth
// against the curving seating tiers as the tracking camera crosses the arena.
export function addStandards(group, mural, time, wind) {
  standardsAndTorches(group, time, wind);
  const geo = new THREE.PlaneGeometry(2.26, 5.86, 28, 38);
  const mat = new THREE.ShaderMaterial({
    uniforms: { mural: { value: mural }, time, wind },
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float time,wind;
      varying vec2 tex;
      varying vec3 positionView;
      void main(){
        tex=uv;
        float pin=1.-uv.y;
        float offset=modelMatrix[3].x;
        float phase=offset+uv.y*6.+time*1.73;
        vec3 p=position;
        p.x+=pin*(.14+.17*wind)*sin(phase+uv.x*.86);
        p.z+=.095*cos(uv.x*17.+sin(phase)*.44)+.38*pin*wind*sin(phase+uv.x*2.);
        p.y+=pin*(.12*cos(phase+uv.x*4.6)-.4*(1.-abs(2.*uv.x-1.)));
        vec4 view=modelViewMatrix*vec4(p,1.);
        positionView=view.xyz;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: `
      varying vec2 tex;
      varying vec3 positionView;
      uniform sampler2D mural;
      void main(){
        vec2 patchUv=vec2(mix(.615,.634,tex.x),mix(.534,.713,tex.y));
        vec3 c=texture2D(mural,patchUv).rgb;
        float side=min(tex.x,1.-tex.x);
        vec3 gold=vec3(.57,.30,.09);
        if(abs(side-.032)<.009 || side<.009 || abs(tex.y-.041)<.006 || tex.y<.02) c=gold;
        vec3 n=normalize(cross(dFdx(positionView),dFdy(positionView)));
        float l=0.65+.52*dot(n,vec3(.8,.45,.3));
        gl_FragColor=vec4(.012+l*c*vec3(1.14,.75,.61),1.);
      }`,
  });
  const pole = new THREE.CylinderGeometry(0.058, 0.058, 2.66, 12);
  const tip = new THREE.SphereGeometry(0.117, 12, 8);
  const metal = new THREE.MeshStandardMaterial({ color: 0xb88954, metalness: 0.78, roughness: 0.35 });
  for (const x of [-1, 1]) {
    const standard = new THREE.Group();
    const banner = new THREE.Mesh(geo, mat);
    banner.position.y = -2.91;
    const crossbar = new THREE.Mesh(pole, metal);
    crossbar.rotation.z = Math.PI * 0.5;
    standard.add(crossbar, banner);
    for (const edge of [-1, 1]) {
      const finial = new THREE.Mesh(tip, metal);
      finial.position.x = edge * 1.33;
      standard.add(finial);
    }
    standard.position.set(x * 7.84, 8.34, -21.72);
    standard.rotation.y = -x * 0.3;
    group.add(standard);
  }
}

// Fluted standard bases and fire bowls share one instanced brass casting.
// The poles extend behind the cloth all the way to the arena floor.
function standardsAndTorches(group, time, wind) {
  const profile = [
    [0.6, 0],
    [0.6, 0.23],
    [0.53, 0.26],
    [0.54, 0.34],
    [0.43, 0.37],
    [0.38, 0.42],
    [0.34, 1.38],
    [0.4, 1.46],
    [0.41, 1.52],
    [0.33, 1.59],
    [0.27, 1.63],
    [0.19, 1.8],
    [0.28, 1.88],
    [0.27, 1.96],
    [0.17, 2.04],
    [0.18, 2.17],
    [0.49, 2.28],
    [0.75, 2.56],
    [0.79, 2.64],
    [0.79, 2.72],
    [0.7, 2.72],
    [0.48, 2.51],
    [0, 2.5],
  ];
  const geometry = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    48,
  );
  const position = geometry.attributes.position;
  const color = [];
  for (let i = 0; i < position.count; i++) {
    const k = i % profile.length;
    const flute = 0.78 + 0.2 * Math.cos(Math.floor(i / profile.length) * Math.PI);
    const tone = [2, 3, 7, 8, 11, 12, 17, 18].includes(k) ? 1.3 : 0.35 * flute;
    color.push(tone, tone * 0.53, tone * 0.18);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  const bronze = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.87 });
  const bowls = new THREE.InstancedMesh(geometry, bronze, 4);
  const wood = new THREE.MeshStandardMaterial({ color: 0x61402b, roughness: 0.68 });
  const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.078, 0.124, 8.9, 14), wood, 2);
  const m = new THREE.Matrix4();
  const fire = new THREE.ShaderMaterial({
    uniforms: { time, wind },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 tex;
      varying float seed;
      void main(){
        tex=uv;
        seed=instanceMatrix[3].x;
        vec4 p=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        p.xy+=position.xy;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 tex;
      varying float seed;
      uniform float time,wind;
      float hash(vec2 x){return fract(52.982*fract(dot(x,vec2(.06711,.00584))));}
      float noise(vec2 x){
        vec2 d=fract(x), i=floor(x); d=d*d*(3.-2.*d);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),d.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),d.x),d.y);
      }
      void main(){
        vec2 p=tex-vec2(.5,.32);
        float y=p.y;
        p.x-=y*wind*.26;
        float t=time*3.64+seed;
        vec2 q=vec2(p.x*14.,y*6.-t);
        float n=.64*noise(q)+.36*noise(q*2.84);
        float hot=1.-smoothstep(.01,.31,length(vec2(p.x+n*.08-.04,y*.46))+.27*y+.21*(.5-n));
        float ember=exp(-8.*length(p));
        float taper=smoothstep(-.046,.018,y)*(1.-smoothstep(.34,.64,y));
        vec3 radiance=mix(vec3(2.,.26,.018),vec3(3.,1.6,.28),hot)*hot*taper + vec3(.74,.21,.037)*ember;
        gl_FragColor=vec4(radiance,1.);
      }`,
  });
  const flames = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.44, 2.42), fire, 4);
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? -1 : 1;
    const x = side * (i < 2 ? 3.64 : 13.3),
      z = i < 2 ? -21.1 : -18.35;
    bowls.setMatrixAt(i, m.makeTranslation(x, 0, z));
    flames.setMatrixAt(i, m.makeTranslation(x, 3.48, z));
    if (i < 2) post.setMatrixAt(i, m.makeTranslation(side * 7.84, 4.43, -21.85));
  }
  group.add(flames, bowls, post);
}
