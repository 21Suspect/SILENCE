// Optional, offline: node tools/assets/slab-previews.mjs
// The deck and its painted markings share one tiling slab scan. Send the
// mips seen across the island first, with the original JPGs for close views.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const output = join(root, 'assets/world-v2/previews');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function run(args, input) {
  const processImage = spawnSync('magick', args, {
    input, windowsHide:true,
    env:{ ...process.env, MAGICK_THREAD_LIMIT:'1', MAGICK_OCL_DEVICE:'OFF', MAGICK_TEMPORARY_PATH:process.env.TMPDIR ?? process.env.TEMP },
  });
  if (processImage.error) throw processImage.error;
  if (processImage.status !== 0) throw Error(processImage.stderr.toString());
  return processImage.stdout;
}

await mkdir(output,{ recursive:true });
const records = {};
for (const name of ['color','normal','orm']) {
  const source = await readFile(join(root,'public/world/materials/slab',name+'.jpg'));
  // Average albedo in linear light. The other maps are data, with three
  // independent channels, so no colour conversion or chroma subsampling.
  const color = name === 'color';
  const mip = run(['jpg:-', ...(color ? ['-colorspace','RGB'] : []), '-filter','Box','-resize','256x256!',
    ...(color ? ['-colorspace','sRGB'] : []), '-strip','-depth','8','rgba:-'],source);
  const bytes = run(['-size','256x256','-depth','8','rgba:-','-strip','-define','webp:lossless=true','-define','webp:method=6','webp:-'],mip);
  const decoded = run(['webp:-','-depth','8','rgba:-'],bytes);
  if (!decoded.equals(mip)) throw Error('Slab preview changed the reduced texels: ' + name);
  await writeFile(join(output,'slab_'+name+'.webp'),bytes);
  records[name] = { source:hash(source), preview:hash(bytes) };
  console.log(name, source.length, '->', bytes.length);
}
await writeFile(join(output,'slab.json'),JSON.stringify(records,null,2)+'\n');
