import assert from 'node:assert/strict';
import test from 'node:test';
import { mountOpeningMediaDialog } from '../game/opening-media-dialog.mjs';

const pack = { id: 'r1-opening', entries: [{ url: 'https://example.com/r1/stage.webp', bytes: 2_000_000 }] };
const empty = { available: true, cachedCount: 0, totalCount: 1, cachedBytes: 0, totalBytes: 2_000_000 };
const complete = { ...empty, cachedCount: 1, cachedBytes: empty.totalBytes };

function player({ state = empty, stored = new Map(), download } = {}) {
  class Element extends EventTarget {
    click() { if (!this.disabled && !this.hidden) this.dispatchEvent(new Event('click')); }
  }
  const parts = new Map(['status', 'progress', 'download', 'pause', 'clear', 'close']
    .map(name => [name, new Element()]));
  const dialog = { open: false, querySelector: id => parts.get(id.replace('#opening-media-', '')) };
  const calls = [];
  const manager = mountOpeningMediaDialog({
    dialog, pack,
    cache: {
      inspect: async entries => { assert.equal(entries, pack.entries); return state; },
      download: download ?? (async (_entries, { onProgress }) => (onProgress(complete), state = complete)),
      clear: async () => (state = empty, true),
    },
    storage: () => ({ getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) }),
    canOffer: () => true,
    open: parent => { calls.push(parent); dialog.open = true; },
    close: () => { dialog.open = false; },
  });
  return { ...manager, dialog, parts, calls, stored };
}

test('offers the missing pack once and only starts downloads after the player chooses it', async () => {
  let requests = 0;
  const initial = player({ download: async () => { requests++; return complete; } });
  await initial.offer();
  assert.equal(initial.dialog.open, true);
  assert.equal(requests, 0);
  assert.match(initial.parts.get('status').textContent, /2 MB/);
  initial.parts.get('close').click();
  assert.equal(initial.dialog.open, false);
  const later = player({ stored: initial.stored });
  await later.offer();
  assert.equal(later.dialog.open, false);
  await later.show('system');
  assert.deepEqual(later.calls, ['system']);
});

test('keeps an explicit download running after returning to play and can clear completed files', async () => {
  const ui = player();
  await ui.offer();
  ui.parts.get('download').click();
  assert.equal(ui.parts.get('close').textContent, '边下载边玩');
  ui.parts.get('close').click();
  assert.equal(ui.dialog.open, false);
  await new Promise(resolve => setImmediate(resolve));
  await ui.show();
  assert.match(ui.parts.get('status').textContent, /已下载/);
  ui.parts.get('clear').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.parts.get('download').disabled, false);
});

test('skips automatic offers when cache is complete or the browser blocks access', async () => {
  for (const state of [complete, { ...empty, available: false }]) {
    const ui = player({ state });
    await ui.offer();
    assert.equal(ui.dialog.open, false);
    await ui.show();
    assert.equal(ui.parts.get('download').disabled, true);
  }
});
