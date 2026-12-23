/**
 * Where built files go. Fonts from the app and from the viewer land in one folder, under the
 * same names, so each is published (and kept for offline use) once.
 */
export const assetFileNames = (dir: string) => (asset: { names: string[] }) =>
  `${asset.names[0]?.endsWith('.ttf') ? 'fonts' : dir}/[name]-[hash][extname]`;
