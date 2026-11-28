import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadAssets } from '../server/assets.mjs';

const workerDir = new URL('../dist/server/', import.meta.url);
await mkdir(workerDir, { recursive: true });
const api = await readFile(new URL('../server/api.mjs', import.meta.url), 'utf8');
const app = await readFile(new URL('../server/app.mjs', import.meta.url), 'utf8');
const inlinedApp = app.replace("import { api } from './api.mjs';\n", '');
const assets = JSON.stringify(await loadAssets());
const out = api + '\n' + inlinedApp + '\nexport default makeApp(Object.assign(Object.create(null), ' + assets + '));\n';
await writeFile(new URL('index.js', workerDir), out);
console.log('Built dist/server/index.js');
