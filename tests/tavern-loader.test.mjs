import test from 'node:test';
import assert from 'node:assert/strict';
import { createReleaseLoader } from '../loader.js';

test('uses the same pinned release and floor entry after the primary CDN rejects', async () => {
  const urls = [];
  const loader = createReleaseLoader({
    mode: 'floor',
    importModule: async url => {
      urls.push(url);
      if (urls.length === 1) throw new Error('Primary unavailable');
    },
  });

  assert.equal(await loader.run(), true);
  assert.equal(urls.length, 2);
  assert.equal(urls[0].hostname, 'cdn.jsdelivr.net');
  assert.notEqual(urls[0].hostname, urls[1].hostname);
  assert.match(urls[0].pathname, /@v\d+\.\d+\.\d+\/tavern-entry\.mjs$/);
  assert.equal(urls[0].pathname, urls[1].pathname);
});

test('exhausts both URLs, offers retry and uses fresh URLs on that retry', async () => {
  const urls = [];
  const states = [];
  let online = false;
  const loader = createReleaseLoader({
    importModule: async url => {
      urls.push(url.href);
      if (!online) throw new Error('Offline');
    },
    report: state => states.push(state),
  });

  assert.equal(await loader.run(), false);
  assert.deepEqual(states, ['loading', 'failed']);
  online = true;
  assert.equal(await loader.run(), true);
  assert.deepEqual(states, ['loading', 'failed', 'loading', 'ready']);
  assert.notEqual(urls[0], urls[2]);
  assert.match(new URL(urls[2]).pathname, /@[a-f\d]{40}\/tavern\/fullscreen\.mjs$/);
  assert.ok(new URL(urls[2]).searchParams.has('signal-vn-retry'));
  assert.equal(await loader.run(), true);
  assert.equal(urls.length, 3);
});

test('a timed-out attempt cannot keep the alternate from loading or report twice', async () => {
  let resolvePrimary;
  const states = [];
  const loader = createReleaseLoader({
    timeoutMs: 10,
    importModule: url => url.hostname === 'cdn.jsdelivr.net'
      ? new Promise(resolve => { resolvePrimary = resolve; })
      : Promise.resolve(),
    report: state => states.push(state),
  });

  const pending = loader.run();
  assert.equal(loader.run(), pending);
  assert.equal(await pending, true);
  resolvePrimary();
  await Promise.resolve();
  assert.deepEqual(states, ['loading', 'ready']);
});

test('leaving the owner page removes status and stops the active retry chain', async () => {
  const states = [];
  const urls = [];
  const loader = createReleaseLoader({
    timeoutMs: 1000,
    importModule: url => {
      urls.push(url);
      return new Promise(() => {});
    },
    report: state => states.push(state),
  });

  const pending = loader.run();
  loader.stop();
  assert.equal(await pending, false);
  assert.equal(urls.length, 1);
  assert.deepEqual(states, ['loading', 'idle']);
});
