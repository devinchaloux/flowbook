import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

/**
 * Which folders each part of src/ may not import. Lower layers stay free of the interface, so
 * they can be tested alone, and the client viewer stays free of the editor and its state.
 */
const interfaceFolders = ['app', 'editor', 'templates', 'viewer', 'import'];
const stateFolders = ['store', 'files', ...interfaceFolders];
const offLimits = {
  format: ['model', 'layout', 'shared', 'share', 'export', ...stateFolders],
  model: ['layout', 'share', 'export', ...stateFolders],
  layout: ['shared', 'share', 'export', ...stateFolders],
  shared: ['share', 'export', ...stateFolders],
  share: ['export', ...stateFolders],
  export: stateFolders,
  store: ['share', 'export', ...interfaceFolders],
  files: ['share', 'export', ...interfaceFolders],
  viewer: ['store', 'files', 'app', 'editor', 'templates', 'import'],
  editor: ['app', 'viewer', 'import'],
  templates: ['app', 'editor', 'viewer', 'import'],
  import: ['app', 'editor', 'viewer'],
};
const layers = Object.entries(offLimits).map(([folder, others]) => ({
  files: [`src/${folder}/**/*.{ts,tsx}`],
  ignores: ['**/*.test.ts'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: others.flatMap((other) => [`../${other}`, `../${other}/**`]),
            message: `src/${folder}/ is a lower or separate layer: see offLimits in eslint.config.js.`,
          },
        ],
      },
    ],
  },
}));

export default tseslint.config(
  // The service worker template has placeholders filled in at build time.
  { ignores: ['dist', 'node_modules', 'scripts/sw-template.js'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2023, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  ...layers,
  {
    // Playwright fixtures call `use`, which is not a React hook.
    files: ['e2e/**/*.ts', 'playwright.config.ts'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
);
