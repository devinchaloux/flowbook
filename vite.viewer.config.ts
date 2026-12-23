import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { assetFileNames } from './scripts/asset-names.ts';

/**
 * The read-only viewer, built on its own as one script and one stylesheet (no code
 * splitting), so an HTML export can inline both and work offline as a single file.
 * Served at /flowbook/view/ for view-only links.
 */
export default defineConfig({
  base: '/flowbook/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    assetsDir: 'view/assets',
    cssCodeSplit: false,
    // ELK (the layout engine) is most of the size; it is needed offline, so it stays in.
    chunkSizeWarningLimit: 2500,
    rolldownOptions: {
      input: 'view/index.html',
      output: { codeSplitting: false, assetFileNames: assetFileNames('view/assets') },
    },
  },
});
