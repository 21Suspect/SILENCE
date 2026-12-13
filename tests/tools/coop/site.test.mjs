import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readdir, writeFile, unlink, rmdir, utimes } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import WebSocket from 'ws';
import { makeHandler } from '../../../tools/coop/site.mjs';
import { attachRelay } from '../../../tools/coop/relay.mjs';
import { precompress } from '../../../tools/coop/precompress.mjs';

async function fixture(t, folder) {
  const server = createServer(await makeHandler(folder));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const relay = attachRelay(server, { origin: base });
  t.after(() => { relay.dispose(); server.close(); });
  return base;
}

test('relay-only service publishes health and no site', async t => {
  const base = await fixture(t);
  assert.equal(await (await fetch(base + '/health')).text(), 'ok');
  assert.equal((await fetch(base + '/')).status, 404);
});

test('precompressed models use gzip only when accepted, fresh and smaller',async t=>{
  const scratch=fileURLToPath(new URL('../../../work/coop-runtime/',import.meta.url));
  await mkdir(scratch,{recursive:true});
  const folder=await mkdtemp(join(scratch,'packed-'));
  const model='cabinet geometry '.repeat(4000),path=join(folder,'cabin.glb');
  t.after(async()=>{
    for (const name of await readdir(folder))await unlink(join(folder,name));
    await rmdir(folder);
  });
  await writeFile(join(folder,'index.html'),'test');
  await writeFile(path,model);
  await writeFile(join(folder,'photo.jpg'),model);
  const first=await precompress(folder);
  assert.equal(first.count,1);assert.equal(first.original,model.length);
  assert.ok(first.transferred<model.length/10);
  assert.deepEqual(await precompress(folder),first);
  assert.deepEqual((await readdir(folder)).sort(),['cabin.glb','cabin.glb.gz','index.html','photo.jpg']);
  const base=await fixture(t,folder);
  const get=(base,encoding)=>fetch(base+'/cabin.glb',{headers:{'Accept-Encoding':encoding}});
  const compressed=await get(base,'br, gzip;q=0.8');
  assert.equal(compressed.headers.get('content-type'),'model/gltf-binary');
  assert.equal(compressed.headers.get('content-encoding'),'gzip');
  assert.equal(Number(compressed.headers.get('content-length')),first.transferred);
  assert.equal(await compressed.text(),model);
  const plain=await get(base,'gzip;q=0, identity');
  assert.equal(plain.headers.get('content-encoding'),null);assert.equal(await plain.text(),model);
  assert.equal((await fetch(base+'/cabin.glb.gz')).status,404);
  await utimes(path+'.gz',new Date(0),new Date(0));
  await writeFile(path,model+' changed');
  const restart=await fixture(t,folder);
  const updated=await get(restart,'gzip');
  assert.equal(updated.headers.get('content-encoding'),null);assert.equal(await updated.text(),model+' changed');
});

test('one origin serves a seeded URL, cached assets and a working room, without a browser', async t => {
  const scratch = fileURLToPath(new URL('../../../work/coop-runtime/',import.meta.url));
  await mkdir(scratch,{recursive:true});
  const folder = await mkdtemp(join(scratch, 'site-'));
  const scripts = join(folder, 'assets'), js = 'const theme = 1;\n' + ' '.repeat(4096);
  await mkdir(scripts);
  const files = [['index.html', 'welcome'], ['assets/app-abc12345.js', js], ['sound effect.wav', 'fake'], ['.hidden.json', 'hidden'],
    ['meshoptimizer-LICENSE.txt', 'MIT License']];
  for (const [path, content] of files) await writeFile(join(folder, path), content);
  t.after(async () => {
    for (const [path] of files) await unlink(join(folder, path));
    await rmdir(scripts); await rmdir(folder);
  });
  const base = await fixture(t, folder);
  assert.equal(await (await fetch(base + '/?seed=7741')).text(), 'welcome');
  assert.equal(await (await fetch(base + '/meshoptimizer-LICENSE.txt')).text(), 'MIT License');
  const asset = base + '/assets/app-abc12345.js';
  const response = await fetch(asset, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.match(response.headers.get('content-type'), /javascript/);
  assert.match(response.headers.get('cache-control'), /immutable/);
  assert.equal(response.headers.get('content-encoding'), 'gzip');
  assert.equal(await response.text(), js);
  assert.equal((await fetch(asset, { headers: { 'If-None-Match': response.headers.get('etag') } })).status, 304);
  const audio = await fetch(base + '/sound%20effect.wav', { method: 'HEAD' });
  assert.equal(audio.headers.get('content-type'), 'audio/wav');
  assert.equal(await audio.text(), '');
  assert.equal((await fetch(base + '/.hidden.json')).status, 404);
  assert.equal((await fetch(base + '/..%2fpackage.json')).status, 404);
  assert.equal((await fetch(base + '/%zz')).status, 400);
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
  const host = new WebSocket(base.replace('http:', 'ws:') + '/coop', { origin: base });
  await once(host, 'open'); host.send(JSON.stringify({ type: 'create', version: 1, seed: 7741 }));
  const roster = JSON.parse((await once(host, 'message'))[0]);
  assert.deepEqual(roster.ids, ['local']); host.close();
  await once(host, 'close');
});
