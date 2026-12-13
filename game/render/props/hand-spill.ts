import type * as THREE from 'three';

const lights = new WeakMap<THREE.Scene, { value:number }>();
const patched = new WeakSet<THREE.MeshStandardMaterial>();

/** One shared switch per scene. No extra light, shadow map, pass or material
 * copies. The lens points away from the hands, so only a soft return reaches
 * them. Falloff keeps a second copy of the same pickup in the world dark. */
export function handSpill(scene:THREE.Scene) {
  let signal=lights.get(scene);
  if(!signal) { signal={value:0}; lights.set(scene,signal); }
  return signal;
}

export function patchHandSpill(scene:THREE.Scene,material:THREE.MeshStandardMaterial,kind:'glove'|'torch'|'gear'='gear'){
  if(patched.has(material))return;
  patched.add(material);
  const signal=handSpill(scene), gain={value:kind==='glove' ? .0103 : kind==='torch' ? .0025 : .0037};
  const wrap={value:kind==='gear' ? .73 : .29};
  const before=material.onBeforeCompile, key=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    before.call(material,shader,renderer);
    shader.uniforms.uHandSpill=signal;shader.uniforms.uHandGain=gain;shader.uniforms.uHandWrap=wrap;
    shader.fragmentShader='uniform float uHandSpill,uHandGain,uHandWrap;\n'+shader.fragmentShader.replace('#include <aomap_fragment>',`
      // Only within arm's reach. Keep the high-vis band and white labels below
      // the hot spot of the beam, retaining the grazed edges of raised seams.
      float handReach=1.0-smoothstep(.52,1.04,dot(vViewPosition,vViewPosition));
      float handRim=mix(uHandWrap,1.,max(0.,dot(normal,vec3(-.25,.78,.57))));
      float handDye=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.,.84,.65)
        * (1.-.59*smoothstep(.05,.31,handDye)) * handReach * handRim * uHandSpill * uHandGain;
      #include <aomap_fragment>`);
  };
  material.customProgramCacheKey=()=>key+'|hand-spill-v1';
  material.needsUpdate=true;
}
