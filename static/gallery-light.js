import * as THREE from "three";

// Only a camera inside the cavea needs to see individual cast shadows.
// Use the same posed meshes as the color pass. Both the people and the
// steps sample this tight sun projection, independent of the arena shadow.
export const shadowSample = /* glsl */ `
  uniform mat4 solar;
  uniform sampler2D seatDepth;
  uniform bool nearStands;
  vec3 sunlightAt(vec3 point, vec3 normal){
    if(!nearStands) return vec3(1.);
    vec3 q=(solar*vec4(point+.011*normal,1.)).xyz*.5+.5;
    float edge=max(abs(q.x-.5),abs(q.y-.5));
    if(edge>=.5||q.z>1.||q.z<.0)return vec3(1.);
    vec2 delta=1./vec2(textureSize(seatDepth,0));
    float light=0.;
    for(int i=0;i<8;i++){
      float a=2.4*float(i);
      vec2 offset=delta*sqrt(float(i)+.5)*vec2(sin(a),cos(a))*.83;
      light+=step(q.z-.00039,texture2D(seatDepth,q.xy+offset).x);
    }
    return mix(vec3(.265,.318,.39),vec3(1.),max(light*.125,smoothstep(.41,.5,edge)));
  }
`;

export function galleryLight(hall, material, tiers, detailed) {
  const sun = new THREE.OrthographicCamera(-7, 7, 7, -7, 0.2, 37);
  const solar = new THREE.Matrix4(),
    center = new THREE.Vector3();
  const uniforms = { solar: { value: solar }, seatDepth: { value: null }, nearStands: { value: false } };
  Object.assign(material.uniforms, uniforms);
  Object.assign(tiers.uniforms, uniforms);
  const depth = new THREE.ShaderMaterial({
    uniforms: material.uniforms,
    vertexColors: true,
    vertexShader: material.vertexShader,
    fragmentShader: "void main(){gl_FragColor=vec4(1.);}",
    side: THREE.DoubleSide,
    colorWrite: false,
  });
  let target;
  return (renderer, camera) => {
    uniforms.nearStands.value = Boolean(camera.userData.viewingCrowd);
    if (!uniforms.nearStands.value) return;
    if (!target) {
      const width = detailed ? 2048 : 1024;
      target = new THREE.WebGLRenderTarget(width, width, {
        format: THREE.RedFormat,
        depthTexture: new THREE.DepthTexture(width, width),
      });
      uniforms.seatDepth.value = target.depthTexture;
    }
    camera.getWorldDirection(center).multiplyScalar(7).add(camera.position);
    sun.position.set(-10, 12.5, -10).add(center);
    sun.lookAt(center);
    sun.updateMatrixWorld();
    solar.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    hall.overrideMaterial = depth;
    renderer.setRenderTarget(target);
    renderer.render(hall, sun);
    renderer.setRenderTarget(previous);
    hall.overrideMaterial = null;
  };
}
