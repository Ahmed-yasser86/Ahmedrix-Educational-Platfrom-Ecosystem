import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The React client lives in ./client; production bundles are written to
// ./dist/client so the Express server can serve them directly.
export default defineConfig({
  root: 'client',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
      },
    },
  },
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
    sourcemap: true,
  },
});
