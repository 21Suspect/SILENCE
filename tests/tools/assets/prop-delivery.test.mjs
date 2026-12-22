import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atlasFixture } from '../../helpers/atlas-fixture.mjs';
import { largeAtlas, manifest, readAtlas } from '../../../tools/assets/prop-previews.mjs';
import { previewBytes, propPreviews } from '../../../tools/assets/prop-delivery.mjs';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const shipped = { config:{ root, publicDir:join(root,'public') }, records:JSON.parse(await readFile(join(root,manifest),'utf8')) };
// No shipped prop carries its own large bake now, so a made one stands for the next that does.
const fixture = await atlasFixture();
const { name:SAMPLE, config, records } = fixture;
const source = (name, at = config) => readFile(join(at.publicDir,'world',name+'.glb'));

async function delivers({ config, records }) {
  const plugin=propPreviews(), files=new Map();
  plugin.configResolved(config);
  await plugin.generateBundle.call({ emitFile(file) { files.set('/'+file.fileName,file.source); }, warn:assert.fail });
  assert.equal(files.size,Object.keys(records).length);
  for (const [name,entry] of Object.entries(records)) {
    const raw=await source(name,config), packed=files.get(entry.url);
    assert.ok(packed.length < raw.length, name);
    const original=readAtlas(name,raw), preview=readAtlas(name,packed);
    assert.ok(largeAtlas(original));
    assert.equal(preview.views.length,original.views.length);
    for (const key of ['nodes','scenes','meshes','materials','accessors','textures','images','animations']) {
      assert.deepEqual(preview.doc[key],original.doc[key],name+' '+key);
    }
    const spans=preview.doc.asset.extras.silenceAtlas;
    for (const image of original.images) {
      const [start,length]=spans[image.name];
      assert.ok(raw.subarray(start,start+length).equals(image.bytes));
      assert.equal(preview.views[image.view].readUInt16LE(26),1024);
      assert.equal(preview.views[image.view].readUInt16LE(28),1024);
    }
    preview.views.forEach((v,i) => {
      assert.equal(preview.doc.bufferViews[i].byteOffset%4,0);
      if (!original.images.some(image=>image.view===i)) assert.ok(v.equals(original.views[i]),name+' view '+i);
    });
  }
}

// Shipped records, once there are any again, are held to the same: a GLB rebuilt without new previews fails here.
test('preview delivery preserves every non-image buffer, material and node, including geometry after the atlas', async () => {
  await delivers(fixture);
  await delivers(shipped);
});

test('stale GLBs or changed previews use the original, and tiled or smaller sets remain untouched', async () => {
  const name=SAMPLE, entry=records[name], raw=await source(name);
  for (const stale of [{...entry,source:'sha256-old'}, {...entry,url:'/world/previews/'+name+'-0000000000000000.glb'}]) {
    const warnings=[];
    const result=await previewBytes(config,name,stale,message=>warnings.push(message));
    assert.ok(result.equals(raw));
    assert.equal(warnings.length,1);
  }
  for (const id of ['cabin','bicycle','mine','minerock','tunnel','tunnelrock']) {
    assert.equal(shipped.records[id],undefined);
    assert.ok(!largeAtlas(readAtlas(id,await source(id,shipped.config))));
  }
});

test('the dev plugin serves the same previews as a static build and leaves other requests alone', async () => {
  const plugin=propPreviews(), entry=records[SAMPLE];
  plugin.configResolved(config);
  let middleware;
  plugin.configureServer({ middlewares:{ use(handler) { middleware=handler; } } });
  const reply=await new Promise((resolve,reject) => middleware({url:entry.url},{setHeader(){},end:resolve},reject));
  assert.ok(reply.equals(await previewBytes(config,SAMPLE,entry,assert.fail)));
  for (const url of ['/world/'+SAMPLE+'.glb','/world/previews/'+SAMPLE+'-0000000000000000.glb']) {
    await new Promise((resolve,reject) => middleware({url},{},error => error ? reject(error) : resolve()));
  }
});
