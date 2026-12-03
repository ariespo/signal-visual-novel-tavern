import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const prefix = '/assets/emote/';
const manifestPath = prefix + 'manifest.json';
const directFile = /^\/assets\/emote\/(?:driver\/[a-z0-9_][a-z0-9_.-]*\.(?:js|mem|wasm|data|bin)|models\/[a-z0-9_][a-z0-9_.-]*\.emtbytes)$/i;
const typeByExtension = new Map([
  ['.json', 'application/json'], ['.js', 'text/javascript; charset=utf-8'], ['.wasm', 'application/wasm'],
]);

async function regularFile(path) {
  try {
    const real = await realpath(path);
    // Skip aliases even when a junction happens to point somewhere under the same root.
    if (relative(path, real)) return null;
    const info = await stat(real);
    return info.isFile() ? info : null;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) return null;
    throw error;
  }
}

export function createEmoteMedia(root = fileURLToPath(new URL('../.local/emote/', import.meta.url))) {
  const local = resolve(root);
  const manifest = join(local, 'manifest.json');
  return {
    handles(path) {
      return path === manifestPath || (path.startsWith(prefix) && directFile.test(path));
    },
    async serve(path, incoming, outgoing) {
      const manifestInfo = await regularFile(manifest);
      if (!manifestInfo) return outgoing.writeHead(404).end();

      const file = join(local, path.slice(prefix.length));
      const info = path === manifestPath ? manifestInfo : await regularFile(file);
      if (!info) return outgoing.writeHead(404).end();

      outgoing.writeHead(200, {
        'Content-Type': typeByExtension.get(extname(file).toLowerCase()) ?? 'application/octet-stream',
        'Content-Length': info.size,
      });
      if (incoming.method === 'HEAD') return outgoing.end();
      const stream = createReadStream(file);
      stream.once('error', () => outgoing.destroy());
      outgoing.once('close', () => stream.destroy());
      stream.pipe(outgoing);
    },
  };
}
