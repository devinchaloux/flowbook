// Writes dist/third-party-notices.txt: the license of every package bundled into the app.
// Minifying strips license comments, and MIT, ISC, BSD, Apache and EPL all ask for the notice
// to travel with copies of the code.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const typesOnly = (path) => path.includes('/@types/') || path.endsWith('/csstype');

const sections = Object.entries(lock.packages)
  // pdf.js lists drawing code for Node, one package per platform: not installed, not bundled.
  .filter(
    ([path, pkg]) =>
      path.startsWith('node_modules/') &&
      !pkg.dev &&
      !path.includes('@napi-rs/') &&
      !typesOnly(path),
  )
  .map(([path, pkg]) => {
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const meta = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
    // Every license file: a font package ships the code license and the font license (OFL) apart.
    const files = existsSync(path)
      ? readdirSync(path).filter((n) => /^(licen[cs]e|copying)/i.test(n))
      : [];
    const repo = typeof meta.repository === 'string' ? meta.repository : meta.repository?.url;
    const head = [`${name} ${pkg.version}`, `License: ${pkg.license ?? meta.license}`];
    if (repo) head.push(`Source: ${repo.replace(/^git\+/, '')}`);
    const body = files.length
      ? files.map((f) => readFileSync(join(path, f), 'utf8').trim()).join('\n\n---\n\n')
      : `(No license file is shipped with this package. See its source for the full text.)`;
    return `${head.join('\n')}\n\n${body}`;
  })
  .sort();

const rule = `\n\n${'='.repeat(78)}\n\n`;
const intro =
  'Flowbook includes the open-source software listed below. Each package is used under its ' +
  'own license, reproduced here.\nFlowbook itself is not open source: see LICENSE in its repository.';
writeFileSync('dist/third-party-notices.txt', intro + rule + sections.join(rule) + '\n');
console.log(`Wrote dist/third-party-notices.txt (${sections.length} packages)`);
