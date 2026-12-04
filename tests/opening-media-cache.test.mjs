import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpeningMediaCache } from '../game/opening-media-cache.mjs';

function memoryCacheStorage() {
  const stores = new Map();
  return {
    async has(name) { return stores.has(name); },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const files = stores.get(name);
      return {
        async keys() { return [...files.keys()].map(url => new Request(url)); },
        async put(url, response) { files.set(String(url), response.clone()); },
      };
    },
    async match(url, { cacheName }) { return stores.get(cacheName)?.get(String(url))?.clone(); },
    async delete(name) { return stores.delete(name); },
    async keys() { return [...stores.keys()]; },
  };
}

const cue = { url: 'https://example.com/r1/manifests/cue.json', bytes: 2 };
const atlas = { url: 'https://media.example.com/r1/atlases/page.webp', bytes: 4 };
const music = { url: 'https://example.com/r1/audio/opening.ogg', bytes: 3 };

test('starts empty and shares verified downloads across new player instances', async () => {
  const cacheStorage = memoryCacheStorage();
  const player = createOpeningMediaCache({ cacheStorage, fetchImpl: async () => (
    new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': '22' } })
  ) });

  assert.deepEqual(await player.inspect([cue]), {
    available: true, cachedCount: 0, totalCount: 1, cachedBytes: 0, totalBytes: 2,
  });
  assert.equal(await player.match(cue.url), undefined);
  assert.deepEqual(await cacheStorage.keys(), []);
  await player.download([cue]);

  const reopened = createOpeningMediaCache({ cacheStorage, fetchImpl: () => assert.fail('already downloaded') });
  assert.deepEqual(await reopened.download([cue]), {
    available: true, cachedCount: 1, totalCount: 1, cachedBytes: 2, totalBytes: 2,
  });
  const cached = await reopened.match(new URL(cue.url));
  assert.equal(cached.headers.get('Content-Type'), 'application/json');
  assert.deepEqual(await cached.json(), {});
  assert.equal(await reopened.match(cue.url.replace('/r1/', '/r2/')), undefined);

  await cacheStorage.open('unrelated');
  await reopened.clear();
  assert.deepEqual(await cacheStorage.keys(), ['unrelated']);
});

test('never stores short or partial responses and retries only missing files', async () => {
  const cacheStorage = memoryCacheStorage();
  const calls = [];
  const progress = [];
  let retry = false;
  const player = createOpeningMediaCache({ cacheStorage, fetchImpl: async url => {
    calls.push(url);
    if (url === cue.url) return new Response('{}');
    if (url === atlas.url) return new Response(retry ? 'webp' : 'w');
    return new Response('ogg', { status: retry ? 200 : 206 });
  } });

  await assert.rejects(player.download([cue, atlas, music], { onProgress: status => progress.push(status) }), AggregateError);
  assert.deepEqual(progress.map(status => status.cachedCount), [0, 1]);
  assert.equal(await player.match(atlas.url), undefined);
  assert.equal(await player.match(music.url), undefined);
  retry = true;
  calls.length = 0;
  assert.deepEqual(await player.download([cue, atlas, music]), {
    available: true, cachedCount: 3, totalCount: 3, cachedBytes: 9, totalBytes: 9,
  });
  assert.deepEqual(calls.sort(), [atlas.url, music.url].sort());
});

test('cancellation keeps completed files and aborts outstanding requests', async () => {
  const controller = new AbortController();
  let aborted = false;
  const player = createOpeningMediaCache({ cacheStorage: memoryCacheStorage(), fetchImpl: async (url, { signal }) => {
    if (url === cue.url) return new Response('{}');
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
      aborted = true;
      reject(signal.reason);
    }, { once: true }));
  } });

  await assert.rejects(player.download([cue, atlas], {
    signal: controller.signal,
    onProgress: ({ cachedCount }) => { if (cachedCount === 1) controller.abort(); },
  }), { name: 'AbortError' });
  assert.equal(aborted, true);
  assert.equal((await player.inspect([cue, atlas])).cachedCount, 1);
});

test('blocked browser storage is reported and leaves the normal network path available', async () => {
  const blocked = async () => { throw new DOMException('Blocked', 'SecurityError'); };
  const player = createOpeningMediaCache({ cacheStorage: { has: blocked, match: blocked, open: blocked, delete: blocked } });

  assert.deepEqual(await player.inspect([cue]), {
    available: false, cachedCount: 0, totalCount: 1, cachedBytes: 0, totalBytes: 2,
  });
  assert.equal(await player.match(cue.url), undefined);
  assert.equal(await player.clear(), false);
  await assert.rejects(player.download([cue]), /无法使用/);
});
