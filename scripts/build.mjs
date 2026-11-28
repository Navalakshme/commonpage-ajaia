import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadAssets } from '../server/assets.mjs';

const workerDir = new URL('../dist/server/', import.meta.url);
await mkdir(workerDir, { recursive: true });
const modules = await Promise.all(['../public/fonts.js', 'personal.mjs', 'api.mjs', 'app.mjs'].map(async file => {
  const source = await readFile(new URL('../server/' + file, import.meta.url), 'utf8');
  return source.replace(/^import .* from '\.{1,2}\/.+';\r?\n/gm, '');
}));
const assets = JSON.stringify(await loadAssets());
const out = modules.join('\n') + '\nexport default makeApp(Object.assign(Object.create(null), ' + assets + '));\n';
await writeFile(new URL('index.js', workerDir), out);
console.log('Built dist/server/index.js');
