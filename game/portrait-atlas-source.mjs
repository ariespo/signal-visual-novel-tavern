import { readCachedMedia } from './media-access.mjs';

async function loadImage(source, signal) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  let cancel;
  try {
    await new Promise((resolve, reject) => {
      cancel = () => {
        image.removeAttribute('src');
        reject(signal.reason);
      };
      signal.addEventListener('abort', cancel, { once: true });
      image.addEventListener('load', resolve, { once: true, signal });
      image.addEventListener('error', () => reject(new Error('Portrait atlas image could not load')), { once: true, signal });
      image.src = source;
    });
    await image.decode?.();
    signal.throwIfAborted();
    return image;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function loadPortraitAtlasSource(source, signal, preferBitmap = false) {
  signal.throwIfAborted();
  let storedBlob;
  try {
    const stored = await readCachedMedia(source);
    if (stored) storedBlob = await stored.blob();
  } catch {
    // A cache problem should not prevent requesting the online copy.
  }
  signal.throwIfAborted();
  if (preferBitmap && typeof createImageBitmap === 'function') {
    try {
      let blob = storedBlob;
      if (!blob) {
        const response = await fetch(source, { mode: 'cors', signal });
        if (!response.ok) throw new Error('Portrait atlas request failed');
        blob = await response.blob();
      }
      signal.throwIfAborted();
      const bitmap = await createImageBitmap(blob);
      if (!signal.aborted) return bitmap;
      bitmap.close();
    } catch {
      // Older decoders or host policies can still allow HTML image loading.
    }
    signal.throwIfAborted();
  }
  if (storedBlob) {
    let url;
    try {
      url = URL.createObjectURL(storedBlob);
      return await loadImage(url, signal);
    } catch {
      signal.throwIfAborted();
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
  return loadImage(source, signal);
}
