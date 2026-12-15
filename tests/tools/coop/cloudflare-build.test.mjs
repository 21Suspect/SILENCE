import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBuild } from '../../../tools/coop/cloudflare/check-build.mjs';

test('publication allows client bundles and models but rejects private files and embedded credentials', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'silence-site-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'assets'));
  await mkdir(join(dir, 'world'));
  for (const name of ['index.html','favicon.svg','meshoptimizer-LICENSE.txt','_headers','.assetsignore','world/cabin.glb','assets/index-a1b2c3d4.js']) {
    await writeFile(join(dir,name), 'content');
  }
  assert.equal(await checkBuild(dir), 7);
  for (const name of ['.env','wrangler.jsonc','assets/index-a1b2c3d4.js.map','world/.private.json','package-lock.json','server.js']) {
    await writeFile(join(dir,name), 'private');
    await assert.rejects(checkBuild(dir), /Unexpected public file/);
    await rm(join(dir,name));
  }
  const marker = 'dummy-value-must-not-be-printed';
  await writeFile(join(dir,'assets/index-a1b2c3d4.js'), 'CLOUDFLARE_API_TOKEN='+marker);
  await assert.rejects(checkBuild(dir), err => /Possible credential/.test(err.message) && !err.message.includes(marker));
});
