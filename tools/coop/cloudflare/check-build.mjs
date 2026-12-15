import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Only client assets belong in the static directory. Check before the deploy
// job receives credentials. Never include a matched credential in a CI error.
const rootFiles = new Set(['index.html', 'favicon.svg', 'meshoptimizer-LICENSE.txt', '_headers', '.assetsignore']);
const asset = /^(audio|creature|plantassets|sky|textures|torch|ui|world)\/.+\.(bin|glb|gltf|hdr|jpg|json|mp3|png|svg|wav|webp)$/;
const bundle = /^assets\/[\w.-]+-[\w-]{8,}\.(js|css|webp|wasm)$/;
const sensitive = [
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|github_pat_|gh[pousr]_[a-zA-Z0-9]{32,}|AKIA[A-Z0-9]{16}|cf[asu]_[\w-]{30,}/,
  /CLOUDFLARE_(?:ACCOUNT_ID|API_TOKEN|API_KEY)|Authorization:\s*Bearer\s+\S+|https?:\/\/[^\s/@:]+:[^\s/@]+@/i,
  /(?:file:\/\/|\/Users\/|\/home\/)[\w.-]+\/|[a-z]:\\+Users\\+[\w.-]+\\+/i,
];

export async function checkBuild(dir) {
  const found = new Set();
  async function check(folder) {
    for (const entry of await readdir(join(dir, folder), { withFileTypes: true })) {
      const name = folder + entry.name;
      if (entry.isFile() && entry.name === '.DS_Store') continue; // Excluded by .assetsignore
      if (entry.isDirectory()) { await check(name + '/'); continue; }
      if (!entry.isFile() || (!rootFiles.has(name) && (!asset.test(name) && !bundle.test(name) || /(^|\/)\./.test(name)))) {
        throw new Error('Unexpected public file: ' + name);
      }
      const bytes = await readFile(join(dir, name));
      if (bytes.length > 25 * 1024 * 1024) throw new Error('File exceeds the Cloudflare asset limit: ' + name);
      const data = bytes.toString('latin1');
      if (sensitive.some(re => re.test(data))) throw new Error('Possible credential or private path in ' + name);
      found.add(name);
    }
  }
  await check('');
  for (const name of rootFiles) if (!found.has(name)) throw new Error('Missing ' + name);
  if (found.size > 20000) throw new Error('Too many files for Workers Free');
  return found.size;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log('Checked', await checkBuild('dist'), 'files in the public build.');
}
