import { readFile, readdir } from 'node:fs/promises';

export async function loadAssets() {
  const sources = [
    ['/', 'index.html', 'text/html; charset=utf-8'],
    ['/style.css', 'style.css', 'text/css; charset=utf-8'],
    ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
    ['/pagination.js', 'pagination.js', 'text/javascript; charset=utf-8'],
    ['/fonts.js', 'fonts.js', 'text/javascript; charset=utf-8'],
    ['/fonts.css', 'fonts.css', 'text/css; charset=utf-8']
  ];
  const entries = await Promise.all(sources.map(async ([route, file, type]) => {
    const content = await readFile(new URL('../public/' + file, import.meta.url), 'utf8');
    return [route, { type, content }];
  }));
  const fontDirectory = new URL('../public/fonts/', import.meta.url);
  const fontFiles = (await readdir(fontDirectory)).filter(file => file.endsWith('.woff2'));
  const fonts = await Promise.all(fontFiles.map(async file => [
    '/fonts/' + file, { type: 'font/woff2', base64: await readFile(new URL(file, fontDirectory), 'base64') }
  ]));
  return Object.assign(Object.create(null), Object.fromEntries([...entries, ...fonts]));
}
