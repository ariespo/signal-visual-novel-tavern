import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { floorMusicNameCatalog } from '../game/floor-music.mjs';
import { floorSceneAssets } from '../game/floor-scenes.mjs';

const manifestPath = '/floor-media.json';
const mediaPrefix = '/assets/local/';
const localFiles = [
  {
    folder: 'scenes', prefix: 'scene-bg', type: 'image/webp', extension: '.webp',
    keys: [...new Set(floorSceneAssets.values())],
  },
  {
    folder: 'music', prefix: 'music-bgm', type: 'audio/ogg', extension: '.opus',
    keys: floorMusicNameCatalog.map(track => track.asset),
  },
].map(({ keys, prefix, extension, ...group }) => ({
  ...group, filenames: new Set(keys.filter(key => key.startsWith(prefix)).map(key => key + extension)),
}));

const assets = new Map(localFiles.flatMap(group => [...group.filenames].map(name => [name, group])));

function byteRange(value, size) {
  if (value === undefined) return { start: 0, end: size - 1 };
  const parts = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!parts || (!parts[1] && !parts[2])) return null;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(size - 1, Number(parts[2])) : size - 1;
  return start <= end ? { start, end } : null;
}

export function createFloorMedia(root = fileURLToPath(new URL('../.local/', import.meta.url))) {
  return {
    handles(path) {
      return path === manifestPath || /^\/assets\/local\/(?:scene-bg|music-bgm)[a-z0-9_-]*\.(?:webp|opus)$/.test(path);
    },
    async serve(path, incoming, outgoing) {
      if (path === manifestPath) {
        const installed = await Promise.all(localFiles.map(async ({ folder, filenames }) => {
          const entries = await readdir(join(root, folder), { withFileTypes: true }).catch(error => {
            if (error.code === 'ENOENT') return [];
            throw error;
          });
          return entries.filter(entry => entry.isFile() && filenames.has(entry.name)).map(entry => entry.name);
        }));
        outgoing.writeHead(200, { 'Content-Type': 'application/json' });
        outgoing.end(incoming.method === 'HEAD' ? undefined : JSON.stringify(installed.flat().sort()));
        return;
      }

      const filename = path.slice(mediaPrefix.length);
      const group = assets.get(filename);
      if (!group) return outgoing.writeHead(404).end();
      const file = join(root, group.folder, filename);
      const info = await stat(file).catch(error => {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
      });
      if (!info?.isFile()) return outgoing.writeHead(404).end();

      const requested = incoming.headers.range;
      const range = byteRange(requested, info.size);
      if (!range) return outgoing.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
      const { start, end } = range;
      const length = end - start + 1;
      outgoing.writeHead(requested === undefined ? 200 : 206, {
        'Content-Type': group.type,
        'Content-Length': length,
        'Accept-Ranges': 'bytes',
        ...(requested === undefined ? {} : { 'Content-Range': `bytes ${start}-${end}/${info.size}` }),
      });
      if (incoming.method === 'HEAD' || !length) return outgoing.end();
      const stream = createReadStream(file, range);
      stream.once('error', () => outgoing.destroy());
      outgoing.once('close', () => stream.destroy());
      stream.pipe(outgoing);
    },
  };
}
