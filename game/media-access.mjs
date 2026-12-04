import { openingMediaCache } from './opening-media-cache.mjs';

const productionMedia = /^https:\/\/ariespo\.github\.io\/signal-visual-novel-media(?:-[\w-]+)?\/r\d+\//;
const assignments = new WeakMap();

export async function readCachedMedia(source) {
  const url = String(source);
  if (!productionMedia.test(url)) return undefined;
  try {
    return await openingMediaCache.match(url);
  } catch {
    return undefined;
  }
}

export async function fetchMedia(source, options, request = globalThis.fetch) {
  options?.signal?.throwIfAborted();
  const response = await readCachedMedia(source);
  options?.signal?.throwIfAborted();
  return response ?? request(source, options);
}

export async function resolveCachedMedia(source) {
  try {
    const response = await readCachedMedia(source);
    if (!response) return null;
    const url = URL.createObjectURL(await response.blob());
    return { url, release: () => URL.revokeObjectURL(url) };
  } catch {
    return null;
  }
}

export function releaseMediaElement(element) {
  const assignment = assignments.get(element);
  if (!assignment) return;
  assignments.delete(element);
  if (assignment.fallback) element.removeEventListener('error', assignment.fallback, true);
  assignment.local?.release();
}

export function loadMediaElement(element, source, onReady) {
  const previous = assignments.get(element);
  if (previous?.source === source) {
    if (previous.ready) onReady?.();
    else if (onReady) previous.callbacks.add(onReady);
    return;
  }
  releaseMediaElement(element);
  const assignment = { source, ready: false, callbacks: new Set(onReady ? [onReady] : []) };
  assignments.set(element, assignment);

  function apply(local) {
    if (assignments.get(element) !== assignment) {
      local?.release();
      return;
    }
    if (local) {
      assignment.local = local;
      assignment.fallback = event => {
        event.stopImmediatePropagation();
        element.removeEventListener('error', assignment.fallback, true);
        assignment.fallback = null;
        assignment.local = null;
        local.release();
        apply(null);
      };
      element.addEventListener('error', assignment.fallback, true);
    }
    if (source) element.src = local?.url ?? source;
    else element.removeAttribute('src');
    assignment.ready = true;
    for (const ready of assignment.callbacks) ready();
  }

  if (productionMedia.test(source)) void resolveCachedMedia(source).then(apply);
  else apply(null);
}
