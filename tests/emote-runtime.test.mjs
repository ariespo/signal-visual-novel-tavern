import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmoteRuntime } from '../game/emote-runtime.mjs';

const base = 'http://127.0.0.1:47842/assets/emote/';
const actor = { character: 'actor', variant: 'outfit', expression: 'smile', performanceActionId: 'nod', performanceKey: '2:nod' };
const manifest = { models: [{
  character: 'actor', variant: 'outfit', file: 'actor.emtbytes', idle: 'Idle',
  expressions: { smile: 'Smile' }, actions: { nod: 'Nod' },
  mouth: { name: 'Talk', values: [0, 1, 2, 3, 4, 5] },
  blink: { names: ['Eye'], open: 10, closed: 0 },
}] };
const surface = { defaultView: { requestAnimationFrame: queueMicrotask } };

test('plays mapped tracks with the WebGL player and keeps unsupported cues on fallback', async () => {
  const events = [];
  class Player {
    async promiseLoadDataFromURL(url) { events.push(['load', url]); }
    setCoord(x, y) { events.push(['coord', x, y]); }
    set mainTimelineLabel(value) { events.push(['idle', value]); }
    set diffTimelineSlot1(value) { events.push(['expression', value]); }
    set diffTimelineSlot2(value) { events.push(['action', value]); }
    setVariable(...args) { events.push(['face', ...args]); }
    unloadData() { events.push(['unload']); }
  }
  const runtime = createEmoteRuntime(manifest, base, { document: surface, loadPlayer: async () => ({ Player }) });
  assert.equal(runtime.canRender({ ...actor, expression: 'unknown' }), false);
  assert.equal(runtime.canRender({ ...actor, performanceActionId: 'unknown' }), false);
  assert.equal(runtime.canRender(actor), true);
  const canvas = {};
  const handle = await runtime.create(canvas, actor, { signal: new AbortController().signal });
  assert.equal(handle.hasBlink, true);
  handle.update(actor, { mouth: 5, eyes: 'closed', visible: true });
  handle.update(actor, { mouth: 5, eyes: 'closed', visible: true });
  handle.update({ ...actor, performanceActionId: '', stopAction: true }, { mouth: 0, eyes: 'open', visible: true });
  handle.dispose();
  handle.dispose();
  assert.deepEqual(events.filter(([kind]) => kind === 'load'), [['load', base + 'models/actor.emtbytes']]);
  assert.deepEqual(events.filter(([kind]) => kind === 'expression'), [['expression', 'Smile']]);
  assert.deepEqual(events.filter(([kind, value]) => kind === 'action' && value === 'Nod'), [['action', 'Nod']]);
  assert.deepEqual(events.filter(([kind]) => kind === 'face'), [['face', 'Talk', 5], ['face', 'Eye', 0], ['face', 'Talk', 0], ['face', 'Eye', 10]]);
  assert.equal(events.filter(([kind]) => kind === 'unload').length, 1);
});

test('unloads a model that finishes loading after its actor left the stage', async () => {
  const controller = new AbortController();
  let resolveModel, didUnload;
  const model = new Promise(resolve => { resolveModel = resolve; });
  const unloaded = new Promise(resolve => { didUnload = resolve; });
  let requestStarted;
  const started = new Promise(resolve => { requestStarted = resolve; });
  class Player {
    promiseLoadDataFromURL() { requestStarted(); return model; }
    unloadData() { didUnload(); }
  }
  const runtime = createEmoteRuntime(manifest, base, { document: surface, loadPlayer: async () => ({ Player }) });
  const pending = runtime.create({}, actor, { signal: controller.signal });
  await started;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  resolveModel();
  await unloaded;
});
