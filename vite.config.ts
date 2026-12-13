import { defineConfig } from 'vite';
import { attachRelay } from './tools/coop/relay.mjs';
import { terrainTextures } from './tools/assets/coastal/delivery.mjs';
import { propPreviews } from './tools/assets/prop-delivery.mjs';
import { compactModels } from './tools/assets/compact-models.mjs';

// A static site: index.html, game/ and public/. `npm run build` writes dist/, which any static host can serve.
export default defineConfig({
  plugins: [terrainTextures(), propPreviews(), compactModels(), {
    name: 'silence-coop',
    configureServer({ httpServer }) { if (httpServer) attachRelay(httpServer); },
    configurePreviewServer({ httpServer }) { if (httpServer) attachRelay(httpServer); },
  }],
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  // The terrain worker is started with { type: 'module' }.
  worker: { format: 'es' },
});
