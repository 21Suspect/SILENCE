import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildHand } from './hand-model';
import type { Grip } from './hand-rig';
import { jacketColor } from './hiker-model';
import { patchInterior } from './prop-materials';
import { handSpill, patchHandSpill } from './hand-spill';
export type { Grip } from './hand-rig';
type GlovePose = Grip | 'idle' | 'handlebar';
type Section = [x: number, y: number, z: number, width: number, depth: number, shade?: number];
type Point = [number, number, number];
type Panel = (i: number, j: number, a: number) => number;
const TAU = Math.PI * 2;
const LINER = 0x2d2c2b;
const RUBBER = 0x292a29, PIPING = 0x1e1f1f, FRAY = 0x93806a, THREAD = 0xc49961;
const WEB = 0x292f2a, SHELL = 0x945f32, TAPE = 0xc3b89a;

/** The cuff is sewn over the wrist of the connected skin. */
function tailor() {
  const pos: number[] = [], rgb: number[] = [], uv: number[] = [], index: number[] = [];
  const seams: [number, number][] = [], shell: number[] = [];
  const colors = new Map<number, THREE.Color>();
  function vertex(x: number, y: number, z: number, color: number, shade: number, u: number, v: number) {
    let c = colors.get(color);
    if (!c) { c = new THREE.Color(color); colors.set(color, c); }
    if (color===SHELL) shell.push(pos.length/3,shade);
    pos.push(x * .001, y * .001, z * .001);
    rgb.push(c.r * shade, c.g * shade, c.b * shade);
    uv.push(u, v);
  }

  function loft(rows: Section[], axis: 0 | 1 | 2, n: number, panel: Panel, round = .86, wrinkle = 0) {
    const first = pos.length / 3;
    const t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    const [,,,a,b] = rows[Math.floor(rows.length / 2)];
    const repeats = Math.max(1, Math.round(Math.PI * (a + b) / 32));
    let along = 0;
    for (let i = 0; i < rows.length; i++) {
      const [x,y,z,rx,ry,shade=1] = rows[i], prev = rows[i-1] ?? rows[i], next = rows[i+1] ?? rows[i];
      along += Math.hypot(x-prev[0], y-prev[1], z-prev[2]) / 32;
      t.set(next[0]-prev[0],next[1]-prev[1],next[2]-prev[2]).normalize();
      u.set(0,0,0).setComponent(axis,1).projectOnPlane(t).normalize();
      v.crossVectors(t,u);
      const start = pos.length / 3;
      seams.push([start, start+n]);
      for (let j = 0; j <= n; j++) {
        const a = TAU * (j%n) / n, co = Math.cos(a), si = Math.sin(a);
        const fold = wrinkle * (.58*Math.sin(a*5+i*.87) + .42*Math.cos(8*a-i*.58));
        const l = Math.sign(co) * Math.pow(Math.abs(co),round) * (rx+fold);
        const r = Math.sign(si) * Math.pow(Math.abs(si),round) * (ry+fold);
        const light = shade * (1 + fold*.035 + .052*Math.sin(11*a+i*6.8) + .035*Math.cos(3*a-i*.81));
        vertex(x+u.x*l+v.x*r, y+u.y*l+v.y*r, z+u.z*l+v.z*r, panel(i,j%n,a), light, j/n*repeats, along);
        if (j === n || !i) continue;
        const k = start + j, p = k - n - 1;
        index.push(p,p+1,k, p+1,k+1,k);
      }
    }
    const last = first + (rows.length-1)*(n+1);
    for(let i=1;i<n-1;i++)index.push(first,first+i+1,first+i, last,last+i,last+i+1);
    // Pick a point of the actual shell for seams and bartacks.
    return (i: number, j: number): Point => {
      const k = (first + i*(n+1) + (j+n)%n)*3;
      return [pos[k]*1000,pos[k+1]*1000,pos[k+2]*1000];
    };
  }

  /** Raised welt with a row of waxed thread. Short segments bed in the seam. */
  function seam(points: Point[], thread = THREAD, thickness = .88) {
    loft(points.map(([x,y,z]) => [x,y,z,thickness,thickness]),0,6,()=>PIPING);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    let carry = .8;
    for (let k=1; k<points.length; k++) {
      a.fromArray(points[k-1]); b.fromArray(points[k]); t.subVectors(b,a);
      const length=t.length();
      if (length<.2) continue;
      t.normalize();
      u.set(0,1,0).projectOnPlane(t);
      if (u.lengthSq()<.05) u.set(1,0,0).projectOnPlane(t);
      u.normalize().multiplyScalar(thickness + .24);
      v.crossVectors(t,u);
      for (; carry < length; carry+=4.4) {
        const first=pos.length/3;
        for(const at of [Math.max(0,carry-.35),Math.min(length,carry+2.55)]) {
          for(let j=0;j<4;j++) {
            const c=Math.cos(j*Math.PI/2), s=Math.sin(j*Math.PI/2);
            vertex(a.x+t.x*at+c*u.x+s*v.x,a.y+t.y*at+c*u.y+s*v.y,a.z+t.z*at+c*u.z+s*v.z,thread,1,.1*j,at*.1);
          }
        }
        for(let j=0;j<4;j++) {
          const p=first+j, q=first+(j+1)%4;
          index.push(p,q,p+4,q,q+4,p+4);
        }
      }
      carry -= length;
    }
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    const pad = new Uint8Array(pos.length/3);
    g.setAttribute('thumbPad',new THREE.BufferAttribute(pad,1,true));
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.userData.shell=shell;
    g.setIndex(index); g.computeVertexNormals();
    // UVs wrap at a duplicated vertex. Its two normals must agree.
    const n = g.getAttribute('normal'), f = new THREE.Vector3(), s = new THREE.Vector3();
    for(const [a,b] of seams) {
      f.fromBufferAttribute(n,a).add(s.fromBufferAttribute(n,b)).normalize();
      n.setXYZ(a,f.x,f.y,f.z); n.setXYZ(b,f.x,f.y,f.z);
    }
    return g;
  }
  return { loft, seam, finish };
}

/** Raise a welt directly on the fitted skin. It takes the pressure weight of
 * the section underneath it so a stitch never floats off the moving thumb. */
function threadOnSkin(skin:THREE.BufferGeometry,paths:number[][]) {
  const p=skin.getAttribute('position'),n=skin.getAttribute('normal'),w=skin.getAttribute('thumbPad');
  const pos:number[]=[],rgb:number[]=[],uv:number[]=[],press:number[]=[],indices:number[]=[];
  const normal=new THREE.Vector3(),side=new THREE.Vector3(),at=new THREE.Vector3(),tmp=new THREE.Vector3();
  const start=new THREE.Vector3(),end=new THREE.Vector3(),nextNormal=new THREE.Vector3();
  const wax=new THREE.Color(0xb28e5a),tape=new THREE.Color(0x171816);
  for(const path of paths){
    let length=0,previous=-1;
    for(let i=0;i<path.length;i++){
      const id=path[i],a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)];
      start.fromBufferAttribute(p,a);end.fromBufferAttribute(p,id);nextNormal.fromBufferAttribute(n,id);
      const span=start.distanceTo(end),steps=Math.max(1,Math.ceil(span/.0035));
      const delta=tmp.fromBufferAttribute(p,b).sub(start).normalize();
      for(let j=1;j<=steps;j++) {
        const t=j/steps;
        at.lerpVectors(start,end,t);
        normal.fromBufferAttribute(n,a).lerp(nextNormal,t).normalize();
        side.crossVectors(delta,normal).normalize();
        length+=span/steps;
        const first=pos.length/3, weight=Math.round(255*THREE.MathUtils.lerp(w.getX(a),w.getX(id),t));
        for(let l=-1;l<=1;l++) {
          const across=l*.00059,above=l===0?.00042:.00009;
          pos.push(at.x+normal.x*above+side.x*across,at.y+normal.y*above+side.y*across,at.z+normal.z*above+side.z*across);
          const yarn=l===0&&Math.sin(length*1430)>.02?wax:tape;
          rgb.push(yarn.r,yarn.g,yarn.b);uv.push(l*.025,length/.032);press.push(weight);
        }
        if(previous>=0)for(let l=0;l<2;l++) {
          const x=previous+l,y=first+l;
          indices.push(x,x+1,y,x+1,y+1,y);
        }
        previous=first;
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('thumbPad',new THREE.Uint8BufferAttribute(press,1,true));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

/** A loose sleeve starts along the arm and gathers towards the elbow. Both
 * halves are merged into one draw in the prop's frame, with its grip at zero. */
export function fieldGloveGeometry(grip:GlovePose,right=grip==='torch') {
  const hand=buildHand(grip,'close');
  const { loft,seam,finish }=tailor();
  const rows:Section[]=[
    [0,-8,0,21,31,.58],[0,-6,0,23,32,.66],[0,-3,0,24,34,1.09],
    [0,0,0,24,34,.7],[0,1,0,26,35,.93],[0,3,0,27,36,1.1],
    [0,6,0,27,36],[0,10,0,26,35,.88],[0,14,0,27,36,1.05],
    [0,18,0,27,36],[0,20,0,26,35,.65],[0,22,0,25,34,.45],
    [0,26,0,31,37,.86],[0,31,0,36,39,.54],[0,34,0,42,44,.93],
    [0,41,0,53,49],[0,46,0,55,50,.93],[0,49,0,51,48,.77],
    [0,57,0,56,51,1.03],[0,64,0,53,47,.59],[0,76,0,59,56,1.05],
    [0,91,0,62,55],[0,112,0,65,58,1.09],[0,126,0,60,55,.73],
    [0,143,0,66,59],[0,160,0,61,57,.66],[0,190,0,69,66,1.1],
    [0,235,0,70,66,.85],[0,245,0,65,63,.68],[0,255,0,74,71,1.1],
    [0,289,0,68,64,.69],[0,301,0,70,67],[0,341,0,71,72,.89],
    [0,368,0,77,76],[0,369,0,78,77],[0,381,0,78,77],[0,382,0,77,76],
    [0,390,0,76,77],[0,391,0,77,78],[0,418,0,77,79],[0,419,0,76,78],
    [0,479,0,72,72,.91],[0,567,0,76,77],[0,603,0,60,63],[0,634,0,34,38],
  ];
  // The reflective band and webbing sit the same distance below the
  // shoulder as on the hiker's free sleeve when a hand changes occupation.
  const sleeve=loft(rows,0,24,k=>{
    const d=rows[k][1];
    if(d<=-3)return RUBBER;
    if(d<=20)return WEB;
    if(d<=34)return LINER;
    if(d>=369&&d<=381)return WEB;
    if(d>=391&&d<=418)return TAPE;
    return SHELL;
  },.9,1.52);
  const toEye=right?-1:1;
  for (const k of [5,9,15]) seam(Array.from({length:16},(_,i)=>sleeve(k,toEye*(i+12))), k===15?THREAD:FRAY,.67);
  seam([15,16,17,18,19,20,21].map(k=>sleeve(k,toEye*20)),THREAD,.84);
  // Rubber patch on the back of the cuff with three worn grip ribs.
  for (let j=22;j<=24;j++) {
    loft([5,6,7,8,9].map(k=>[...sleeve(k,toEye*j),3.7,2]),0,8,()=>RUBBER);
  }
  for (const k of [6,7,8]) loft([18,19].map(j=>[...sleeve(k,toEye*j),.78,.78]),1,6,()=>THREAD);
  const trim=threadOnSkin(hand.geometry,hand.seams);
  const cuff=finish(),g=mergeGeometries([cuff,hand.geometry,trim],false);
  g.userData.shell=cuff.userData.shell;
  const skin=new THREE.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count*3),3,true);
  for(let i=0;i<cuff.attributes.position.count;i++){
    const d=cuff.attributes.position.getY(i);
    const upper=THREE.MathUtils.smoothstep(d,.193,.311);
    skin.setXYZ(i,THREE.MathUtils.smoothstep(d,.016,.075)-upper,upper,right?1:0);
  }
  g.setAttribute('sleeve',skin);
  cuff.dispose();hand.geometry.dispose();trim.dispose();
  // The hiker rig already places its free wrists and bicycle grips precisely.
  // Only carried objects need a mesh in the item's local frame.
  if(grip!=='idle'&&grip!=='handlebar'){
    g.translate(-hand.grip.x,-hand.grip.y,-hand.grip.z);
    g.applyQuaternion(hand.quaternion.clone().invert());
  }
  // A bent sleeve extends outside the straight mesh's bounds. The pose
  // solver tightens this sphere around the moving wrist, elbow and shoulder.
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),.81);
  return g;
}

// Each 32 mm repeat holds a broken twill weave. Mipmaps prevent the fibres
// glittering when the glove turns away from the camera.
function gloveMaterial(scene:THREE.Scene) {
  const size=128, count=size*size, albedo=new Uint8Array(count*4), normal=new Uint8Array(count*4);
  const relief=new Float32Array(count);
  let state=431;
  for (let k=0;k<count;k++) {
    const x=k%size, y=Math.floor(k/size);
    const yarn=Math.sin(x*Math.PI/2)*Math.cos(y*Math.PI/4)+.48*Math.sin((x+y)*Math.PI/2);
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    const noise=state/4294967296-.5;
    const stain=Math.sin((x+3*y)*TAU/size)*Math.cos(y*TAU/size);
    const c=Math.min(255,200+noise*43+stain*17+yarn*14);
    albedo[k*4]=albedo[k*4+1]=albedo[k*4+2]=c;albedo[k*4+3]=255;
    relief[k]=yarn*.12+noise*.62;
  }
  const at=(x:number,y:number)=>relief[((y+size)%size)*size+(x+size)%size];
  for(let k=0;k<count;k++) {
    const x=k%size,y=Math.floor(k/size);
    normal[k*4]=128+86*(at(x-1,y)-at(x+1,y));
    normal[k*4+1]=128+86*(at(x,y-1)-at(x,y+1));
    normal[k*4+2]=normal[k*4+3]=255;
  }
  function tile(data:Uint8Array) {
    const t=new THREE.DataTexture(data,size,size);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipMapLinearFilter;
    t.generateMipmaps=true;t.anisotropy=2;t.needsUpdate=true;
    return t;
  }
  const material=new THREE.MeshStandardMaterial({map:tile(albedo),normalMap:tile(normal),
    vertexColors:true,metalness:0,roughness:.79,normalScale:new THREE.Vector2(.53,.53)});
  material.name='Waxed canvas and leather';
  const bounce=handSpill(scene),press={value:0};
  const sleeve={fore:new THREE.Matrix4(),upper:new THREE.Matrix4()};
  const rightSleeve={fore:new THREE.Matrix4(),upper:new THREE.Matrix4()};
  material.onBeforeCompile=shader=>{
    shader.uniforms.uHandPress=press;
    shader.uniforms.uFore={value:sleeve.fore};shader.uniforms.uUpper={value:sleeve.upper};
    shader.uniforms.uRightFore={value:rightSleeve.fore};shader.uniforms.uRightUpper={value:rightSleeve.upper};
    shader.vertexShader='attribute float thumbPad; uniform float uHandPress; attribute vec3 sleeve; uniform mat4 uFore, uUpper, uRightFore, uRightUpper;\n'+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        mat4 fore=sleeve.z>.5?uRightFore:uFore, upper=sleeve.z>.5?uRightUpper:uUpper;
        if(sleeve.x+sleeve.y>0.)objectNormal+=sleeve.x*(mat3(fore)*normal-normal)+sleeve.y*(mat3(upper)*normal-normal);`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        transformed += vec3(.0007,.001,-.0035) * thumbPad * uHandPress;
        if(sleeve.x+sleeve.y>0.)transformed+=sleeve.x*((fore*vec4(position,1.)).xyz-position)
          +sleeve.y*((upper*vec4(position,1.)).xyz-position);`);
  };
  material.customProgramCacheKey=()=>'silence-twill-v4';
  patchInterior(material);
  patchHandSpill(scene,material,'glove');
  return {material,bounce,press,sleeve,rightSleeve};
}

function kit(scene:THREE.Scene) {
  const shapes=new Map<string,THREE.BufferGeometry>();
  const { material,bounce,press,sleeve,rightSleeve }=gloveMaterial(scene);
  let slot=0;
  const cloth=new THREE.Color();
  function tint(g:THREE.BufferGeometry) {
    cloth.set(jacketColor(slot));
    const data=g.userData.shell as number[], c=g.getAttribute('color');
    for(let i=0;i<data.length;i+=2){
      const shade=data[i+1]*1.12;
      c.setXYZ(data[i],cloth.r*shade,cloth.g*shade,cloth.b*shade);
    }
    c.needsUpdate=true;
  }
  function shape(grip:GlovePose,right=grip==='torch') {
    const key=right&&grip==='idle'?'right-idle':right&&grip==='handlebar'?'right-handlebar':grip;
    let g=shapes.get(key);
    if (!g) { g=fieldGloveGeometry(grip,right); tint(g); shapes.set(key,g); }
    return g;
  }
  // Pre-fit the other grips over separate loading frames. A pickup only swaps
  // the mesh buffer and retains the same material and shader as the torch.
  let frame=0;
  if(typeof requestAnimationFrame!=='undefined'){
    const pending:[GlovePose,boolean?][]=[['idle'],['idle',true],['fuse'],['jerry'],['bulbs'],['cord'],
      ['wheel'],['belt'],['patch'],['cable'],['handlebar'],['handlebar',true]];
    const prepare=()=>{ shape(...pending.shift()!); if(pending.length)frame=requestAnimationFrame(prepare); };
    frame=requestAnimationFrame(prepare);
  }
  return {
    hands:new Set<THREE.Mesh>(),shape,material,bounce,press,sleeve,rightSleeve,
    jacket(index:number) { if(slot!==index) { slot=index; shapes.forEach(tint); } },
    dispose() {
      if(frame) cancelAnimationFrame(frame);
      shapes.forEach(g=>g.dispose());shapes.clear();
      material.map?.dispose();material.normalMap?.dispose();material.dispose();
    },
  };
}

const kits=new WeakMap<THREE.Scene,ReturnType<typeof kit>>();

/** ANGLE links part of a program only on its first real draw. Put both grips
 * inside the warm-up camera, then return them to their exact previous states. */
export function warmGloves(scene:THREE.Scene,camera:THREE.Camera) {
  const parts=kits.get(scene), restore:(()=>void)[]=[];
  if(parts)for(const mesh of parts.hands) {
    if(mesh.visible||mesh.parent!==scene)continue;
    const position=mesh.position.clone(), rotation=mesh.quaternion.clone(), geometry=mesh.geometry;
    restore.push(()=>{
      mesh.position.copy(position);mesh.quaternion.copy(rotation);mesh.geometry=geometry;mesh.visible=false;
    });
    const left=mesh.scale.x<0;
    mesh.position.set(left ? -.22 : .22,-.202,-.474).applyQuaternion(camera.quaternion).add(camera.position);
    mesh.quaternion.copy(camera.quaternion);
    mesh.geometry=parts.shape(left?'fuse':'torch');
    mesh.visible=true;
  }
  return ()=>{ for(const reset of restore)reset(); };
}

export function createGlove(scene:THREE.Scene,side:'left'|'right') {
  const parts=kits.get(scene)??kit(scene);
  kits.set(scene,parts);
  const mesh=new THREE.Mesh(parts.shape('torch'),parts.material);
  parts.hands.add(mesh);
  mesh.name=side==='right'?'Right glove':'Left glove';
  mesh.visible=false;mesh.receiveShadow=true;
  if(side==='left')mesh.scale.x=-1;
  scene.add(mesh);
  return {
    mesh,sleeve:side==='right'?parts.rightSleeve:parts.sleeve,
    hide(){
      mesh.visible=false; parts.bounce.value=scene.userData.flashlight?1:0;
      if(side==='right')parts.press.value=0;
    },
    grip(grip:GlovePose,slot:number,pressed:number) {
      mesh.geometry=parts.shape(grip,side==='right');parts.jacket(slot);parts.bounce.value=scene.userData.flashlight?1:0;
      if(side==='right')parts.press.value=pressed;
      mesh.visible=true;
    },
    dispose() {
      mesh.removeFromParent();
      if(parts.hands.delete(mesh)&&!parts.hands.size) { parts.dispose(); kits.delete(scene); }
    },
  };
}
