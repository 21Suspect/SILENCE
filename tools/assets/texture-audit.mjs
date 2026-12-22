// Texel density, UV stretch, triangles and image sizes of every GLB: node tools/assets/texture-audit.mjs [dir...]
import fs from 'node:fs';import path from 'node:path';
import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;
const dirs=process.argv.slice(2).length?process.argv.slice(2):['public/world','public/world/nature','public/world/trees','public/creature','public/plantassets','public/torch'];
const files=dirs.flatMap(d=>fs.existsSync(d)?fs.readdirSync(d,{recursive:d.includes('plantassets')||d.includes('trees')||d.includes('nature')}).filter(f=>f.endsWith('.glb')).map(f=>path.join(d,f)):[]);
const C={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array},N={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
function img(b){if(b[0]===0x89)return ['png',b.readUInt32BE(16),b.readUInt32BE(20)];
 if(b.toString('ascii',0,4)==='RIFF'){const t=b.toString('ascii',12,16);if(t==='VP8X')return['webp',1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)];if(t==='VP8L'){const v=b.readUInt32LE(21);return['webpL',1+(v&0x3fff),1+((v>>14)&0x3fff)];}return['webp',b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff];}
 for(let i=2;i<b.length;){if(b[i]!==0xff){i++;continue;}const m=b[i+1];if(m>=0xc0&&m<=0xc3)return['jpg',b.readUInt16BE(i+7),b.readUInt16BE(i+5)];i+=2+b.readUInt16BE(i+2);}return['?',0,0];}
const mul=(a,b)=>{const o=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o;};
const trs=n=>{if(n.matrix)return n.matrix;const[t,q,s]=[n.translation??[0,0,0],n.rotation??[0,0,0,1],n.scale??[1,1,1]],[x,y,z,w]=q;return[(1-2*(y*y+z*z))*s[0],2*(x*y+z*w)*s[0],2*(x*z-y*w)*s[0],0,2*(x*y-z*w)*s[1],(1-2*(x*x+z*z))*s[1],2*(y*z+x*w)*s[1],0,2*(x*z+y*w)*s[2],2*(y*z-x*w)*s[2],(1-2*(x*x+y*y))*s[2],0,...t,1];};
const out=[];
for(const f of files){const b=fs.readFileSync(f);const jl=b.readUInt32LE(12),j=JSON.parse(b.toString('utf8',20,20+jl)),bin=b.subarray(20+jl+8);
 const views=(j.bufferViews??[]).map(v=>{const e=v.extensions?.EXT_meshopt_compression;if(e){const o=new Uint8Array(e.count*e.byteStride);MeshoptDecoder.decodeGltfBuffer(o,e.count,e.byteStride,bin.subarray(e.byteOffset??0,(e.byteOffset??0)+e.byteLength),e.mode,e.filter);return Buffer.from(o.buffer);}return bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);});
 const acc=i=>{const a=j.accessors[i],v=views[a.bufferView],T=C[a.componentType],n=N[a.type],bv=j.bufferViews[a.bufferView],st=bv.extensions?.EXT_meshopt_compression?.byteStride??bv.byteStride??n*T.BYTES_PER_ELEMENT,o=new Float64Array(a.count*n),dv=new DataView(v.buffer,v.byteOffset),g={5120:'getInt8',5121:'getUint8',5122:'getInt16',5123:'getUint16',5125:'getUint32',5126:'getFloat32'}[a.componentType],nm=a.normalized?{5120:127,5121:255,5122:32767,5123:65535}[a.componentType]:1;
  for(let k=0;k<a.count;k++)for(let c=0;c<n;c++)o[k*n+c]=dv[g]((a.byteOffset??0)+k*st+c*T.BYTES_PER_ELEMENT,true)/nm;return o;};
 const images=(j.images??[]).map(i=>{const v=views[i.bufferView];const[t,w,h]=img(v);return{t,w,h,kb:Math.round(v.length/1024),name:i.name};});
 const texOf=t=>{const x=j.textures?.[t?.index];return x&&images[x.source??x.extensions?.EXT_texture_webp?.source];};
 const mats=new Map();let tris=0;
 const visit=(i,m)=>{const n=j.nodes[i],w=mul(m,trs(n));if(n.mesh!==undefined)for(const p of j.meshes[n.mesh].primitives){
   const pos=acc(p.attributes.POSITION),idx=p.indices!==undefined?acc(p.indices):Float64Array.from({length:pos.length/3},(_,k)=>k);tris+=idx.length/3;
   const mat=j.materials?.[p.material],tex=texOf(mat?.pbrMetallicRoughness?.baseColorTexture),key=(mat?.name??'none');const uvA=p.attributes.TEXCOORD_0!==undefined?acc(p.attributes.TEXCOORD_0):null;
   const e=mats.get(key)??mats.set(key,{tex,area:0,uv:0,tris:0,an:[],d:[]}).get(key);e.tris+=idx.length/3;
   const xf=(k)=>[0,1,2].map(r=>w[r]*pos[k*3]+w[4+r]*pos[k*3+1]+w[8+r]*pos[k*3+2]+w[12+r]);
   for(let k=0;k<idx.length;k+=3){const[a,c,d]=[idx[k],idx[k+1],idx[k+2]],A=xf(a),B=xf(c),D=xf(d),u=B.map((v,q)=>v-A[q]),v=D.map((z,q)=>z-A[q]);
     const cr=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],ar=Math.hypot(...cr)/2;if(ar<1e-9)continue;e.area+=ar;
     if(uvA){const W=tex?.w??1,H=tex?.h??1,s1=(uvA[c*2]-uvA[a*2])*W,t1=(uvA[c*2+1]-uvA[a*2+1])*H,s2=(uvA[d*2]-uvA[a*2])*W,t2=(uvA[d*2+1]-uvA[a*2+1])*H,ua=Math.abs(s1*t2-s2*t1)/2;e.uv+=ua;
      const lu=Math.hypot(...u),ex=u.map(q=>q/lu),vx=v.reduce((q,z,r)=>q+z*ex[r],0),vy=2*ar/lu,det=lu*vy;const a11=s1/lu,a21=t1/lu,a12=(s2-a11*vx)/vy,a22=(t2-a21*vx)/vy,q1=a11*a11+a21*a21+a12*a12+a22*a22,q2=Math.abs(a11*a22-a12*a21),dd=Math.sqrt(Math.max(0,q1*q1-4*q2*q2)),s=Math.sqrt((q1+dd)/2),r=Math.sqrt(Math.max(1e-12,(q1-dd)/2));e.an.push([s/r,ar]);e.d.push([Math.sqrt(s*r),ar]);}}
  }for(const c of n.children??[])visit(c,w);};
 for(const r of j.scenes[j.scene??0].nodes)visit(r,[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
 const wq=(xs,q)=>{xs.sort((a,b)=>a[0]-b[0]);const t=xs.reduce((s,x)=>s+x[1],0)*q;let c=0;for(const x of xs){c+=x[1];if(c>=t)return x[0];}return 0;};
 out.push({f:f.replace(/\\/g,'/').replace('public/',''),mb:+(b.length/1e6).toFixed(2),tris,images,vram:images.reduce((s,i)=>s+i.w*i.h*4*1.333/1048576,0),ext:j.extensionsUsed??[],
  mats:[...mats].map(([n,e])=>({n,tex:e.tex&&`${e.tex.t} ${e.tex.w}x${e.tex.h}`,m2:+e.area.toFixed(2),tris:e.tris,p5:Math.round(wq(e.d,.05)),dens:Math.round(wq(e.d,.5)),p95:Math.round(wq(e.d,.95)),st50:+wq(e.an,.5).toFixed(2),st95:+wq(e.an,.95).toFixed(1)}))});}

for(const o of out.sort((a,b)=>b.vram-a.vram))console.log(o.f.padEnd(30),(o.mb+'MB').padStart(8),String(o.tris).padStart(7),'tri',(o.vram.toFixed(0)+'MiB').padStart(7),o.mats.filter(m=>m.m2>.02).slice(0,4).map(m=>`${m.n.slice(0,14)}[${m.tex??'-'} ${m.dens}/m ${m.p5}-${m.p95} st${m.st95}]`).join(' '));
