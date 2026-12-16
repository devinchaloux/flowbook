// Writes dist/sw.js: the service worker that lets the installed app open with no internet.
// It keeps a copy of every built file, named for this build, and serves from that copy.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = 'dist';
const skip = new Set(['sw.js']);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const files = walk(root)
  .map((path) => relative(root, path).split(sep).join('/'))
  .filter((path) => !skip.has(path))
  .sort();
// The version changes whenever any file does, so browsers pick up each deploy.
const hash = createHash('sha256');
for (const file of files) hash.update(file).update(readFileSync(join(root, file)));
const version = hash.digest('hex').slice(0, 12);

const template = readFileSync('scripts/sw-template.js', 'utf8');
writeFileSync(
  join(root, 'sw.js'),
  template
    .replace('__VERSION__', JSON.stringify(version))
    .replace('__FILES__', JSON.stringify(files)),
);
console.log(`Wrote dist/sw.js (version ${version}, ${files.length} files)`);
