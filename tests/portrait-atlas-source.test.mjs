import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPortraitAtlasSource } from '../game/portrait-atlas-source.mjs';

const source = 'http://127.0.0.1:47842/assets/portrait-detail/portrait.webp';

function setBrowserGlobal(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  });
}

test('uses a CORS-decoded bitmap for a compact motion page', async t => {
  const bitmap = { close() {} };
  const blob = new Blob([]);
  const { signal } = new AbortController();
  setBrowserGlobal(t, 'fetch', async (url, options) => {
    assert.equal(url, source);
    assert.equal(options.mode, 'cors');
    assert.equal(options.signal, signal);
    return { ok: true, blob: async () => blob };
  });
  setBrowserGlobal(t, 'createImageBitmap', async data => {
    assert.equal(data, blob);
    return bitmap;
  });

  assert.equal(await loadPortraitAtlasSource(source, signal, true), bitmap);
});

test('waits for the default image decoder when bitmap loading fails', async t => {
  const { signal } = new AbortController();
  class DecodedImage extends EventTarget {
    set src(url) {
      assert.equal(url, source);
      assert.equal(this.crossOrigin, 'anonymous');
      queueMicrotask(() => this.dispatchEvent(new Event('load')));
    }

    async decode() {
      this.decoded = true;
    }
  }
  setBrowserGlobal(t, 'fetch', async () => ({ ok: true, blob: async () => new Blob([]) }));
  setBrowserGlobal(t, 'createImageBitmap', async () => { throw new Error('Decoder rejected the image'); });
  setBrowserGlobal(t, 'Image', DecodedImage);

  const image = await loadPortraitAtlasSource(source, signal, true);
  assert.ok(image instanceof DecodedImage);
  assert.equal(image.decoded, true);
});

test('closes a bitmap that finishes decoding after eviction', async t => {
  const controller = new AbortController();
  let closes = 0;
  setBrowserGlobal(t, 'fetch', async () => ({ ok: true, blob: async () => new Blob([]) }));
  setBrowserGlobal(t, 'createImageBitmap', async () => {
    controller.abort();
    return { close() { closes++; } };
  });

  await assert.rejects(loadPortraitAtlasSource(source, controller.signal, true), { name: 'AbortError' });
  assert.equal(closes, 1);
});
