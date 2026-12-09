import { readdir, readFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

async function files(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    result.push(...(entry.isDirectory() ? await files(name) : [name]));
  }
  return result;
}
let count = 0;
const headings = spawnSync(process.execPath, ['scripts/sync-page-headings.mjs', '--check'], { encoding: 'utf8' });
if (headings.status !== 0) throw new Error(headings.stderr);
for (const file of [...await files('public'), ...await files('functions')]) {
  if (!/\.(js|mjs|html|css)$/.test(file)) continue;
  const source = await readFile(file, 'utf8'), javascript = /\.m?js$/.test(file);
  if (javascript) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
  }
  const references = javascript ? [...source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)].map(match => match[1])
    : file.endsWith('.html') ? [...source.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1])
    : [...source.matchAll(/url\(['"]?([^'"\)]+)['"]?\)/g)].map(match => match[1]);
  for (const reference of references) {
    if (/^(https?:|mailto:|tel:|data:|#|node:)/.test(reference)) continue;
    if (javascript && !reference.startsWith('.')) continue;
    const clean = reference.split(/[?#]/)[0];
    let target = reference.startsWith('/') ? path.join('public', clean) : path.join(path.dirname(file), clean);
    if (target.endsWith(path.sep)) target += 'index.html';
    if (!path.extname(target)) target += '.html';
    try { await access(target); } catch { throw new Error(`${file}: missing referenced asset ${reference}`); }
  }
  count++;
}
console.log(`Checked syntax and local references in ${count} production files.`);
