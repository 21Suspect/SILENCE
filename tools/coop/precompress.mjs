import { createReadStream, createWriteStream } from 'node:fs';
import { rename, stat, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { inspectBuild, compressible } from './site.mjs';

const help = `Optionally reduce transfer sizes for the combined SILENCE site.
  npm run build
  npm run precompress
  npm start

Run this after building and before starting or restarting the site. It streams
one file at a time and keeps a .gz file next to a model, binary or text file in
dist/ when that saves at least 5%. The original file stays in place. The Node
site uses compressed files automatically when a browser advertises gzip support.
For other hosts, configure gzip negotiation there. No relay changes are needed.
Use npm run precompress -- --help to print these instructions.`;

// Never compress assets on the live relay path. Rename only after the stream
// has finished, so an interrupted run leaves the last usable version intact.
export async function precompress(directory) {
  const files = await inspectBuild(directory);
  let count = 0, original = 0, transferred = 0;
  for (const file of files.values()) {
    if (!compressible(file)) continue;
    original += file.size;
    if (file.gzip) { transferred += file.gzip.size; count++; continue; }
    const temp = file.path + '.' + randomUUID() + '.tmp';
    try {
      await pipeline(createReadStream(file.path),createGzip({level:6}),createWriteStream(temp,{flags:'wx'}));
      const {size} = await stat(temp);
      if (size <= file.size * .95) {
        await rename(temp,file.path+'.gz');
        transferred += size; count++;
      } else {
        await unlink(temp);
        transferred += file.size;
      }
    } catch (error) {
      await unlink(temp).catch(()=>{});
      throw error;
    }
  }
  return {count,original,transferred};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) console.log(help);
  else {
    const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
    const {count,original,transferred} = await precompress(dist);
    const mib = bytes => (bytes / (1024*1024)).toFixed(1)+' MiB';
    console.log(count+' gzip files. Eligible assets total '+mib(original)+', '+mib(transferred)+' with gzip.');
  }
}
