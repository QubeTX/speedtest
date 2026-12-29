import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Cache the instrument artwork independently, while preloading it before a run.
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/components/mechanism/') && id.endsWith('.svg?raw')) return 'instruments';
        },
      },
    },
  },
});
