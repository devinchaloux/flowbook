import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { assetFileNames } from './scripts/asset-names.ts';

function buildId(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'dev';
  }
}

// The app is served from https://<owner>.github.io/flowbook/, so assets need that base path.
export default defineConfig({
  base: '/flowbook/',
  plugins: [react()],
  define: { __APP_BUILD__: JSON.stringify(buildId()) },
  build: { rolldownOptions: { output: { assetFileNames: assetFileNames('assets') } } },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
