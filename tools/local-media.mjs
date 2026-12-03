import { readFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createEmoteMedia } from './emote-media.mjs';
import { createFloorMedia } from './floor-media.mjs';
import { createPortraitDetail, hasPortraitDetail, isMotionDetail } from './portrait-detail.mjs';
import { createPortraitFramingEditor } from './portrait-framing-editor.mjs';

const HOST = '127.0.0.1';
const PORT = 47842;
const UPSTREAM = 'http://127.0.0.1:47841';
const ORIGINS = [
  'http://tauri.localhost',
  'http://127.0.0.1:8000', 'http://localhost:8000',
  'http://127.0.0.1:8009', 'http://localhost:8009',
].join(',');
const LAUNCHER_ART = new URL('../.local/launcher-art.png', import.meta.url);

const catalogRoutes = new Set(['/assets.json', '/portrait-performances.json', '/stage-effects.json']);
const portraitFields = ['character', 'variant', 'expression', 'action', 'detail'];
const identifier = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const expressionId = /^(?:timeline-[0-9]+|selector-[0-9]{3}-[0-9]{2})$/;
const actionId = /^(?:nod|timeline-[0-9]+)$/;
const localFile = /^\/assets\/local\/[a-z0-9_-]+\.(?:png|webp|jpg|webm|mp4|wav|ogg|mp3|opus|flac|otf)$/;
const importedRoute = /^\/assets\/imported\/(characters|effects)\/(.+)$/;
const importedPart = /^[\p{L}\p{M}\p{N}_ .()-]+$/u;
const importedMedia = /\.(?:png|webp|avif|gif|jpe?g|webm|mp4)$/i;
const generatedPage = /^performance-[a-z0-9-]+\.webp$/;
const hostHeader = /^(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?$/i;
const forwardedHeaders = ['accept-ranges', 'content-encoding', 'content-length', 'content-range', 'content-type'];

function loopbackUpstream(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('VN_MEDIA_UPSTREAM must be a loopback HTTP origin');
  }
  const hosts = [HOST, 'localhost', '[::1]'];
  if (url.protocol !== 'http:' || !hosts.includes(url.hostname) || url.href !== url.origin + '/') {
    throw new Error('VN_MEDIA_UPSTREAM must be a loopback HTTP origin');
  }
  if (url.hostname === 'localhost') url.hostname = HOST;
  return url;
}

function allowedOrigins(value) {
  const origins = value.split(',').map(origin => origin.trim());
  for (const origin of origins) {
    if (!/^https?:\/\//.test(origin) || !URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error('VN_MEDIA_ORIGINS must contain comma-separated exact HTTP or HTTPS origins');
    }
  }
  return new Set(origins);
}

function portraitQuery(rawQuery) {
  const params = new URLSearchParams(rawQuery);
  if (!params.size) return rawQuery ? null : '';
  for (const field of params.keys()) {
    if (!portraitFields.includes(field) || params.getAll(field).length !== 1) return null;
  }
  const [character, variant, expression, action, detail] = portraitFields.map(field => params.get(field) ?? '');
  if (params.has('detail')) {
    if (!hasPortraitDetail(detail)) return null;
    if (params.size === 1) return '?detail=' + detail;
    if (isMotionDetail(detail) && !action) return null;
  }
  if (!identifier.test(character) || !identifier.test(variant) ||
      (expression && !expressionId.test(expression)) || (action && !actionId.test(action))) return null;
  return '?' + params.toString();
}

function mediaRoute(pathname) {
  if (pathname === '/launcher-art.png') return { kind: 'launcher' };
  if (localFile.test(pathname)) return { path: pathname, kind: 'media' };
  const imported = importedRoute.exec(pathname);
  if (!imported) return null;

  const [, directory, filename] = imported;
  let parts;
  try {
    parts = filename.split('/').map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.some(part => !importedPart.test(part) || /[. ]$/.test(part))) return null;

  const basename = parts.at(-1);
  const isCatalog = parts.length === 1 && basename === 'index.json';
  if (!isCatalog && !importedMedia.test(basename)) return null;
  if (directory === 'characters' && parts[0].toLowerCase() === 'performances' &&
      (parts.length !== 2 || !generatedPage.test(basename))) return null;
  return {
    path: '/assets/imported/' + directory + '/' + parts.map(encodeURIComponent).join('/'),
    kind: isCatalog ? 'catalog' : 'media',
  };
}

function isOriginAllowed(headers, origins, isPortrait) {
  if (headers.origin !== undefined) return origins.has(headers.origin);
  const site = headers['sec-fetch-site'];
  const referer = headers.referer;
  if (site === 'same-origin' || site === 'none' || (!site && !referer)) return true;
  return !isPortrait && Boolean(referer && URL.canParse(referer) && origins.has(new URL(referer).origin));
}

function preflight(request, response) {
  const method = request.headers['access-control-request-method'];
  const headers = (request.headers['access-control-request-headers'] ?? '').toLowerCase().split(',');
  if (!request.headers.origin || !['GET', 'HEAD'].includes(method) ||
      headers.some(header => header.trim() && header.trim() !== 'range')) {
    response.writeHead(403).end();
    return;
  }
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD');
  response.setHeader('Access-Control-Allow-Headers', 'Range');
  response.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
  if (request.headers['access-control-request-private-network'] === 'true') {
    response.setHeader('Access-Control-Allow-Private-Network', 'true');
    response.setHeader('Vary', response.getHeader('Vary') + ', Access-Control-Request-Private-Network');
  }
  response.writeHead(204).end();
}

function proxy(upstream, path, kind, incoming, outgoing) {
  const upstreamRequest = request(upstream, {
    method: incoming.method,
    path,
    headers: incoming.headers.range ? { Range: incoming.headers.range } : {},
  }, upstreamResponse => {
    const status = upstreamResponse.statusCode;
    const type = (upstreamResponse.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const validType = kind === 'media'
      ? /^(?:image\/(?!svg\+xml)|audio\/|video\/|font\/otf$)/.test(type)
      : type === 'application/json';
    if ((status >= 300 && status < 400) || ([200, 206].includes(status) && !validType)) {
      upstreamResponse.resume();
      outgoing.writeHead(502).end();
      return;
    }

    for (const name of forwardedHeaders) {
      if (upstreamResponse.headers[name] !== undefined) outgoing.setHeader(name, upstreamResponse.headers[name]);
    }
    if (!validType) {
      outgoing.removeHeader('Content-Type');
      outgoing.removeHeader('Content-Length');
      outgoing.removeHeader('Content-Encoding');
      upstreamResponse.resume();
      outgoing.writeHead(status).end();
      return;
    }
    outgoing.writeHead(status);
    upstreamResponse.once('error', () => outgoing.destroy());
    upstreamResponse.pipe(outgoing);
  });
  outgoing.once('close', () => upstreamRequest.destroy());
  upstreamRequest.once('error', () => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  upstreamRequest.end();
}

async function serveLauncherArt(file, method, outgoing) {
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (error) {
    outgoing.writeHead(['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500).end();
    return;
  }
  outgoing.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': bytes.length });
  outgoing.end(method === 'HEAD' ? undefined : bytes);
}

export function createMediaBridge({ upstream = UPSTREAM, origins = ORIGINS, launcherArt = LAUNCHER_ART,
  floorMediaRoot, portraitDetailRoot, emoteRoot, portraitFramingFile } = {}) {
  const source = loopbackUpstream(upstream);
  const allowed = allowedOrigins(origins);
  const emote = createEmoteMedia(emoteRoot);
  const floorMedia = createFloorMedia(floorMediaRoot);
  const portraitDetail = createPortraitDetail(portraitDetailRoot);
  const framingEditor = createPortraitFramingEditor(portraitFramingFile);
  const fail = outgoing => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(500).end();
  };
  const server = createServer((incoming, outgoing) => {
    outgoing.setHeader('Vary', 'Origin');
    outgoing.setHeader('Cache-Control', 'no-store');
    outgoing.setHeader('X-Content-Type-Options', 'nosniff');

    const { url, method, headers } = incoming;
    const separator = url.indexOf('?');
    const pathname = separator < 0 ? url : url.slice(0, separator);
    const rawQuery = separator < 0 ? '' : url.slice(separator + 1);
    const isPortrait = pathname === '/portrait-performance';
    if (!hostHeader.test(headers.host ?? '')) {
      outgoing.writeHead(403).end();
      return;
    }
    if (framingEditor.handlesWrite(pathname, method)) {
      framingEditor.save(rawQuery, incoming, outgoing).catch(() => fail(outgoing));
      return;
    }
    if (headers.origin !== 'http://' + headers.host && !isOriginAllowed(headers, allowed, isPortrait)) {
      outgoing.writeHead(403).end();
      return;
    }
    if (headers.origin) {
      outgoing.setHeader('Access-Control-Allow-Origin', headers.origin);
      outgoing.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range');
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      outgoing.writeHead(405, { Allow: 'GET, HEAD, OPTIONS', Connection: 'close' }).end();
      return;
    }
    if (headers['transfer-encoding'] !== undefined ||
        (headers['content-length'] !== undefined && headers['content-length'] !== '0')) {
      outgoing.writeHead(400, { Connection: 'close' }).end();
      return;
    }

    const route = framingEditor.handles(pathname) ? { kind: 'portrait-editor' }
      : portraitDetail.servesPage(pathname) ? { kind: 'portrait-page' }
      : floorMedia.handles(pathname) ? { kind: 'floor' }
      : emote.handles(pathname) ? { kind: 'emote' }
      : isPortrait || catalogRoutes.has(pathname) ? { path: pathname, kind: 'catalog' } : mediaRoute(pathname);
    if (!route) {
      outgoing.writeHead(404).end();
      return;
    }
    const query = isPortrait ? portraitQuery(rawQuery) : rawQuery ? null : '';
    if (query === null) {
      outgoing.writeHead(400).end();
      return;
    }
    if (method === 'OPTIONS') {
      preflight(incoming, outgoing);
      return;
    }
    if (route.kind === 'portrait-editor') {
      framingEditor.serve(pathname, incoming, outgoing).catch(() => fail(outgoing));
      return;
    }
    if (route.kind === 'launcher') {
      void serveLauncherArt(launcherArt, method, outgoing);
      return;
    }
    if (route.kind === 'floor') {
      floorMedia.serve(pathname, incoming, outgoing).catch(() => fail(outgoing));
      return;
    }
    if (route.kind === 'emote') {
      emote.serve(pathname, incoming, outgoing).catch(() => fail(outgoing));
      return;
    }
    if (route.kind === 'portrait-page') {
      portraitDetail.page(pathname, incoming, outgoing).catch(() => fail(outgoing));
      return;
    }
    const params = isPortrait ? new URLSearchParams(query) : null;
    if (params?.has('detail')) {
      portraitDetail.load(params, method === 'HEAD').then(({ status, value }) => {
        outgoing.writeHead(status, { 'Content-Type': 'application/json' });
        outgoing.end(method === 'HEAD' ? undefined : JSON.stringify(value));
      }).catch(() => fail(outgoing));
      return;
    }
    proxy(source, route.path + query, route.kind, incoming, outgoing);
  });
  server.on('checkContinue', (_request, response) => response.writeHead(400, { Connection: 'close' }).end());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.VN_MEDIA_PORT ?? PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('VN_MEDIA_PORT must be a valid TCP port');
    const upstream = loopbackUpstream(process.env.VN_MEDIA_UPSTREAM ?? UPSTREAM);
    if (upstream.hostname === HOST && Number(upstream.port || 80) === port) {
      throw new Error('The media bridge and its upstream must use different ports');
    }
    const server = createMediaBridge({ upstream, origins: process.env.VN_MEDIA_ORIGINS });
    server.on('error', error => {
      console.error(error.message);
      process.exitCode = 1;
    });
    server.listen(port, HOST, () => console.log('Local media bridge listening at http://' + HOST + ':' + port));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
