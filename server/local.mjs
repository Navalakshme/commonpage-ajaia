import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { makeApp } from './app.mjs';
import { loadAssets } from './assets.mjs';
import { openDatabase } from './sqlite.mjs';

const filename = resolve(process.env.DATABASE_PATH ?? '.data/commonpage.sqlite');
await mkdir(dirname(filename), { recursive: true });
const database = openDatabase(filename);
const app = makeApp(await loadAssets());
const port = Number(process.env.PORT ?? '3000');
const hostname = process.env.HOST ?? '127.0.0.1';

const server = createServer(async (incoming, outgoing) => {
  try {
    const options = { method: incoming.method, headers: incoming.headers };
    if (!['GET', 'HEAD'].includes(incoming.method)) {
      options.body = Readable.toWeb(incoming);
      options.duplex = 'half';
    }
    const url = new URL(incoming.url, 'http://localhost');
    const response = await app.fetch(new Request(url, options), { DB: database });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    outgoing.end('The server could not process the request.');
  }
});

server.listen(port, hostname, () => console.log('Commonpage is ready at http://' + hostname + ':' + server.address().port));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => database.close()));
}
