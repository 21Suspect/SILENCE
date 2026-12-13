import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assemblePreview, integrity, largeAtlas, manifest, previewDir, previewUrl, readAtlas } from './prop-previews.mjs';

const route = /^\/world\/previews\/([a-z0-9_]+)-[0-9a-f]{16}\.glb$/;

/** A rebuilt GLB must never get the previous mesh's atlas. Fall back to the
 * regular file, which the distant loader can still resize locally. */
export async function previewBytes({ root, publicDir }, name, entry, warn) {
  if (entry.url.match(route)?.[1] !== name) throw Error('Invalid preview route: ' + entry.url);
  const source = await readFile(join(publicDir,'world',name+'.glb'));
  try {
    if (integrity(source) !== entry.source) throw Error('source changed');
    const atlas = readAtlas(name,source);
    if (!largeAtlas(atlas)) throw Error('unexpected texture layout');
    const pictures = await Promise.all(atlas.images.map(i => readFile(join(root,previewDir,i.name+'.webp'))));
    if (previewUrl(name,entry.source,pictures) !== entry.url) throw Error('preview changed');
    return assemblePreview(atlas,pictures);
  } catch (error) {
    warn('SILENCE: using the original ' + name + ' GLB (' + error.message + '). Run node tools/assets/prop-previews.mjs ' + name);
    return source;
  }
}

/** Only preview WebPs live in the source tree. The browser sees one GLB
 * request, identical in dev and production, even on a plain static host. */
export function propPreviews() {
  let config;
  const catalog = async () => JSON.parse(await readFile(join(config.root,manifest),'utf8'));
  return {
    name:'silence-prop-previews',
    configResolved(resolved) { config = resolved; },
    configureServer(server) {
      server.middlewares.use((request,response,next) => {
        const name = request.url?.match(route)?.[1];
        if (!config.publicDir || !name) return next();
        void catalog().then(async records => {
          const entry = records[name];
          if (entry?.url !== request.url) return next();
          const bytes = await previewBytes(config,name,entry,message => server.config.logger.warn(message));
          response.setHeader('Content-Type','model/gltf-binary');
          response.setHeader('Content-Length',bytes.length);
          response.end(bytes);
        }).catch(next);
      });
    },
    async generateBundle() {
      if (!config.publicDir) return;
      for (const [name,entry] of Object.entries(await catalog())) {
        const source = await previewBytes(config,name,entry,message => this.warn(message));
        this.emitFile({ type:'asset', fileName:entry.url.slice(1), source });
      }
    },
  };
}
