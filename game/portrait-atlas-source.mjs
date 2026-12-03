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
  if (preferBitmap && typeof createImageBitmap === 'function') {
    try {
      const response = await fetch(source, { mode: 'cors', signal });
      if (!response.ok) throw new Error('Portrait atlas request failed');
      const blob = await response.blob();
      signal.throwIfAborted();
      const bitmap = await createImageBitmap(blob);
      if (!signal.aborted) return bitmap;
      bitmap.close();
    } catch {
      // Older decoders or host policies can still allow HTML image loading.
    }
    signal.throwIfAborted();
  }
  return loadImage(source, signal);
}
