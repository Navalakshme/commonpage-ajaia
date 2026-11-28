import { readFile } from 'node:fs/promises';

export async function loadAssets() {
  const sources = [
    ['/', 'index.html', 'text/html; charset=utf-8'],
    ['/style.css', 'style.css', 'text/css; charset=utf-8'],
    ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
    ['/pagination.js', 'pagination.js', 'text/javascript; charset=utf-8']
  ];
  const entries = await Promise.all(sources.map(async ([route, file, type]) => {
    const content = await readFile(new URL('../public/' + file, import.meta.url), 'utf8');
    return [route, { type, content }];
  }));
  return Object.assign(Object.create(null), Object.fromEntries(entries));
}
