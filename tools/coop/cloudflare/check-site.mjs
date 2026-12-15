import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Use a temporary test room via check.mjs after this revision check.
// Never log a private file's contents or the contents of an invitation.
const base = new URL(process.argv[2]);
assert.ok(base.protocol === 'https:' || ['localhost','127.0.0.1'].includes(base.hostname));
const site = new URL('/', base);
const get = (path, method = 'GET') => fetch(new URL(path,site), {
  method, redirect: 'manual', signal: AbortSignal.timeout(20000), cache: 'no-store',
});
const page = await get('/?seed=7741');
assert.equal(page.status, 200);
assert.equal(page.headers.get('referrer-policy'),'no-referrer');
assert.equal(page.headers.get('x-content-type-options'),'nosniff');
assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
const html = await page.text();
const built = await readFile('dist/index.html','utf8');
const entry = /src="(\/assets\/index-[\w-]+\.js)"/.exec(built)?.[1];
assert.ok(entry && html.includes(entry), 'The current build is not yet being served');
assert.equal((await get(entry,'HEAD')).status, 200);
assert.equal(await (await get('/health')).text(),'ok');
for (const path of ['/.env','/.git/config','/.DS_Store','/wrangler.jsonc','/_headers','/.assetsignore','/package.json',
  '/tools/coop/cloudflare/worker.mjs','/game/main.ts','/work/',entry+'.map']) {
  const response = await get(path,'HEAD');
  assert.ok([403,404].includes(response.status), 'Unexpected public response at '+path+' ('+response.status+')');
}
console.log('Production bundle, privacy headers, health and private-path exclusions passed.');
