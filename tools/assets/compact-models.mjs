import { readFile,stat } from 'node:fs/promises';
import { join } from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer';
import models from '../../game/data/compact-models.json' with {type:'json'};

const EXT='EXT_meshopt_compression';
const align=n=>(n+3)&~3;
const targets=new Map(models.map(url=>[url.replace(/\.glb$/,'.mesh.glb'),url]));

/** Losslessly code dedicated glTF attribute streams. The LOD indices and
 * the hand-built jaw reference the original vertex and triangle order.
 * INDICES preserves even the first corner of each triangle. */
export async function compactModel(glb) {
  const end=20+glb.readUInt32LE(12);
  if(glb.readUInt32LE(0)!==0x46546c67||glb.readUInt32LE(4)!==2||end+8>glb.length||
    glb.readUInt32LE(16)!==0x4e4f534a||glb.readUInt32LE(end+4)!==0x004e4942)throw new Error('Expected binary glTF 2.0');
  const json=JSON.parse(glb.toString('utf8',20,end)),source=glb.subarray(end+8);
  if(json.buffers?.length!==1||json.buffers[0].uri||json.extensionsUsed?.includes(EXT))return glb;
  await MeshoptEncoder.ready;
  const parts=[];
  let size=0,expanded=0;
  for(const [index,view] of json.bufferViews.entries()){
    if(view.buffer!==0||view.extensions)return glb;
    const start=view.byteOffset??0,bytes=source.subarray(start,start+view.byteLength);
    if(bytes.length!==view.byteLength)throw new Error('Invalid GLB buffer range');
    const uses=json.accessors.filter(a=>a.bufferView===index),a=uses[0];
    const stride=a?bytes.length/a.count:0;
    const isIndex=view.target===34963;
    const eligible=uses.length===1&&!a.sparse&&!a.byteOffset&&Number.isInteger(stride)&&(
      isIndex ? stride===2||stride===4 : view.target===34962&&stride>0&&stride<=256&&stride%4===0);
    let output=bytes;
    view.byteOffset=size;
    if(eligible){
      const mode=isIndex?'INDICES':'ATTRIBUTES';
      const encoded=MeshoptEncoder.encodeGltfBuffer(bytes,a.count,stride,mode);
      if(encoded.byteLength+144<bytes.length){
        view.buffer=1;view.byteOffset=expanded;
        view.extensions={ [EXT]:{buffer:0,byteOffset:size,byteLength:encoded.byteLength,byteStride:stride,count:a.count,mode,filter:'NONE'} };
        expanded+=align(bytes.length);
        output=encoded;
      }
    }
    parts.push(output);
    const padding=align(output.length)-output.length;
    if(padding)parts.push(Buffer.alloc(padding));
    size+=output.length+padding;
  }
  if(!expanded)return glb;
  json.buffers=[{byteLength:size},{byteLength:expanded,extensions:{[EXT]:{fallback:true}}}];
  (json.extensionsUsed??=[]).push(EXT);
  (json.extensionsRequired??=[]).push(EXT);
  const description=Buffer.from(JSON.stringify(json)),length=align(description.length);
  const header=Buffer.alloc(28+length,32);
  glb.copy(header,0,0,20);description.copy(header,20);
  header.writeUInt32LE(header.length+size,8);
  header.writeUInt32LE(length,12);
  header.writeUInt32LE(size,20+length);
  header.writeUInt32LE(0x004e4942,24+length);
  return Buffer.concat([header,...parts]);
}

/** Keep the originals usable by Blender tools and browsers without WASM.
 * Only these three fixed resource paths can trigger packing in development. */
export function compactModels(){
  const cache=new Map();
  let assets;
  function bytes(url){
    const path=join(assets,targets.get(url));
    return stat(path).then(({mtimeMs,size})=>{
      const last=cache.get(url);
      if(last?.mtimeMs===mtimeMs && last?.size===size)return last.packed;
      const packed=readFile(path).then(compactModel);
      cache.set(url,{mtimeMs,size,packed});
      return packed;
    });
  }
  return {
    name:'silence-compact-models',
    configResolved(config){assets=config.publicDir;},
    configureServer(server){
      server.middlewares.use((request,response,next)=>{
        if(!assets||!targets.has(request.url)||!['GET','HEAD'].includes(request.method))return next();
        void bytes(request.url).then(data=>{
          response.setHeader('Content-Type','model/gltf-binary');
          response.setHeader('Content-Length',data.length);
          response.end(request.method==='HEAD'?undefined:data);
        },next);
      });
    },
    async generateBundle(){
      if(assets)for(const url of targets.keys()){
        this.emitFile({type:'asset',fileName:url.slice(1),source:await bytes(url)});
      }
    },
  };
}
