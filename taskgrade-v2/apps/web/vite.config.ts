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
    },
  },
  build: {
    sourcemap: false,
    target: 'es2022',
  },
});
