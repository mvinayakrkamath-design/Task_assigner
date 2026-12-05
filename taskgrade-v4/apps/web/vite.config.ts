import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development Vite proxies the API so the browser sees a single origin
// (same as production behind nginx) – this keeps SameSite=Strict cookies working.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: false },
      // WebSocket endpoint of the collaboration server (Origin header is preserved)
      '/collab': { target: 'ws://localhost:4001', ws: true, changeOrigin: false },
    },
  },
  build: {
    sourcemap: false,
    target: 'es2022',
  },
});
