import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePortraitFraming } from '../game/portrait-framing.mjs';

const configPath = '/portrait-framing.json';
const editorPath = '/tools/portrait-editor/';
const maxConfigBytes = 16_384;
const defaultConfigFile = fileURLToPath(new URL('../.local/portrait-framing.json', import.meta.url));
const editorFiles = new Map([
  [editorPath, editorPath + 'index.html'],
  [editorPath + 'index.html', editorPath + 'index.html'],
  [editorPath + 'editor.css', editorPath + 'editor.css'],
  [editorPath + 'editor.mjs', editorPath + 'editor.mjs'],
  ['/stage.css', '/stage.css'],
]);

for (const module of [
  'asset-url', 'atlas-timeline', 'close-framing', 'floor-music', 'floor-portrait-cues',
  'floor-resources', 'floor-scenes', 'floor-script', 'portrait-atlas-source',
  'portrait-composition', 'portrait-framing', 'portrait-media', 'portrait-performance', 'stage-model', 'stage',
]) {
  const pathname = '/game/' + module + '.mjs';
  editorFiles.set(pathname, pathname);
}

const mimeTypes = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
};

function reply(outgoing, method, type, bytes) {
  outgoing.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.byteLength });
  outgoing.end(method === 'HEAD' ? undefined : bytes);
}

function replyJson(outgoing, method, data) {
  reply(outgoing, method, 'application/json; charset=utf-8', Buffer.from(JSON.stringify(data)));
}

function rejectWrite(outgoing, status) {
  outgoing.writeHead(status, { Connection: 'close' }).end();
}

async function readBody(incoming) {
  const chunks = [];
  let size = 0;
  for await (const chunk of incoming.iterator({ destroyOnReturn: false })) {
    size += chunk.byteLength;
    if (size > maxConfigBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function storeConfig(file, data) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', flush: true });
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

async function loadConfig(file) {
  let bytes;
  try {
    bytes = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, roles: {} };
    throw error;
  }
  return validatePortraitFraming(JSON.parse(bytes));
}

export function createPortraitFramingEditor(configFile = defaultConfigFile) {
  let pendingWrite = Promise.resolve();
  return {
    handles(pathname) {
      return pathname === configPath || editorFiles.has(pathname);
    },

    handlesWrite(pathname, method) {
      return pathname === configPath && method === 'PUT';
    },

    async save(rawQuery, incoming, outgoing) {
      const { headers } = incoming;
      if (headers.origin !== 'http://' + headers.host) return rejectWrite(outgoing, 403);
      if (rawQuery) return rejectWrite(outgoing, 400);
      if (headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        return rejectWrite(outgoing, 415);
      }
      if (Number(headers['content-length']) > maxConfigBytes) return rejectWrite(outgoing, 413);
      const body = await readBody(incoming);
      if (body === null) return rejectWrite(outgoing, 413);

      let data;
      try {
        data = validatePortraitFraming(JSON.parse(body));
      } catch {
        return rejectWrite(outgoing, 400);
      }
      const write = pendingWrite.then(() => storeConfig(configFile, data));
      pendingWrite = write.catch(() => {});
      await write;
      replyJson(outgoing, incoming.method, data);
    },

    async serve(pathname, incoming, outgoing) {
      if (pathname === configPath) {
        replyJson(outgoing, incoming.method, await loadConfig(configFile));
        return;
      }

      const pathnameOnDisk = editorFiles.get(pathname);
      const file = new URL('..' + pathnameOnDisk, import.meta.url);
      const info = await lstat(file).catch(error => {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
      });
      if (!info?.isFile()) return outgoing.writeHead(404).end();
      const ext = pathnameOnDisk.split('.').at(-1);
      if (ext === 'html') outgoing.setHeader('X-Frame-Options', 'DENY');
      reply(outgoing, incoming.method, mimeTypes[ext], await readFile(file));
    },
  };
}
