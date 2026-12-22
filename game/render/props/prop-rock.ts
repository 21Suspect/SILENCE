import * as THREE from 'three';

/**
 * Natural rock in the props (tools/assets/world-v2/rockkit.py and recipes_rock.py). A sculpted outcrop or hill face has no unwrap
 * without seams, so its material says `tri` in its extras and the island's crag scan is laid from three axes in world metres,
 * measured from where the rock stands and started somewhere else in the scan for every placement. A wider reading of the same scan
 * breaks its repeat, lichen comes from the lichened granite in the patches the macro map marks, moss takes tops, ledges and north
 * faces (world north is -z), and soil climbs the foot. The macro data: R occlusion, G moss, B damp and dirt, A lichen. A sculpted
 * rock keeps it in its vertex colours (`vmacro` in the extras; no atlas, so its levels of detail can weld every seam); the fallen
 * stones built into the mine and the tunnel read it from their prop's macro map on TEXCOORD_1.
 *
 * tools/assets/world-v2/review_library.py does the same arithmetic for review renders: change them together.
 */
export interface RockMaterial extends THREE.MeshStandardMaterial {
  /** The second scan, a property of the material so the GPU warm-up (which uploads every texture it finds on one) has it. */
  lichenMap?: THREE.Texture;
}

const VERTEX = `
  {
    mat4 rockModel = modelMatrix;
    #ifdef USE_INSTANCING
      rockModel = modelMatrix * instanceMatrix;
    #endif
    vec3 rockOrigin = rockModel[ 3 ].xyz;
    vec3 rockWorld = ( rockModel * vec4( transformed, 1. ) ).xyz;
    vec2 rockCell = floor( rockOrigin.xz * 2. );
    vec2 rockShift = fract( sin( vec2( dot( rockCell, vec2( 127.1, 311.7 ) ), dot( rockCell, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 ) * 17.;
    vRockPos = rockWorld - rockOrigin + vec3( rockShift.x, 0., rockShift.y );
    // In the model's own metres: a stone placed at a tenth of its size keeps a tenth of the soil round its foot.
    vRockHeight = ( rockWorld.y - rockOrigin.y ) / length( rockModel[ 0 ].xyz );
    vRockNormal = mat3( rockModel ) * objectNormal;
  }`;

const PARS = `
varying vec3 vRockPos, vRockNormal;
varying float vRockHeight;
uniform sampler2D uRockLichen;
uniform vec3 uRockLichenTint;
uniform vec4 uRockScale; // repeats per metre of the rock and of the lichen, lichen amount, soil
uniform vec3 uRockLay;   // cos and sin of the turn that lays the scan's bedding along the sculpted beds, normal strength
// The three projections of this pixel: coordinates, their screen derivatives (explicit, so the sign flips between opposite faces
// never pick a wrong mip), weights, and the frame each normal map is read in.
vec2 rockX, rockY, rockZ, rockXx, rockXy, rockYx, rockYy, rockZx, rockZy;
vec3 rockW, rockTx, rockUx, rockTz, rockUz;
const vec3 ROCK_LUMA = vec3( .2126, .7152, .0722 );
// An axis that carries no weight here is not read at all: most pixels need one or two.
vec3 rockTri( sampler2D scan, float k, vec2 shift ) {
  vec3 total = vec3( 0. );
  if ( rockW.x > 0. ) total += textureGrad( scan, rockX * k + shift, rockXx * k, rockXy * k ).rgb * rockW.x;
  if ( rockW.y > 0. ) total += textureGrad( scan, rockY * k + shift, rockYx * k, rockYy * k ).rgb * rockW.y;
  if ( rockW.z > 0. ) total += textureGrad( scan, rockZ * k + shift, rockZx * k, rockZy * k ).rgb * rockW.z;
  return total;
}
vec3 rockRelief( sampler2D scan, vec3 n, float k, vec2 shift ) {
  vec3 total = vec3( 0. );
  if ( rockW.x > 0. ) {
    vec2 t = textureGrad( scan, rockX * k + shift, rockXx * k, rockXy * k ).xy * 2. - 1.;
    total += ( rockTx * t.x + rockUx * t.y ) * rockW.x;
  }
  if ( rockW.y > 0. ) {
    vec2 t = textureGrad( scan, rockY * k + shift, rockYx * k, rockYy * k ).xy * 2. - 1.;
    total += ( vec3( 1., 0., 0. ) * t.x + vec3( 0., 0., -1. ) * t.y ) * rockW.y;
  }
  if ( rockW.z > 0. ) {
    vec2 t = textureGrad( scan, rockZ * k + shift, rockZx * k, rockZy * k ).xy * 2. - 1.;
    total += ( rockTz * t.x + rockUz * t.y ) * rockW.z;
  }
  return total - n * dot( n, total );
}`;

const COLOUR = `
  vec3 rockN = normalize( vRockNormal );
  rockW = max( pow( abs( rockN ), vec3( 5. ) ) - .03, 0. );
  rockW /= rockW.x + rockW.y + rockW.z;
  {
    float sx = rockN.x > 0. ? 1. : -1., sz = rockN.z > 0. ? 1. : -1.;
    float ct = uRockLay.x, st = uRockLay.y;
    mat2 turn = mat2( ct, st, -st, ct );
    vec3 px = dFdx( vRockPos ), py = dFdy( vRockPos );
    rockX = turn * vec2( -sx * vRockPos.z, -vRockPos.y ); rockXx = turn * vec2( -sx * px.z, -px.y ); rockXy = turn * vec2( -sx * py.z, -py.y );
    rockY = vRockPos.xz; rockYx = px.xz; rockYy = py.xz;
    rockZ = turn * vec2( sz * vRockPos.x, -vRockPos.y ); rockZx = turn * vec2( sz * px.x, -px.y ); rockZy = turn * vec2( sz * py.x, -py.y );
    rockTx = vec3( 0., st, -sx * ct ); rockUx = vec3( 0., ct, sx * st );
    rockTz = vec3( sz * ct, st, 0. ); rockUz = vec3( -sz * st, ct, 0. );
  }
  vec4 propMacro = ROCK_MACRO;
  vec3 rockBase = rockTri( map, uRockScale.x, vec2( 0. ) );
  // The texel against the scan's own mean (its last mip): dark texels are its cracks. The wide reading gives whole metres of
  // the face their own tone.
  float rockMean = max( dot( textureLod( map, vec2( .5 ), 16. ).rgb, ROCK_LUMA ), .01 );
  float rockRel = dot( rockBase, ROCK_LUMA ) / rockMean;
  float rockBroad = dot( rockTri( map, uRockScale.x * .23, vec2( .37, .11 ) ), ROCK_LUMA ) / rockMean;
  diffuseColor.rgb *= rockBase * mix( 1., clamp( rockBroad, .55, 1.6 ), .6 );
  float rockLichen = smoothstep( .56, .74, propMacro.a + ( rockRel - 1. ) * .22 + ( rockBroad - 1. ) * .12 ) * uRockScale.z;
  if ( rockLichen > 0. ) diffuseColor.rgb = mix( diffuseColor.rgb, rockTri( uRockLichen, uRockScale.y, vec2( .5 ) ) * uRockLichenTint, rockLichen );
  diffuseColor.rgb *= 1. - propMacro.b * ( .42 + .2 * saturate( 1. - rockRel ) );
  float rockSoil = ( 1. - smoothstep( .02, .5, vRockHeight + ( rockBroad - 1. ) * .5 + ( rockRel - 1. ) * .12 ) ) * uRockScale.w;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .052, .04, .028 ) * ( .6 + .5 * rockRel ), rockSoil * .85 );
  // Moss: cushions with the lichen scan's grain (it has no direction, so nothing streaks along the bedding).
  float rockFine = dot( rockTri( uRockLichen, uRockScale.y * 2.6, vec2( .19, .73 ) ), ROCK_LUMA )
    / max( dot( textureLod( uRockLichen, vec2( .5 ), 16. ).rgb, ROCK_LUMA ), .01 );
  float rockNorth = max( -rockN.z, 0. );
  float rockPatch = 1. - smoothstep( .7, 1.15, rockBroad );
  float rockField = propMacro.g + rockNorth * ( .15 + .55 * rockPatch ) * min( uRockScale.w, 1. );
  rockField = rockField * ( 1. + ( 1. - rockRel ) * .35 ) + ( rockFine - 1. ) * .3;
  float rockMoss = smoothstep( .4, .62, rockField ) * step( .001, uRockScale.w );
  vec3 rockCushion = mix( vec3( .02, .032, .007 ), vec3( .12, .135, .033 ), smoothstep( .45, 2., rockFine ) ) * ( .75 + .3 * rockRel );
  rockCushion = mix( rockCushion, rockCushion * vec3( 1.5, 1.12, .8 ), smoothstep( .85, 1.3, rockBroad ) * .55 );
  diffuseColor.rgb = mix( diffuseColor.rgb, rockCushion, rockMoss );
  vec3 rockOrm = rockTri( roughnessMap, uRockScale.x, vec2( 0. ) );`;

const NORMAL = `
  {
    vec3 bump = rockRelief( normalMap, rockN, uRockScale.x, vec2( 0. ) ) * mix( uRockLay.z, .15, rockMoss );
    // Moss has its own lumpy surface: the scan's relief at a fifth of the size.
    if ( rockMoss > 0. ) bump += rockRelief( normalMap, rockN, uRockScale.x * 5.3, vec2( .19, .73 ) ) * rockMoss * .9;
    normal = normalize( ( viewMatrix * vec4( normalize( rockN + bump ), 0. ) ).xyz ) * faceDirection;
  }`;

// Without an occlusion map three leaves occlusion out altogether: the same two terms from the vertex's own.
const VERTEX_AO = `
  {
    float ambientOcclusion = propMacro.r * mix( 1., rockOrm.r, .8 );
    reflectedLight.indirectDiffuse *= ambientOcclusion;
    #if defined( USE_ENVMAP ) && defined( STANDARD )
      reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), ambientOcclusion, material.roughness );
    #endif
  }`;

/**
 * Patch a material that already has the rock's `map`, `normalMap`, `roughnessMap` (the ORM), its macro `aoMap` unless it is
 * `vmacro`, and the second scan as `lichenMap`. The numbers come from the GLB material's extras (recipes_rock.py).
 */
export function patchRock(material: RockMaterial) {
  const d = material.userData, vertex = !!d.vmacro;
  if (vertex) material.vertexColors = true;
  const tint = Array.isArray(d.lichenTint) ? d.lichenTint.map(Number) : [1, 1, 1];
  const strata = Number(d.strata ?? 0);
  const uniforms = {
    uRockLichen: { value: material.lichenMap ?? null },
    uRockLichenTint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) },
    uRockScale: { value: new THREE.Vector4(1 / Number(d.metres ?? 2.4), 1 / Number(d.lichenMetres ?? 1.2), Number(d.lichenAmount ?? 1), Number(d.soil ?? 1)) },
    uRockLay: { value: new THREE.Vector3(Math.cos(strata), Math.sin(strata), Number(d.normal ?? 1)) },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos, vRockNormal;\nvarying float vRockHeight;')
      .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${PARS}`)
      // Vertex colours here are the macro data, not a tint: read as such, never multiplied into the albedo.
      .replace('#include <color_fragment>', vertex ? '' : '#include <color_fragment>')
      .replace('#include <map_fragment>', COLOUR.replace('ROCK_MACRO', vertex ? 'vColor' : 'texture2D( aoMap, vAoMapUv )'))
      .replace('#include <roughnessmap_fragment>', `
  float roughnessFactor = mix( max( roughness * rockOrm.g - .2 * propMacro.b, .5 ), .96, max( rockMoss, rockSoil ) );`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;')
      .replace('#include <normal_fragment_maps>', NORMAL)
      // The scan's own cavity occlusion (ORM red) deepens the macro occlusion.
      .replace('#include <aomap_fragment>', vertex ? VERTEX_AO
        : THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'propMacro.r * mix( 1., rockOrm.r, .8 )'));
  };
  material.customProgramCacheKey = () => `silence-prop-rock-v2-${vertex ? 'vertex' : 'map'}`;
}
