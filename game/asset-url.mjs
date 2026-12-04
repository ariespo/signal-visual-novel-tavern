import { fetchMedia } from './media-access.mjs';
import { sharpMotionCues } from './sharp-motion-cues.mjs';

export const hostedTavernMediaBase = 'https://ariespo.github.io/signal-visual-novel-media/r1/';
const hostedSharpMotionBase = new URL('../../signal-visual-novel-media-motion-3/r1/', hostedTavernMediaBase);
const sharpMotions = new Map(sharpMotionCues.map(([character, variant, expression, action, file]) =>
  [JSON.stringify([character, variant, expression, action]), file]));
const sharpMotionPage = /^\/assets\/portrait-detail\/performance-[a-z0-9-]+-sharp-motion-v1(?:-p[1-9][0-9]*)?\.webp$/;
let base = null;
let hostedRoutes = null;

function parseBase(value) {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('媒体地址须使用 HTTPS 或本机 HTTP');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

export function setMediaBase(value) {
  if (!value) return;
  base = parseBase(value);
  hostedRoutes = null;
}

export function usesHostedMedia() {
  return base?.href === hostedTavernMediaBase;
}

export async function loadHostedMediaMap(request = fetchMedia) {
  if (!usesHostedMedia()) return false;
  const selectedBase = base;
  try {
    const response = await request(new URL('media-map.json', selectedBase), { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return false;
    const { version, parts, files, portraits } = await response.json();
    if (version !== 1 || !Array.isArray(parts) || !files || typeof files !== 'object' ||
        !portraits || typeof portraits !== 'object' || base !== selectedBase) return false;
    const partBases = parts.map(parseBase);
    if (partBases.some(part => part.protocol !== 'https:')) return false;
    hostedRoutes = { parts: partBases, files, portraits };
    return true;
  } catch {
    return false;
  }
}

function hostedFile(pathname, search = '', hash = '') {
  const part = hostedRoutes?.files[decodeURIComponent(pathname)];
  let target = Number.isInteger(part) ? hostedRoutes.parts[part] : null;
  if (!target && sharpMotionPage.test(pathname)) target = hostedSharpMotionBase;
  const imported = /^\/assets\/imported\/(characters|effects)\/(.+)$/.exec(pathname);
  if (!target && imported && imported[2] !== 'index.json') {
    // The static asset sites are known even if the optional atlas map did not load.
    target = new URL(base);
    target.pathname = base.pathname.replace(/^\/[^/]+/, '$&-' + imported[1]);
  }
  return new URL(pathname.slice(1) + search + hash, target ?? base).href;
}

export function assetUrl(path) {
  if (!base) return 'data:,';
  const url = new URL(path.slice(1), base);
  if (!usesHostedMedia() || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return url.href;
  const pathname = url.pathname.slice(base.pathname.length - 1);
  if (pathname === '/portrait-performance') {
    if (!url.search) return hostedFile('/portrait-capabilities.json');
    if (url.search === '?detail=close') return hostedFile('/portrait-detail-capabilities.json');
    const params = url.searchParams;
    const cue = ['character', 'variant', 'expression', 'action', 'detail'].map(field => params.get(field) ?? '');
    const manifest = hostedRoutes?.portraits[JSON.stringify(cue)];
    if (!manifest && cue[4] === 'sharp-motion') {
      const file = sharpMotions.get(JSON.stringify(cue.slice(0, 4)));
      if (file) return new URL('manifests/detail/' + file + '.json', hostedSharpMotionBase).href;
    }
    return typeof manifest === 'string' && /^\/manifests\/(?:basic|detail)\/[a-z0-9-]+\.json$/.test(manifest)
      ? hostedFile(manifest) : 'data:application/json,null';
  }
  try {
    return hostedFile(pathname, url.search, url.hash);
  } catch {
    return url.href;
  }
}

export function hasMediaBase() {
  return base !== null;
}
