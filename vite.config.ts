import { defineConfig } from 'vite';

// The site may live under a sub-path (e.g. /showcase/). Set BASE_PATH at build time.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
