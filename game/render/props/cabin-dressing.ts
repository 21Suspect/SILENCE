import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { createSlice, type Slice } from '../../core/time-slice';
import type { GpuWarmup } from '../gpu/gpu-warmup';
import { glowTexture } from './glow';
import { patchInterior } from './prop-materials';

// Dimensions are in cabin.glb space (tools/assets/world-v2/models_cabin.py). The few thin additions
// come with the cabin, so no extra model fetch or simulation state is needed. One surface atlas lets
// the whole room, including the exterior badge, use one of the existing indoor pickup materials.
const SIZE = 768;
const tiles = {
  warning: [4, 4, 248, 312], ledger: [260, 4, 212, 312], badge: [480, 4, 156, 176],
  rope: [644, 4, 120, 176], wood: [480, 188, 284, 128], coat: [4, 324, 218, 440],
  mat: [230, 324, 344, 186], book: [230, 518, 344, 246], bark: [582, 324, 182, 104],
  print: [582, 436, 182, 106], ash: [582, 550, 182, 102], iron: [582, 660, 82, 104], trim: [672, 660, 92, 104],
} as const;
type Tile = keyof typeof tiles;
type Point = [number, number, number];
type Stroke = [number, number][];
const tau = Math.PI * 2;

function sequence(seed: number) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

function* paintAtlas(slice: Slice): Generator<void, THREE.Texture> {
  function fallback() {
    const t=new THREE.DataTexture(new Uint8Array([105,83,60,255]),1,1);
    t.colorSpace=THREE.SRGBColorSpace; t.needsUpdate=true; return t;
  }
  if (typeof document === 'undefined') return fallback();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext?.('2d');
  if (!context) return fallback();
  const c = context;
  const rand = sequence(484);
  function paint(id: Tile, colour: string, draw: (w: number, h: number) => void) {
    const [x, y, w, h] = tiles[id];
    c.save();
    c.translate(x, y);
    c.beginPath(); c.rect(-4, -4, w + 8, h + 8); c.clip();
    c.fillStyle = colour; c.fillRect(-4, -4, w + 8, h + 8);
    draw(w, h);
    c.restore();
  }
  function line(color: string, weight: number, points: Stroke) {
    c.strokeStyle = color; c.lineWidth = weight; c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.stroke();
  }
  function stain(x: number, y: number, radius: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color); g.addColorStop(1, 'transparent');
    c.fillStyle = g; c.fillRect(x-radius,y-radius,radius*2,radius*2);
  }
  function flecks(w: number, h: number, count: number, dx: number, dy: number) {
    for (const colour of ['#170d0638','#e7d9ba24']) {
      c.fillStyle=colour; c.beginPath();
      for (let i=0;i<count/3;i++) c.rect(rand()*w,rand()*h,.55+rand()*dx,.55+rand()*dy);
      c.fill();
    }
  }
  function paper(w: number, h: number) {
    for (let i = 0; i < 13; i++) stain(rand()*w,rand()*h,14+rand()*74,'#673c1b33');
    for (let y = 16; y < h; y += 14) line('#5c787956',.85,[[0,y],[w,y]]);
    line('#97472e6b',1.2,[[22,0],[22,h]]);
    line('#50321743',2,[[0,h*.53],[w,h*.51]]);
    line('#fff5cc80',1,[[0,h*.53+1],[w,h*.51+1]]);
    for (const x of [0,w]) stain(x,h,72,'#603717ad');
    flecks(w,h,340,2,1.3);
  }
  function journal(x: number, y: number, rows: string[]) {
    c.font='italic 13px "Segoe Print", Georgia, serif'; c.fillStyle='#3d3024';
    rows.forEach((text,i)=>{
      c.save(); c.translate(x+rand()*4,y+i*14); c.rotate(rand()*.044-.029); c.fillText(text,0,0,131); c.restore();
    });
  }

  // An uneven grease-pencil hand, including the second pass over strokes. No dependence on a
  // particular handwriting font being installed on the player's machine.
  c.lineCap = c.lineJoin = 'round';
  paint('warning','#d9c999',(w,h) => {
    paper(w,h);
    const hand: Record<string, number[][]> = {
      A:[[0,10,3,0,6,10],[1,6,5,6]], B:[[0,10,0,0,4,0,6,2,5,4,1,5,5,5,6,8,4,10,0,10]],
      D:[[0,10,0,0,4,1,6,4,5,8,3,10,0,10]], E:[[6,0,0,0,0,10,6,10],[0,5,4,5]],
      H:[[0,0,0,10],[6,0,6,10],[0,6,6,5]], I:[[1,0,5,0],[3,0,3,10],[1,10,5,10]],
      L:[[0,0,0,10,6,10]], N:[[0,10,0,0,6,10,6,0]], O:[[3,0,1,1,0,7,1,10,5,10,6,4,5,1,3,0]],
      R:[[0,10,0,0,4,0,6,2,5,5,1,5,6,10]], S:[[6,1,3,0,1,1,0,3,6,7,5,10,0,10]],
      T:[[-1,0,6,0],[3,0,3,10]], U:[[0,0,0,8,2,10,5,9,6,0]], Y:[[0,0,3,5,6,0],[3,5,3,10]],
      "'":[[3,-1,2,2]], '.':[[2,9,2,10]],
    };
    function words(text: string, left: number, top: number, width: number, height: number, tilt: number) {
      const step = width / text.length;
      for(let i=0;i<text.length;i++) {
        const x=left+i*step, y=top+i*tilt+rand()*4, skew=rand()*6;
        for (const stroke of hand[text[i]] ?? []) {
          const points: Stroke = [];
          for (let j=0;j<stroke.length;j+=2) points.push([x+step*stroke[j]/8+skew*(1-stroke[j+1]/10)+rand(),y+height*stroke[j+1]/10+rand()*1.7]);
          line('#311c14eb',3.3+rand()*1.4,points);
          line('#21130db9',1.1,points.map(([a,b]) => [a+rand()*5-3,b+rand()*3-1]));
        }
      }
    }
    words("IT'S",59,18,119,38,-1.7);
    words('BLIND.',34,77,192,48,-1.6);
    line('#512410ba',3,[[46,137],[119,132],[194,129],[158,133],[51,141]]);
    words('HOLD',65,155,122,34,-1.1);
    words('YOUR',69,198,112,30,-1.8);
    words('BREATH',27,247,205,40,-2.1);
    line('#843b26',4,[[18,298],[99,292],[220,282],[125,293],[59,300]]);
  });

  if (slice.over()) yield;
  // One crest on the porch and on the logbook makes the two belong to the same trail crew.
  paint('badge','#253c36',(w,h) => {
    const ivory = '#c9bc90';
    line(ivory,3,[[9,25],[78,8],[147,25],[145,106],[132,131],[78,167],[24,131],[11,106],[9,25]]);
    line(ivory,3,[[23,92],[51,60],[65,77],[83,49],[117,91],[129,77],[140,92]]);
    for (let i=0;i<8;i++) {
      const x=26+i*14, y=98+3*Math.sin(i), height=12+rand()*20;
      c.beginPath(); c.moveTo(x,y-height); c.lineTo(x-6,y); c.lineTo(x+6,y); c.closePath(); c.fillStyle=ivory; c.fill();
    }
    for (let i=0;i<3;i++) line(ivory,1.4,[[26+i*5,104+i*5],[73,106+i*5],[131-i*6,104+i*5]]);
    c.fillStyle=ivory; c.textAlign='center'; c.font='bold 17px Georgia, serif';
    c.fillText('TRAIL CREW',78,44,124); c.font='bold 24px Georgia, serif'; c.fillText('04',78,143);
    flecks(w,h,560,2.4,2.6);
  });
  paint('ledger','#b5ad88',(w,h) => {
    paper(w,h);
    c.drawImage(canvas,480,4,156,176,25,11,45,51);
    c.fillStyle='#41422d'; c.font='bold 18px Georgia, serif'; c.fillText('Field register',78,35,126);
    c.font='12px Georgia, serif'; c.fillText('RIDGE SECTION',80,51);
    for(const x of [84,140,188]) line('#67523993',1,[[x,70],[x,295]]);
    c.font='bold 11px Georgia, serif';
    c.fillText('NAME',28,83); c.fillText('OUT',92,83); c.fillText('IN',155,83);
    c.font='italic 12px Georgia, serif';
    const crew=['R. Bell','T. Reese','D. Hale','K. Park'];
    for(let i=0;i<12;i++){
      const y=99+14*i;
      c.fillText(crew[i%4],27+rand()*4,y,49); c.fillText(['06.40','07.15','05.30'][Math.floor(i/4)],91+rand()*3,y);
      if (i<9) line('#3f422dea',1.8,[[155,y-3],[160,y],[170,y-8]]);
    }
    for(let i=0;i<3;i++) line('#87391cd1',2,[[150,222+i*14],[179,221+i*14]]);
    stain(185,282,66,'#6b381974');
  });
  if (slice.over()) yield;
  paint('book','#d0bf94',(w,h) => {
    paper(w,h);
    journal(24,43,['The bell went off','when the bike fell.','It came straight','through the brush.']);
    journal(25,169,['I threw a stone.','Heard it turn.','Then the clicking','started up again.']);
    journal(190,185,['Even the crows','have gone','quiet.']);
    c.save(); c.translate(185,16); c.rotate(-.05);
    c.font='italic 19px Georgia, serif'; c.fillStyle='#48301d'; c.fillText('Still out there.',3,20,132);
    // Damp outline of the cup. A view across the water, drawn before things went wrong.
    c.strokeStyle='#7d4a2664'; c.lineWidth=2; c.beginPath(); c.ellipse(111,118,48,53,-.2,0,tau); c.stroke();
    line('#393123c8',1.7,[[3,93],[17,70],[26,77],[48,56],[81,83],[98,77],[118,85],[142,67]]);
    for(let i=0;i<29;i++) {
      const x=i*5, y=104-rand()*16;
      line('#393123ce',1.4,[[x-3,106],[x,y-8],[x+4,106],[x,95],[x,110]]);
      line('#493720a2',1,[[x,112+rand()*27],[x+14,113+rand()*26]]);
    }
    c.restore(); stain(168,127,82,'#4e331c50');
    for (let i=0;i<7;i++) line('#43302048',1.3,[[166+i,0],[171+i,116],[168+i,h]]);
  });
  paint('print','#b2a488',(w,h) => {
    // A faded print of the crew at the water's edge. The register gives the four names.
    stain(82,40,59,'#fff2c8a9');
    for (const [layer,colour] of ['#847969','#5d564d','#46443a'].entries()) {
      c.fillStyle=colour; c.beginPath(); c.moveTo(-2,59);
      for (let x=-2;x<w+4;x+=2) {
        const ridge=36+layer*7+Math.sin(x*.067-layer)*6+Math.cos(x*.113)*3;
        c.lineTo(x,ridge+rand()*5);
      }
      c.lineTo(w+4,60); c.fill();
    }
    for (let i=0;i<89;i++) {
      const x=rand()*w, y=60+rand()*21;
      line('#51473888',.8,[[x,y],[x+rand()*31,y+.5]]);
    }
    const dark='#332f29';
    for(const x of [3,20,164,179]) {
      line(dark,3,[[x,-2],[x,87]]);
      for(let y=2+rand()*11;y<59;y+=3) line(dark,2,[[x-y*(.19+rand()*.16),y+rand()*8],[x,y-6],[x+y*(.14+rand()*.12),y+rand()*9]]);
    }
    for(const [x,y,lean] of [[59,41,2],[79,37,-1],[98,45,1],[117,39,-2]]) {
      c.fillStyle=dark; c.beginPath(); c.ellipse(x+lean,y,4.2,5,.06,0,tau); c.fill();
      line(dark,4,[[x+lean,y],[x,y+8]]);
      if(x===59||x===117) line(dark,2,[[x-5,y-2],[x+5+lean,y-3]]);
      line(dark,13,[[x,y+11],[x+1,67]]);
      line(dark,5,[[x-9,66],[x-8,y+12],[x,y+8],[x+8,y+11],[x+9,66]]);
      line(dark,6,[[x-5,86],[x,63],[x+5,86]]);
    }
    c.fillStyle=dark; c.beginPath(); c.moveTo(-3,110);
    for(let x=-3;x<=w+4;x+=2)c.lineTo(x,75+10*Math.sin(x*.017)+rand()*3);
    c.lineTo(w+3,110); c.fill();
    for(const x of [0,w]) stain(x,42,66,'#211d18cb');
    line('#f4e9ce76',.8,[[124,0],[129,21],[128,23],[130,42]]);
    flecks(w,h,373,1,.6);
  });
  if (slice.over()) yield;
  paint('mat','#a78054',(w,h) => {
    for(let i=0;i<42;i++) stain(rand()*w,rand()*h,34+rand()*43,'#361e113a');
    for(let y=1;y<h;y+=4) line('#2d1f1593',1.8,[[0,y],[w,y]]);
    for(let x=0;x<w;x+=3) line('#c1a47e6c',1,[[x,0],[x+2,h]]);
    for (const x of [18,25,w-18,w-25]) line('#35271cb0',3,[[x,0],[x,h]]);
    for (const [x,y,a] of [[137,89,.3],[237,39,-.32],[91,191,-.35]]){
      c.save(); c.translate(x,y); c.rotate(a);
      for(let i=-5;i<=5;i++) {
        if(i===2) continue;
        for(const side of [-1,1]) {
          const u=18-i*i*.27,v=i*9;
          line('#261b1196',6,[[3*side,v+1],[side*u,v-4]]);
        }
      }
      stain(0,0,45,'#22191379'); c.restore();
    }
    flecks(w,h,2100,1.3,1.9);
  });
  if (slice.over()) yield;
  paint('wood','#6d5038',(w,h) => {
    for (let i=0;i<290;i++) {
      const x=rand()*w, y=rand()*h, d=rand()*94;
      line(i%4?'#2d1b1042':'#ceb99144',.5+rand(),[[x,y],[x+d*.4,y+1],[x+d,y-rand()*3]]);
    }
    for (let y=0;y<4;y++) line('#311c10bd',.65,[[0,y*31],[104,y*31+1],[155,y*31],[w,y*31]]);
    flecks(w,h,490,3,1);
  });
  if (slice.over()) yield;
  paint('coat','#ab6f2e',(w,h) => {
    // Creases collect dirt where the coat is bent at the elbows or tucked at the waist.
    for(let i=0;i<34;i++) {
      const x=rand()*w, y=145+rand()*184, dx=rand()*137-68, dy=rand()*65-32;
      line('#41271132',3,[[x,y],[x+dx*.7,y+dy],[x+dx,y+dy*.9]]);
      line('#f1c4852e',2,[[x,y+3],[x+dx*.7,y+dy+2],[x+dx,y+dy*.9]]);
    }
    for(let i=0;i<29;i++) stain(rand()*w,rand()*h,25+rand()*71,'#331a0b48');
    for(let i=0;i<14;i++) stain(rand()*w,h,rand()*61,'#28191199');
    for (const y of [111,122,h-12]) {
      line('#3f281695',3,[[0,y],[w,y+3]]);
      line('#d0b680a1',1,[[0,y+1],[w,y+5]]);
    }
    flecks(w,h,1030,.9,1.5);
  });
  paint('rope','#90704b',(w,h) => {
    for(let x=-h;x<w;x+=6) {
      line('#3525199e',2,[[x,0],[x+h,h]]);
      line('#dfca9d96',1,[[x+2,0],[x+h+2,h]]);
    }
    flecks(w,h,520,.8,1.1);
  });
  if (slice.over()) yield;
  paint('ash','#39322c',(w,h) => {
    for(let i=0;i<45;i++) stain(rand()*w,rand()*h,rand()*41,'#a8876766');
    flecks(w,h,1600,2,2);
  });
  paint('bark','#473029',(w,h) => {
    for(let i=0;i<205;i++) {
      const x=rand()*w,y=rand()*h,d=rand()*32;
      line(i%3?'#100e0cd4':'#796f5b69',rand()*3,[[x,y],[x+1,y+d*.5],[x-3,y+d]]);
      if(i%3===0)line('#0f0b0ad4',1.4,[[x,y],[x+11,y-1]]);
    }
    flecks(w,h,940,1.5,2);
  });
  paint('iron','#473f33',(w,h)=>flecks(w,h,480,1.4,2));
  paint('trim','#a1906e',(w,h)=>flecks(w,h,480,1.1,1.2));
  if (slice.over()) yield;

  // One small repeated patch of high-frequency grain breaks up flat paint without a readback.
  const grain = document.createElement('canvas');
  grain.width=grain.height=96;
  const g=grain.getContext('2d');
  if (g) {
    const noise=g.createImageData(96,96);
    for(let i=0;i<noise.data.length;i+=4) {
      const v=rand()<.5?14:227;
      noise.data[i]=noise.data[i+1]=noise.data[i+2]=v; noise.data[i+3]=rand()*28;
    }
    g.putImageData(noise,0,0);
    c.fillStyle=c.createPattern(grain,'repeat') ?? 'transparent'; c.fillRect(0,0,SIZE,SIZE);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.name='Cabin | crew ledger, oilskin, hearth'; map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
  return map;
}

function surfaceMaterial(map: THREE.Texture) {
  const size=96, rand=sequence(774);
  const relief=new Uint8Array(size*size*4), finish=new Uint8Array(relief.length);
  for (let i=0;i<relief.length;i+=4) {
    const tooth=rand()-.5;
    relief[i]=128+tooth*68; relief[i+1]=128+(rand()-.5)*68; relief[i+2]=250; relief[i+3]=255;
    finish[i]=finish[i+3]=255; finish[i+1]=214+tooth*60;
  }
  function detail(data: Uint8Array) {
    const t=new THREE.DataTexture(data,size,size);
    t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(8,8);
    t.magFilter=THREE.LinearFilter; t.minFilter=THREE.LinearMipmapLinearFilter; t.generateMipmaps=true;
    t.needsUpdate=true;
    return t;
  }
  const normalMap=detail(relief), rough=detail(finish);
  const m=new THREE.MeshStandardMaterial({map,normalMap,normalScale:new THREE.Vector2(.47,.47),
    side:THREE.DoubleSide,roughnessMap:rough,metalnessMap:rough});
  m.name='Cabin | personal effects'; patchInterior(m); return {surface:m,textures:[map,normalMap,rough]};
}

// A surface is a modest grid in atlas space. Sharing vertices within a sheet leaves soft folds;
// keeping the six faces of a board separate gives it the squared-off edges of rough sawn timber.
class Assembly {
  private xyz: number[]=[];
  private uv: number[]=[];
  private index: number[]=[];

  sheet(tile: Tile, columns: number, rows: number, point: (u: number,v: number) => Point) {
    const [x,y,w,h]=tiles[tile], start=this.xyz.length/3, stride=columns+1;
    for(let j=0;j<=rows;j++) for(let i=0;i<=columns;i++) {
      const u=i/columns, v=j/rows;
      this.xyz.push(...point(u,v));
      this.uv.push((x+w*u)/SIZE,1-(y+h*v)/SIZE);
      if (j&&i) {
        const d=start+j*stride+i, a=d-stride-1;
        this.index.push(a,d-1,d,a,d,a+1);
      }
    }
  }

  shield(outline: Stroke, at: (u: number,v: number) => Point) {
    const [x,y,w,h]=tiles.badge, start=this.xyz.length/3;
    for(const [u,v] of outline) {
      this.xyz.push(...at(u,v)); this.uv.push((x+w*u)/SIZE,1-(y+h*v)/SIZE);
    }
    for(let i=1;i<outline.length-1;i++) this.index.push(start,start+i+1,start+i);
    for(let i=0;i<outline.length;i++) {
      const a=at(...outline[i]), b=at(...outline[(i+1)%outline.length]);
      this.sheet('iron',1,1,(u,v)=>[u?a[0]:b[0],u?a[1]:b[1],a[2]-v*.07]);
    }
  }

  block(tile: Tile, x: number,y: number,z: number,w: number,h: number,d: number) {
    for (const sign of [-1,1]) {
      this.sheet(tile,1,1,(u,v)=>[x+sign*(u-.5)*w,y+(.5-v)*h,z+sign*d/2]);
      this.sheet(tile,1,1,(u,v)=>[x+sign*w/2,y+(.5-v)*h,z-sign*(u-.5)*d]);
      this.sheet(tile,1,1,(u,v)=>[x+sign*(u-.5)*w,y+sign*h/2,z+(v-.5)*d]);
    }
  }

  // A low sided tube swept along a cord, log or peg. The cut ends share the bark atlas.
  pipe(tile: Tile, points: Point[], radius: number, sides=6, end=radius) {
    const path=points.map(p=>new THREE.Vector3(...p)), rows=path.length-1;
    const t=new THREE.Vector3(), s=new THREE.Vector3(), b=new THREE.Vector3(0,0,1), p=new THREE.Vector3();
    const start=this.xyz.length/3;
    this.sheet(tile,sides,rows,(u,v)=>{
      const i=Math.round(v*rows);
      if(u===0) {
        t.subVectors(path[Math.min(i+1,rows)],path[Math.max(0,i-1)]).normalize();
        if(Math.abs(t.dot(b))>.98) b.set(0,1,0);
        s.crossVectors(t,b).normalize(); b.crossVectors(s,t);
      }
      const r=radius+(end-radius)*v;
      p.copy(path[i]).addScaledVector(s,Math.cos(tau*u)*r).addScaledVector(b,Math.sin(tau*u)*r);
      return [p.x,p.y,p.z];
    });
    const tail=start+rows*(sides+1);
    for(let i=1;i<sides-1;i++) this.index.push(start,start+i,start+i+1,tail,tail+i+1,tail+i);
  }

  geometry() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.index); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}

function notices(m: Assembly) {
  // Three scrap boards screwed into the high points of the round logs. Outward is -z in the room.
  for(let i=0;i<3;i++) {
    const y=2.11-i*.217;
    m.block('wood',-2.04,y,2.369,1.07-i*.006,.214,.108);
    for(const x of [-2.526,-1.558]) m.pipe('iron',[[x,y,2.32],[x,y,2.306]],.009,8);
  }
  function tack(tile: Tile,x: number,y: number,w: number,h: number,a: number) {
    const rand=sequence(57), sin=Math.sin(a), cos=Math.cos(a);
    function page(u: number,v: number): Point {
      const dx=(.5-u)*w, dy=(.5-v)*h;
      const curl=.045*Math.pow(v,6)*Math.pow(2*u-1,2)+.002*Math.sin(u*19+.7)*v;
      return [x+cos*dx-sin*dy,y+cos*dy+sin*dx-(v===1?rand()*.009:0),2.311-curl];
    }
    m.sheet(tile,16,8,page);
    for (const u of [.11,.89]) {
      const [x0,y0]=page(u,.053);
      m.pipe('iron',[[x0,y0,2.32],[x0,y0,2.299]],.006,8,.01);
    }
  }
  tack('warning',-1.833,1.9,.43,.548,-.046);
  tack('ledger',-2.282,1.89,.32,.475,.073);

  // The framed print over the wood box is on the other wall, looking towards the bunk.
  m.block('wood',-3.18,1.92,.887,.089,.581,.917);
  m.block('trim',-3.135,1.92,.887,.006,.508,.847);
  // Tuck the print under the rim, clear of the centre where flat layers would fight for depth.
  m.sheet('print',12,6,(u,v)=>[u===0||u===1||v===0||v===1?-3.1324:-3.13,1.92+(.5-v)*.465,.887+(.5-u)*.799]);

  // The matching enamel badge sits on the porch side. Use the actual shield silhouette for the
  // cut edge, and keep the design at its original proportions within that outline.
  m.shield([[0,.09],[.5,0],[1,.09],[1,.64],[.9,.78],[.5,1],[.1,.78],[0,.64]],
    (u,v)=>[-2.25+(u-.5)*.49,1.94+(.5-v)*.553,2.658]);
  for (const x of [-2.41,-2.09]) m.pipe('iron',[[x,2.15,2.61],[x,2.15,2.669]],.009,8);
}

function notebook(m: Assembly) {
  // The three boards of the tabletop are slightly different heights. The leather back settles
  // on the high plank under the tin cup. The spine lifts the open pages clear of the cover.
  m.block('iron',.464,1.207,-.584,.238,.008,.342);
  m.block('trim',.464,1.214,-.584,.227,.009,.331);
  m.sheet('book',22,4,(u,v)=>[
    .464+(v-.5)*.228,1.219+.009*Math.abs(Math.sin(u*tau))+.003*(1-v)*u**8,-.584-(u-.5)*.333,
  ]);
  m.block('iron',.464,1.217,-.584,.226,.005,.004);
  m.pipe('wood',[[.37,1.207,-.787],[.531,1.207,-.809]],.005,6);
  m.pipe('trim',[[.531,1.207,-.809],[.548,1.207,-.811]],.005,6,.0012);
  m.pipe('iron',[[.548,1.207,-.811],[.551,1.207,-.811]],.0012,6,.0004);
}

function threshold(m: Assembly) {
  const rand=sequence(11);
  // The door's bottom rail swings at y=.44 over a floor at .42.
  m.block('iron',-.68,.423,1.775,1.022,.008,.575);
  m.sheet('mat',22,12,(u,v)=>[
    -.68+(.5-u)*1.018,(u===0||u===1 ? .426 : .428+rand()*.001),1.775+(.5-v)*.573,
  ]);
  for(const s of [-1,1]) for(let i=0;i<34;i++) {
    const x=-.68+.505*s, z=1.5+i*.0165;
    m.sheet('rope',1,1,(u,v)=>[x+v*s*(.016+rand()*.026),.426-v*.006,z+u*.006+v*.008]);
  }
}

function oilskin(m: Assembly) {
  const cx=2.365, hook=2.142;
  m.block('wood',2.535,2.12,2.37,1.056,.144,.105);
  for(const x of [2.05,3.019]) m.pipe('iron',[[x,2.124,2.32],[x,2.124,2.307]],.009,8);
  for(const x of [cx,2.87]) {
    m.pipe('wood',[[x,2.09,2.329],[x,hook,2.164]],.019,8,.016);
    m.pipe('wood',[[x,hook-.006,2.184],[x,hook+.002,2.154]],.026,9);
  }
  // Ring sections drape under their own weight, first across the shoulders, then in broad folds.
  type Section = [number,number,number,number,number];
  function cloth(profile: Section[], folds: number, strength: number, columns: number) {
    const from=(u: number,v: number): Point=>{
      const t=v*(profile.length-1), i=Math.min(Math.floor(t),profile.length-2);
      const value=(j: number)=>profile[i][j]+(t-i)*(profile[i+1][j]-profile[i][j]);
      const a=tau*u, fold=strength*(.74*Math.cos(folds*a+Math.sin(v*9))+.46*Math.sin(3*a-v*6));
      return [value(0)+(value(3)+fold*.55)*Math.cos(a),
        value(1)+fold*v+.015*Math.cos(a+.45)*v,
        value(2)+(value(4)+fold)*Math.sin(a)];
    };
    m.sheet('coat',columns,profile.length-1,from);
    return from;
  }
  const body=cloth([
    [cx,2.145,2.225,.041,.034],[cx,2.075,2.224,.072,.044],
    [2.353,1.952,2.223,.149,.062],[2.35,1.875,2.222,.17,.072],
    [2.33,1.77,2.223,.176,.074],[2.339,1.548,2.23,.167,.071],
    [2.359,1.45,2.215,.185,.092],[2.37,1.224,2.221,.198,.087],
    [2.36,1.118,2.226,.218,.088],[2.34,1.013,2.222,.223,.095],
  ],7,.022,40);
  // Drooped hood, storm flap and a few tarnished press studs.
  const hood=cloth([
    [cx,2.161,2.223,.025,.021],[2.363,2.096,2.188,.054,.03],
    [2.33,2.043,2.151,.083,.043],[2.296,1.958,2.136,.09,.04],
    [2.266,1.872,2.141,.053,.025],[2.252,1.841,2.143,.012,.009],
  ],4,.014,20);
  m.pipe('wood',[hood(.7,0),hood(.7,.2),hood(.75,.4),hood(.8,.6),hood(.85,.8),hood(.8,1)],.0035,5);
  const placket=(u: number,v: number): Point=>{
    const [x,y,z]=body(.75,v); return [x+.015-u*.03,y,z-.006];
  };
  m.sheet('wood',1,9,placket);
  for(let i=3;i<9;i++) {
    const [x,y,z]=placket(.5,i/9); m.pipe('iron',[[x,y,z+.004],[x,y,z-.003]],.006,8);
  }
  for(const side of [-1,1]) {
    const s=side, loose=s<0, edge=cx+s*.177;
    // Patch pockets sewn into the lower half of the same cloth, following its existing folds.
    const pocket=(u: number,v: number): Point=>{
      const [x,y,z]=body(((loose?25:32)+u*3)/40,(6+v*2)/9);
      return [x,y,z-(v===1?-.002:.012)];
    };
    m.sheet('coat',3,2,pocket);
    m.pipe('wood',[pocket(0,0),pocket(1/3,0),pocket(2/3,0),pocket(1,0)],.005);
    const arm=cloth([
      [cx+s*.097,1.974,2.222,.031,.034],[edge,1.855,2.208,.066,.059],
      [edge+s*.025,1.778,2.197,.072,.054],[edge+s*.044,1.637,2.188,.064,.043],
      [edge+s*.036,1.54,2.158,.057,.046],[edge+s*.028,1.491,2.147,.062,.047],
      [edge+(loose?-.018:.008),loose?1.315:1.36,2.112,.054,.038],
      [edge+(loose?-.015:-.023),loose?1.227:1.282,2.113,.047,.03],
      [edge+(loose?-.01:-.032),loose?1.196:1.244,2.116,.05,.026],
    ],5,.012,16);
    m.sheet('trim',16,1,(u,v)=>{
      const [x,y,z]=arm(u,.312+v*.03);
      const edge=u===0||u===1?-.003:.002;
      return [x+edge*Math.cos(tau*u),y,z+edge*Math.sin(tau*u)];
    });
  }

  // The loops of the line sit over the second peg, held together by three frapping turns.
  for(let i=0;i<6;i++) {
    const path: Point[]=[];
    for(let j=0;j<=22;j++) {
      const a=tau*j/22, k=(1-Math.cos(a))/2;
      path.push([2.87+(.127+.005*i)*Math.sin(a)*(.46+k)+.02*k,2.155-k*(.576+.025*i),
        2.203+i*.015+.012*Math.sin(2*a+i*.72)+.014*k]);
    }
    m.pipe('rope',path,.009);
  }
  for(let i=0;i<3;i++) {
    const path: Point[]=[];
    for(let j=0;j<=12;j++) {
      const a=tau*j/12;
      path.push([2.872+.097*Math.cos(a),1.984+i*.017,2.241+.064*Math.sin(a)]);
    }
    m.pipe('rope',path,.009);
  }
  m.pipe('rope',[[2.86,2.008,2.18],[2.908,1.91,2.192],[2.924,1.79,2.208],[2.913,1.73,2.19]],.009);
}

function hearth(m: Assembly, hot: Assembly) {
  const rand=sequence(59);
  // The split wood in the box only comes halfway up its sides. A few rounds stacked on that
  // uneven surface crest the rim, so the box reads as full from across the room.
  for(const [y,z,r] of [[.692,.376,.064],[.652,.526,.063],[.738,.69,.067],[.757,.476,.061],[.766,.576,.06]]) {
    m.pipe('wood',[[-3.063+rand()*.028,y,z],[-2.64-rand()*.043,y,z+.017]],r,8,r*.94);
  }
  // There is a 4 cm step between the soot floor and the lip of the stone hearth. Build the
  // remains of the fire just in front of the rear masonry that obscures the old burnt logs.
  m.pipe('bark',[[-3.243,.508,-.924],[-3.244,.508,-.554],[-3.245,.505,-.187]],.081,13,.078);
  m.pipe('bark',[[-3.08,.536,-.9],[-3.076,.537,-.645],[-3.077,.54,-.216]],.068,11,.071);
  m.pipe('bark',[[-3.158,.618,-.813],[-3.163,.618,-.51],[-3.169,.617,-.327]],.059,12,.06);
  // Glowing seams sit partway into the char. Only the exposed edges catch the light.
  for(const [x,y,z,span,r] of [[-3.077,.537,-.894,.65,.067],[-3.162,.618,-.81,.464,.058]]) {
    for(let i=0;i<15;i++) {
      const along=z+rand()*(span-.062), a=rand()*2.2-.84, step=.004+rand()*.013;
      const seam: Point[]=[[x+(r-.012)*Math.cos(a),y+(r-.012)*Math.sin(a),along]];
      for(let j=0;j<4;j++) {
        const angle=a+rand()*.165, radius=j===1?r+.0035:r;
        seam.push([x+radius*Math.cos(angle),y+radius*Math.sin(angle),along+step*j]);
      }
      hot.pipe('bark',seam,.002+rand()*.003,4,.0008);
    }
  }
  for(let i=0;i<73;i++) {
    const z=-.938+.79*rand(), x=-3.027+.184*rand()**2;
    const r=.009+.031*rand(), h=.47+r*(1.55-rand()*.8);
    m.pipe(i%4?'ash':'bark',[[x,.466,z],[x+.009,h,z+.013]],r,6,.63*r);
    if(i%3===0) hot.pipe('ash',[[x+.5*r,h-.01,z+.002],[x+.014,h+.005,z+.018]],r*.5,5,.004);
  }
}

function assemble(atlas: THREE.Texture) {
  const room=new THREE.Group(), m=new Assembly(), hot=new Assembly();
  room.name='Cabin | trail crew';
  notices(m); notebook(m); threshold(m); oilskin(m); hearth(m,hot);
  const {surface,textures}=surfaceMaterial(atlas), props=new THREE.Mesh(m.geometry(),surface);
  props.name='Cabin | signs of life'; props.receiveShadow=true;
  const ember=new THREE.MeshBasicMaterial({color:0xff6122});
  const coals=new THREE.Mesh(hot.geometry(),ember);
  coals.name='Cabin | embers';
  const halo=glowTexture();
  const glow=new THREE.SpriteMaterial({map:halo,color:0xff7a37,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,fog:false});
  const warmth=new THREE.Sprite(glow);
  warmth.name='Cabin | ember glow'; warmth.scale.set(1.36,.81,1); warmth.position.set(-2.868,.569,-.55);
  room.add(props,coals,warmth);
  room.traverse(o=>{o.updateMatrix(); o.matrixAutoUpdate=false;});
  textures.push(halo);
  return {
    room, textures,
    update(time: number, darkness: number) {
      // The camera gains several stops after sundown. Keep a little life in the ashes then, too.
      const pulse=1+.088*Math.sin(time*1.77)+.059*Math.sin(time*3.71+.46)+.037*Math.sin(time*7.62);
      const heat=pulse/(1+darkness*darkness*13);
      ember.color.setRGB(.295*heat,.035*heat,.004*heat);
      glow.opacity=.031*heat;
    },
    dispose() {
      room.removeFromParent();
      for (const texture of textures) texture.dispose();
      props.geometry.dispose(); surface.dispose(); coals.geometry.dispose(); ember.dispose(); glow.dispose();
    },
  };
}

/** POIs warm the unplaced source GLB. This work belongs to the placed clone, so queue its own
 * textures exactly once and keep it hidden until the entire set is ready. */
export function createCabinDressing(scene: THREE.Scene) {
  let details: ReturnType<typeof assemble> | undefined, disposed=false, ready=false;
  const slice=createSlice(4);
  let painting: ReturnType<typeof paintAtlas> | undefined=paintAtlas(slice), atlas: THREE.Texture | undefined;
  return {
    update(cabin: THREE.Object3D | undefined, time: number, darkness: number, player: {x: number; z: number}) {
      if(disposed) return;
      // Start while the GLB is in flight. Yield between finished tiles, never halfway through a
      // drawing operation. Painting has no pending callbacks if the player leaves during loading.
      if(painting) {
        slice.begin();
        const step=painting.next();
        if(!step.done) return;
        atlas=step.value; painting=undefined;
        if(atlas instanceof THREE.CanvasTexture && slice.over()) return;
      }
      if(!cabin) { details?.room.removeFromParent(); return; }
      if(!details) {
        if(!atlas) return;
        details=assemble(atlas); atlas=undefined;
        const warm=perfOn('streamWarmup') ? scene.userData.gpuWarmup as GpuWarmup | undefined : undefined;
        if(warm) warm.add({label:'Cabin interior',object:details.room,textures:details.textures,
          urgent:()=>true,cancelled:()=>disposed,onDone:()=>{ready=!disposed;}});
        else ready=true;
      }
      const {room}=details;
      if(room.parent!==cabin) { cabin.add(room); room.updateMatrixWorld(true); }
      const dx=player.x-cabin.position.x, dz=player.z-cabin.position.z;
      room.visible=ready&&dx*dx+dz*dz<90*90;
      if(room.visible) details.update(time,darkness);
    },
    dispose() {
      disposed=true; painting=undefined; atlas?.dispose(); atlas=undefined;
      details?.dispose(); details=undefined;
    },
  };
}
