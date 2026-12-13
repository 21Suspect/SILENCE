import * as THREE from 'three';
import { MAIN_ROTOR_HZ, TAIL_ROTOR_HZ } from '../../audio/helicopter-audio';

const TAU = Math.PI * 2;

function ribbons(name: string) {
  const pos: number[] = [], color: number[] = [], index: number[] = [];
  function vertex(x: number, y: number, z: number, c: THREE.Color, a: number) {
    pos.push(x,y,z); color.push(c.r,c.g,c.b,a);
    return pos.length / 3 - 1;
  }
  function quad(a: number, b: number, c: number, d: number) { index.push(a,b,d,b,c,d); }
  function mesh() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
    g.setIndex(index);
    const m = new THREE.MeshBasicMaterial({ transparent: true, vertexColors: true, side: THREE.DoubleSide, depthWrite: false });
    m.forceSinglePass = true;
    const o = new THREE.Mesh(g, m); o.name = name;
    return o;
  }
  return { vertex, quad, mesh, index };
}

/** A shutter open for 1/100 s sees 18 degrees of a main blade and
 * 50 degrees of a tail blade. Keep actual span, chord and tip markings,
 * fading the sweep as the same amount of paint covers a longer arc.
 * Both rotors still turn in phase with the sound. */
export function rotor(tail: boolean) {
  const h = ribbons(tail ? 'Tail rotor' : 'Main rotor');
  const radius = tail ? .82 : 5.08, chord = tail ? .14 : .33;
  const sweep = TAU * (tail ? TAIL_ROTOR_HZ : MAIN_ROTOR_HZ) / 100;
  const black = new THREE.Color(0x070b0a), tip = new THREE.Color(tail ? 0x992d21 : 0x646256);
  const silver = new THREE.Color(0x353c3d);
  // A solid hub and the roots of both blades.
  const hub = tail ? .058 : .106, axis = tail ? .058 : .12;
  const top = h.vertex(0, axis, 0, silver, 1), base = h.vertex(0, -axis, 0, black, 1);
  for (let j = 0; j <= 14; j++) {
    const a = TAU*j/14, x = Math.cos(a)*hub, z = Math.sin(a)*hub;
    const i = h.vertex(x, -axis, z, black, 1);
    h.vertex(x, axis, z, silver, 1);
    if (j) {
      h.quad(i-2, i, i+1, i-1);
      h.index.push(top,i-1,i+1,base,i,i-2);
    }
  }
  for (const s of [-1,1]) {
    const stops = tail ? [.05,.17,.35,.59,.72,.765,.82] : [.065,.29,.48,.86,1.58,2.4,3.8,4.78,4.93,5.08];
    const sample = [0,.13,.31,.41,.47,.53,.59,.69,.87,1];
    for (let row=0; row<stops.length; row++) {
      const r=stops[row], shaft=row<2;
      const halfWidth=shaft ? chord*.28 : chord*.5;
      const arc=shaft ? 0 : sweep*r;
      const width=arc+halfWidth*2;
      const weight=shaft ? 1 : Math.min(1,2*halfWidth/Math.max(.01,arc));
      const paint = r > radius - (tail ? .062 : .16) ? tip : row === 0 ? silver : black;
      for(let j=0;j<sample.length;j++){
        const f=sample[j], theta=(f-.5)*(shaft?0:sweep);
        const along=2*halfWidth*(f-.5), flap=tail ? 0 : .065*(r/radius)**2;
        // Give the blade a visible leading ridge and thickness. A flat
        // blur sheet disappeared edge-on from the approach trail.
        const core = Math.abs(f-.5) < .04;
        const camber = core ? (f < .5 ? 1 : -1)*chord*.083 : 0;
        const alpha = shaft ? 1 : core ? .91 : Math.min(.61,weight,Math.min(f,1-f)*width/(2*halfWidth));
        const i=h.vertex(s*r*Math.cos(theta),flap+camber,s*(r*Math.sin(theta)+along),paint,alpha);
        if(row && j) h.quad(i-1-sample.length, i-sample.length, i, i-1);
      }
    }
  }
  const rotor = h.mesh();
  if (tail) rotor.rotation.z = Math.PI/2;
  return rotor;
}

/** One soft batch anchors the belly and skids in the pad lamps' light.
 * The slab is level. Draw only when the aircraft is over the paint. */
export function skidContact() {
  const h = ribbons('Skid contact'), ink = new THREE.Color(0x060704);
  function patch(cx: number, cz: number, x: number, z: number, shade: number) {
    const samples = [-1,-.53,0,.53,1];
    for (const [row,v] of samples.entries()) for (const [col,u] of samples.entries()) {
      const alpha=shade*(1-Math.min(1,u*u+v*v))**2;
      const i=h.vertex(cx+u*x,0,cz+v*z,ink,alpha);
      if(row&&col)h.quad(i-6,i-5,i,i-1);
    }
  }
  patch(0,1.92,2.24,3.54,.39);
  for (const x of [-.95,.95]) {
    patch(x,1.65,.21,1.97,.47);
    for(const z of [.95,2.45]) patch(x,z,.146,.414,.77);
  }
  const shadow = h.mesh();
  shadow.material.polygonOffset=true;
  shadow.material.polygonOffsetFactor=-1; shadow.material.polygonOffsetUnits=-1;
  shadow.visible=false;
  return shadow;
}

/** Wind lifts the loose needles and leaves over the slab. Seed each
 * trajectory once, so a dropped frame never produces a burst of debris. */
export function downwash() {
  const h = ribbons('Rotor wash');
  let seed = 907;
  const rand = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296;
  const colours = [0x514b34, 0x716447, 0x5e572e, 0x423e28, 0x493720].map(c=>new THREE.Color(c));
  const leaves = Array.from({length: 68}, (_,j) => {
    const colour = colours[j % colours.length];
    for (let i=0; i<4; i++) h.vertex(0,0,0,colour,0);
    const k=j*4;
    h.quad(k,k+1,k+2,k+3);
    return { start:rand(), angle:rand()*TAU, base:1.75+rand()*2.2, speed:.59+rand()*.63,
      rise:.12+rand()**2*.94, length:.021+rand()*.054, width:.006+rand()*.019 };
  });
  const mesh = h.mesh(), g=mesh.geometry;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(),6.2);
  const p = g.getAttribute('position') as THREE.BufferAttribute, c = g.getAttribute('color') as THREE.BufferAttribute;
  p.setUsage(THREE.DynamicDrawUsage); c.setUsage(THREE.DynamicDrawUsage);
  mesh.visible = false;
  function update(time: number, height: number) {
    mesh.visible = height < 9;
    if (!mesh.visible) return;
    mesh.position.y = -height;
    mesh.material.opacity = .8*(1-THREE.MathUtils.smoothstep(height,1.5,9));
    for(let i=0;i<leaves.length;i++){
      const {start,angle,base,speed,rise,length,width}=leaves[i], t=(time*speed+start)%1;
      const a=angle+t*.57, sa=Math.sin(a), ca=Math.cos(a), r=base+(5.89-base)*t;
      const arc=4*t*(1-t), twist=TAU*(start+t*2);
      const x=sa*r, y=.047+arc*rise*(.83+.17*Math.sin(twist)), z=ca*r;
      const dx=sa*length, dy=length*.56*Math.sin(twist), dz=ca*length, w=width*Math.cos(twist);
      const j=i*4;
      p.setXYZ(j,x-dx,y-dy,z-dz);
      p.setXYZ(j+1,x+ca*w,y+width*Math.sin(twist),z-sa*w);
      p.setXYZ(j+2,x+dx,y+dy,z+dz);
      p.setXYZ(j+3,x-ca*w,y-width*Math.sin(twist),z+sa*w);
      for (let k=0;k<4;k++) c.setW(j+k,Math.min(1,arc*2.7));
    }
    p.needsUpdate = c.needsUpdate = true;
  }
  return {mesh,update};
}
