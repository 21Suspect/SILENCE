/** The scan order is GROUND_LAYERS. The vertical rock projection is the final
 * layer, handled separately at close range. The array depth, shared by every
 * fragment, keeps the compiler from expanding one big branch per layer. */
export function nearSamples(debug: boolean) {
  return `
    patchBand=uReliefB.y;
    vec4 crops[6],surfaces[6];
    ${debug?'vec3 taps[6];':''}
    float wanted[6]=float[6](wFloor,wLitter,wRoots,wMoss,wPath,wRocky);
    float bestHeight=-9.;
    for(int layer=0;layer<textureSize(uGroundColor,0).z-1;layer++){
      vec4 scan=groundLayerFrame(layer);
      vec2 uv=groundUv*scan.z+scan.xy;
      // Take gradients before any mask can make neighbouring pixels disagree.
      vec2 dx=dFdx(uv),dy=dFdy(uv);
      float w=wanted[layer];
      vec4 c=vec4(0.),s=vec4(0.);
      ${debug?'vec3 tapWeights=vec3(0.);':''}
      if(w>.02||((layer==1||layer==4)&&road>.001)){
        TexturePatch cur=groundTexturePatch(uv);cur.dx=dx;cur.dy=dy;
        shiftPatch(cur,reliefShift*scan.z);
        c=samplePatchLayer(uGroundColor,cur,float(layer));
        ${debug?'tapWeights=cur.w;':''}
        // A later layer can only raise the cut-off. Skip scans already below
        // it, then use the exact weights after the last layer is known.
        float scale=layer==4?(uPathStyle<.5?.7:abs(uPathStyle-2.)<.5?.15:.5):.7;
        float h=w>.02?c.a*scale+w:-9.;
        if(h>=bestHeight-.1601)s=samplePatchLayerSurface(uGroundSurface,cur,float(layer));
        bestHeight=max(h,bestHeight);
      }
      crops[layer]=c;surfaces[layer]=s;
      ${debug?'taps[layer]=tapWeights;':''}
    }
    vec4 cFloor=crops[0],cLitter=crops[1],cRoots=crops[2],cMoss=crops[3],cPath=crops[4],cRocky=crops[5],cRock=cFloor;
    cRocky.rgb*=vec3(.66,.66,.64);`;
}

export const farSamples = `
  float wantedFar[7]=float[7](wFloor,wLitter,wRoots,wMoss,wPath,wRocky,wRock);
  vec3 c=vec3(0.);float w=0.;
  for(int layer=0;layer<textureSize(uGroundColor,0).z;layer++){
    vec3 scan=layer==1?vec3(57.,9.,3.):layer==2?vec3(13.,71.,1.67):layer==3?vec3(91.,37.,1.5):
      layer==4?vec3(29.,5.,2.5):layer==5?vec3(63.,44.,2.):layer==6?vec3(21.,48.,2.):vec3(0.,0.,2.5);
    vec2 uv=(layer==6?P.xz:groundUv)/scan.z+scan.xy;
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    float need=wantedFar[layer];
    if(need>.02){
      TexturePatch t=groundTexturePatch(uv);t.dx=dx;t.dy=dy;
      vec3 s=distantPatch(uGroundColor,t,float(layer)).rgb;
      if(layer==0)s=floorTint(s,shade,heath);else if(layer==3)s=mossTint(s,lichenShare);else if(layer==4)s=pathEarth(s,.35);else if(layer==5)s*=vec3(.66,.66,.64);
      c+=s*need;w+=need;
    }
  }`;
