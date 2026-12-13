import * as THREE from 'three';
import { handRig, seatPads, type Digit, type HandPose } from './hand-rig';

const { smoothstep, lerp }=THREE.MathUtils;
const tau=Math.PI*2;
const X=new THREE.Vector3(1,0,0), DOWN=new THREE.Vector3(0,-1,0);
const SKIN=0x5a554d, BACK=0x41494b, SEAM=0x2d3030, SIDES=0x393932, PAD=0x4c4941;
const colors=new Map<number,THREE.Color>();
const signed=(a:number,p:number)=>Math.sign(a)*Math.pow(Math.abs(a),p);
type Ring=number[];
export type HandDetail='remote'|'close';

/** One continuous glove from the wrist seam to all five fingertips. The palm
 * has a radial opening for the thumb and three shared webs between the fingers.
 * Local +Y is the forearm, -Y the open digits and +Z the little-finger side. */
export function buildHand(pose:HandPose,detail:HandDetail='remote') {
  const rig=handRig(pose),close=detail==='close', q=close?4:2;
  const holding=pose!=='open'&&pose!=='idle';
  const pos:number[]=[],rgb:number[]=[],uv:number[]=[],press:number[]=[],ix:number[]=[];
  const seams:number[][]=[];
  const base=(id:number)=>new THREE.Vector3().fromArray(pos,id*3);
  function point(v:THREE.Vector3,color:number,shade:number,u:number,w:number,weight=0) {
    const n=pos.length/3;
    let c=colors.get(color);
    if(!c) { c=new THREE.Color(color); colors.set(color,c); }
    pos.push(v.x,v.y,v.z);
    const gain=shade*(1+.035*Math.sin(v.x*.44+v.z*.97)+.027*Math.cos(v.y*.73));
    rgb.push(c.r*gain,c.g*gain,c.b*gain);
    uv.push(u/32,w/32);press.push(Math.round(255*weight));
    return n;
  }
  function link(a:Ring,b:Ring,from=0,to=0) {
    for(let i=0;i<a.length;i++) {
      if(i>=from&&i<to)continue;
      const j=(i+1)%a.length;
      ix.push(a[i],a[j],b[i],a[j],b[j],b[i]);
    }
  }
  function cap(r:Ring,v:THREE.Vector3,reverse=false,weight=0) {
    const centre=point(v,PAD,.86,v.z,v.y,weight);
    for(let i=0;i<r.length;i++) {
      const a=r[i],b=r[(i+1)%r.length];
      if(reverse)ix.push(b,a,centre);else ix.push(a,b,centre);
    }
  }

  // Distal palm. The middle knuckle rises above the others and the heel of
  // the little finger draws in towards the palm as the arch descends.
  const knuckles=rig.digits.map(d=>d.joints[0]), count=q*10;
  const squeeze=pose==='jerry'?.87:1;
  const endZ=[-44.6,-21.8,.4,21.9,41.3].map(z=>z*squeeze),target:THREE.Vector3[]=[];
  for(let i=0;i<4;i++) {
    const v=knuckles[i],r=rig.digits[i].radius;
    const dorsal=v.x+r*1.27,inner=v.x-r*1.26;
    for(let j=0;j<=q;j++) {
      const z=lerp(endZ[i],endZ[i+1],j/q), dome=Math.sin(Math.PI*j/q);
      target[i*q+j]=new THREE.Vector3(dorsal-1.6+1.6*dome,v.y+10,z);
      target[(9-i)*q-j]=new THREE.Vector3(inner+.9-.9*dome,v.y+10,z);
    }
  }
  for(const start of [4*q,9*q]) {
    const a=target[start],b=target[(start+q)%count];
    for(let j=1;j<q;j++) {
      const f=j/q,p=a.clone().lerp(b,f);
      p.z+=(start===4*q?1:-1)*Math.sin(Math.PI*f)*2.5;
      target[start+j]=p;
    }
  }
  for(let i=1;i<4;i++)for(const j of [i*q,(9-i)*q])target[j].lerpVectors(target[j-1],target[j+1],.5);
  const rows=close?[-.1,0,.11,.21,.33,.46,.58,.7,.79,.87,.94,1]:[-.1,0,.13,.34,.54,.7,.87,1];
  const shift=holding?q:0;
  const start=2,finish=close?8:5,first=8*q-shift,last=count-1-shift;
  const palm:Ring[]=[];
  for(let k=0;k<rows.length;k++) {
    const ring:Ring=[],t=rows[k],wide=smoothstep(t,-.06,.56),distal=smoothstep(t,.46,1);
    for(let j=0;j<count;j++) {
      if(k>start&&k<finish&&j>first&&j<last)continue;
      const a=(j-2*q)*tau/count,co=Math.cos(a),si=Math.sin(a);
      const thenar=Math.max(0,-co)*Math.max(0,-si)*Math.sin(Math.PI*t);
      const x=signed(co,.78)*(19.5-2*wide)-thenar*9+Math.cos(3*a)*.69;
      const z=signed(si,.88)*(30+11.8*wide);
      const p=new THREE.Vector3(lerp(x,target[j].x,distal),
        -83*t+(target[j].y+83)*distal,lerp(z,target[j].z,distal));
      const crease=Math.sin(t*23+si*2)*Math.max(0,-co);
      p.x+=crease*1.25;
      const patch=t<.05||t>.65&&t<.77&&co>.32;
      ring[j]=point(p,patch?SEAM:co<-.24?SKIN:co>.31?BACK:SIDES,1-.16*crease,p.z,p.y);
    }
    const cut=k>start&&k<=finish;
    if(k)link(palm[k-1],ring,cut?first:0,cut?last:0);
    palm.push(ring);
  }
  cap(palm[0],new THREE.Vector3(0,8.3,0),true);
  const edge=palm[palm.length-1],roots:Ring[]=[[],[],[],[]];
  for(let i=0;i<4;i++)for(let j=0;j<=q;j++) {
    roots[i][j]=edge[i*q+j];
    roots[i][2*q+j]=edge[(8-i)*q+j];
  }
  for(let j=0;j<=q;j++) {
    roots[3][q+j]=edge[4*q+j];
    roots[0][(3*q+j)%(4*q)]=edge[(9*q+j)%count];
  }
  for(let i=0;i<3;i++) {
    const a=base(roots[i][q]),b=base(roots[i][2*q]);
    for(let j=1;j<q;j++) {
      const f=j/q,p=a.clone().lerp(b,f);
      p.y-=8*Math.sin(f*Math.PI);
      const id=point(p,SEAM,.67,p.z,p.y);
      roots[i][q+j]=roots[i+1][4*q-j]=id;
    }
  }
  const socket:Ring=[];
  for(let j=first;j<last;j++)socket.push(palm[start][j]);
  for(let k=start;k<finish;k++)socket.push(palm[k][last]);
  for(let j=last;j>first;j--)socket.push(palm[finish][j]);
  for(let k=finish;k>start;k--)socket.push(palm[k][first]);
  if(close) {
    seams.push([...socket,socket[0]]);
    seams.push(palm.slice(1).map((ring,k)=>ring[5*q+3+(k<5?2:0)]));
    seams.push(palm[6].slice(0,4*q+1));
    seams.push(palm[8].slice(5*q,7*q+1));
    seams.push(palm.slice(1,8).map((ring,k)=>ring[4*q-(k<3?2:1)]));
    if(pose==='torch'){
      seams.push(palm.slice(1,9).map((ring,k)=>ring[k<4?5:6]));
      seams.push(palm[8].slice(0,4*q));
      seams.push(palm.slice(2,8).map((ring,k)=>ring[2*q+3+(k<2?2:0)]));
    }
  }

  // Swept pad sections follow the joint arcs. The outer skin stretches round
  // each bend while the palm side compresses into a narrow transverse fold.
  const ranges:[number,number][]=[];
  function digit(d:Digit,root:Ring,thumb:boolean) {
    const begin=pos.length/3;
    const {joints:b,radius:r}=d,n=root.length;
    const loops:Ring[]=[];
    const dirs=b.slice(1).map((v,i)=>v.clone().sub(b[i]).normalize());
    let prev=root;
    const tangent=thumb?dirs[0].clone():DOWN.clone();
    const u=X.clone().projectOnPlane(tangent).normalize();
    const v=new THREE.Vector3().crossVectors(tangent,u),turn=new THREE.Quaternion();
    let phase=-Math.PI*.25;
    if(thumb) {
      // Match the angular order of the opening even in full opposition.
      let c=0,s=0;
      for(let j=0;j<n;j++) {
        const a=base(root[j]).sub(b[0]),t=Math.atan2(a.dot(v),a.dot(u))-j*tau/n;
        c+=Math.cos(t);s+=Math.sin(t);
      }
      phase=Math.atan2(s,c);
    }
    let distance=0;
    const previous=b[0].clone();
    function section(at:THREE.Vector3,dir:THREE.Vector3,width:number,shade=1,inside=1,tip=false) {
      u.applyQuaternion(turn.setFromUnitVectors(tangent,dir)).normalize();
      tangent.copy(dir);v.crossVectors(tangent,u).normalize();
      distance+=at.distanceTo(previous);previous.copy(at);
      const ring:Ring=[];
      const weight=thumb&&pose==='torch'?smoothstep(distance,26,63):0;
      for(let j=0;j<n;j++) {
        const a=phase+j*tau/n,co=Math.cos(a),si=Math.sin(a);
        const pad=!thumb&&!tip&&co>.37&&distance<19;
        // The soft lining compresses into the handle. Seat the pads slightly
        // inside it so even the coarser hiker mesh shows a firm grip.
        const padded=r+(holding?.85:0);
        const radial=signed(co,.86)*padded*width*(co<0?inside:1)+(pad?1.1:0);
        const side=signed(si,.88)*padded*width*(thumb?.9:.935*squeeze);
        const p=at.clone().addScaledVector(u,radial).addScaledVector(v,side);
        const panel=tip?PAD:pad?SEAM:co<-.3?SKIN:co>.34?BACK:SIDES;
        const fold=1-.28*Math.pow(Math.abs(si),6);
        ring[j]=point(p,panel,shade*fold,side,distance,weight);
      }
      link(prev,ring);prev=ring;
      if(close)loops.push(ring);
    }
    if(thumb) {
      section(b[0].clone().addScaledVector(dirs[0],26),dirs[0],1.34,.91);
      if(close)section(b[0].clone().addScaledVector(dirs[0],32),dirs[0],1.17);
    } else {
      section(b[0],DOWN.clone().add(dirs[0]).normalize(),1.04,1.08);
      section(b[0].clone().addScaledVector(dirs[0],12),dirs[0],.99);
      if(close)section(b[0].clone().addScaledVector(dirs[0],20),dirs[0],.975,.91);
    }
    for(let joint=1;joint<=2;joint++) {
      const a=dirs[joint-1],bent=dirs[joint],angle=a.angleTo(bent);
      const length=b[joint].distanceTo(b[joint+1]);
      const width=joint===1?.93:.83;
      const span=Math.min(length*(joint===1?.48:.40),Math.max(3,r*width*1.09*Math.tan(angle/2)));
      const start=b[joint].clone().addScaledVector(a,-span);
      const radius=angle>.001?span/Math.tan(angle/2):Infinity;
      const inward=bent.clone().addScaledVector(a,-a.dot(bent)).normalize();
      const arcSteps=close?6:2;
      for(let j=0;j<=arcSteps;j++) {
        const f=j/arcSteps,t=f*angle,fold=Math.sin(f*Math.PI);
        const p=isFinite(radius)?start.clone().addScaledVector(a,radius*Math.sin(t)).addScaledVector(inward,radius*(1-Math.cos(t)))
          :start.clone().addScaledVector(a,2*span*f);
        const direction=a.clone().multiplyScalar(Math.cos(t)).addScaledVector(inward,Math.sin(t)).normalize();
        const inner=Math.min(1,radius/(r*width*1.11))*(1-fold*.08);
        section(p,direction,width*(1+.047*fold),j===arcSteps/2?.76:1,inner);
      }
      if(close&&joint===1)section(b[1].clone().lerp(b[2],.54),dirs[1],.87);
    }
    const size=r*.79;
    for(const f of close?[0,.36,.67,.87,.97]:[0,.62,.92]) {
      const p=b[3].clone().addScaledVector(dirs[2],-size*(1-f));
      section(p,dirs[2],.79*Math.sqrt(1-f*f),1,1,true);
    }
    cap(prev,b[3],false,thumb&&pose==='torch'?1:0);
    if(close) {
      const along=(theta:number)=>((Math.round((theta-phase)*n/tau)%n)+n)%n;
      for(const a of thumb?[1.21,-1.16]:[pose==='torch'?-.9:1.23])seams.push(loops.slice(0,-5).map(row=>row[along(a)]));
      const capSeam=loops[loops.length-6];
      seams.push(Array.from({length:Math.floor(n/2)+1},(_,i)=>capSeam[along((i/n-.25)*tau)]));
    }
    ranges.push([begin,pos.length/3]);
  }
  for(let i=0;i<4;i++)digit(rig.digits[i],roots[i],false);
  digit(rig.thumb,socket,true);
  // Relax the sewn transitions where each finger meets the shared web. No
  // joints move, and the softer surface keeps a curled knuckle from looking square.
  const degree=new Uint8Array(pos.length/3),sum=new Float32Array(pos.length);
  for(let i=0;i<ix.length;i+=3)for(let k=0;k<3;k++){
    const a=ix[i+k],b=3*ix[i+(k+1)%3];degree[a]++;
    sum[a*3]+=pos[b];sum[a*3+1]+=pos[b+1];sum[a*3+2]+=pos[b+2];
  }
  for(let i=0;i<pos.length;i++){
    const d=degree[Math.floor(i/3)];
    if(d)pos[i]=lerp(pos[i],sum[i]/d,close?.32:.17);
  }
  seatPads(pose,pos);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos.map(a=>a*.001),3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  geometry.setAttribute('thumbPad',new THREE.Uint8BufferAttribute(press,1,true));
  geometry.setIndex(ix);geometry.computeVertexNormals();
  return {...rig,geometry,ranges,seams};
}
