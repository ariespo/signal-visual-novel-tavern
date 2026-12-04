import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchMedia, loadMediaElement, releaseMediaElement } from '../game/media-access.mjs';
import { openingMediaCache } from '../game/opening-media-cache.mjs';
import { createStoryMusic } from '../game/music-transition.mjs';
import { createBackgroundTransition } from '../game/background-transition.mjs';

const hosted = 'https://ariespo.github.io/signal-visual-novel-media/r1/';

test('hosted media uses a locally stored response before requesting the network', async t => {
  t.mock.method(openingMediaCache, 'match', async url => url === hosted + 'cached.json' ? Response.json({ cached: true }) : undefined);
  const network = t.mock.fn(async () => Response.json({ cached: false }));
  assert.deepEqual(await (await fetchMedia(new URL(hosted + 'cached.json'), {}, network)).json(), { cached: true });
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(await (await fetchMedia(hosted + 'missing.json', {}, network)).json(), { cached: false });
  assert.equal(network.mock.callCount(), 1);
});

test('media element ignores stale cache reads and revokes the Blob URL when released', async t => {
  let resolveEarlier;
  const earlier = new Promise(resolve => { resolveEarlier = resolve; });
  const current = Response.json({ frame: 2 });
  t.mock.method(openingMediaCache, 'match', url => url === hosted + 'earlier.webp' ? earlier : Promise.resolve(current));
  const makeUrl = t.mock.method(URL, 'createObjectURL', () => 'blob:current');
  const revokeUrl = t.mock.method(URL, 'revokeObjectURL', () => {});
  const target = new EventTarget();

  loadMediaElement(target, hosted + 'earlier.webp');
  await new Promise(resolve => loadMediaElement(target, hosted + 'current.webp', resolve));
  resolveEarlier(Response.json({ frame: 1 }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(target.src, 'blob:current');
  assert.equal(makeUrl.mock.callCount(), 2);
  assert.equal(revokeUrl.mock.callCount(), 1);
  releaseMediaElement(target);
  assert.equal(revokeUrl.mock.callCount(), 2);
});

test('media element sets non-hosted URLs synchronously without using cache storage', t => {
  const match = t.mock.method(openingMediaCache, 'match', async () => undefined);
  const target = new EventTarget();
  loadMediaElement(target, 'http://127.0.0.1:47842/assets/near.webp');
  assert.equal(target.src, 'http://127.0.0.1:47842/assets/near.webp');
  assert.equal(match.mock.callCount(), 0);
});

test('story music plays a cached track and revokes it when stopped', async t => {
  t.mock.method(openingMediaCache, 'match', async () => new Response('track'));
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {});
  let sourceAtPlay;
  class TestAudio extends EventTarget {
    paused = true;
    play() { sourceAtPlay = this.src; this.paused = false; }
    pause() { this.paused = true; }
    removeAttribute(name) { delete this[name]; }
    load() {}
  }
  const music = createStoryMusic({ createAudio: () => new TestAudio(), requestFrame: () => 1, cancelFrame: () => {} });
  music.sync(hosted + 'music.mp3');
  await new Promise(resolve => setImmediate(resolve));
  assert.match(sourceAtPlay, /^blob:/);
  music.stop();
  assert.equal(revoke.mock.callCount(), 1);
});

test('a background whose cached image cannot decode falls back to the released URL', async t => {
  const source = hosted + 'background.webp';
  t.mock.method(openingMediaCache, 'match', async () => new Response('broken local image'));
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {});
  const attempts = [];
  const incoming = {
    async decode() {
      attempts.push(this.src);
      if (this.src.startsWith('blob:')) throw new Error('invalid image');
    },
  };
  const visible = {
    ownerDocument: { createElement: () => incoming },
    after() {},
    remove() {},
  };
  const background = createBackgroundTransition(visible);
  await background.show(source, { animate: false });
  assert.match(attempts[0], /^blob:/);
  assert.equal(attempts[1], source);
  assert.equal(background.ready(source), true);
  assert.equal(revoke.mock.callCount(), 1);
});
