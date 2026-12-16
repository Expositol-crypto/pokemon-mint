import { defineConfig } from 'vite';

export default defineConfig({
  build: { outDir: 'dist/client', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: {
    // En desarrollo, las salas las sirve `wrangler dev` en el puerto 8787.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
});
