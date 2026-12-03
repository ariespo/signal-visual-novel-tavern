import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createStage } from '../game/stage.mjs';

class Element extends EventTarget {
  children = [];
  dataset = {};
  style = { setProperty() {} };
  attributes = new Map();
  classes = new Set();
  classList = {
    add: value => this.classes.add(value),
    contains: value => this.classes.has(value),
    remove: value => this.classes.delete(value),
  };

  append(child) {
    this.children.push(child);
    child.parentNode = this;
  }

  remove() {
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this), 1);
  }

  querySelector(selector) {
    return this.children.find(child => '.' + child.className === selector);
  }

  querySelectorAll() { return []; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? this[name]; }
}

test('live stage waits for a renderer, relays cues and restores its still on failure', async context => {
  const frames = new Map();
  let nextFrame = 0;
  const document = { createElement: () => new Element(), defaultView: new EventTarget() };
  for (const [name, value] of Object.entries({
    document,
    requestAnimationFrame: run => (frames.set(++nextFrame, run), nextFrame),
    cancelAnimationFrame: id => frames.delete(id),
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    context.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  function draw() {
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(performance.now());
  }

  const variant = { id: 'default', still: 'fallback.webp', actions: new Map([
    ['gesture', { id: 'gesture', src: 'gesture.webm', video: true }],
  ]) };
  const catalog = {
    characters: new Map([['character', { variants: new Map([[variant.id, variant]]) }]]),
    effects: new Map(),
    findPerformance: () => null,
    awaitingPerformance: () => false,
    performanceRetryIn: () => 0,
    nativeFace: () => null,
  };
  const root = new Element();
  root.ownerDocument = document;
  const effects = new Element();
  effects.className = 'stage-effects';
  root.append(effects);
  const requests = [];
  const emote = {
    canRender: () => true,
    create: (canvas, actor, { signal }) => new Promise(resolve => {
      requests.push({ canvas, actor, signal, resolve });
    }),
  };
  const stage = createStage(root, catalog, { emote });
  const directions = { actors: [{ id: 'speaker', character: 'character', action: 'gesture', blink: 0 }] };
  const textSpeech = { actor: 'speaker', shape: () => 2 };
  stage.render(directions, { cue: 'first', textSpeech });
  const layer = root.querySelector('.stage-actor');
  const still = layer.querySelector('.stage-actor-still');
  assert.equal(still.src, variant.still);
  assert.equal(layer.querySelector('.stage-actor-motion'), undefined);
  assert.equal(layer.classList.contains('has-live-portrait'), false);

  await setImmediate();
  const request = requests[0];
  const updates = [];
  let disposals = 0;
  request.resolve({
    hasBlink: false,
    update: (actor, state) => updates.push([actor.performanceKey, state]),
    dispose: () => disposals++,
  });
  await setImmediate();
  draw();
  assert.equal(layer.classList.contains('has-live-portrait'), true);
  assert.deepEqual(updates.at(-1), ['first:gesture', { mouth: 5, eyes: 'open', visible: true, onScreen: true }]);

  stage.setBlinkVisible(false);
  assert.equal(updates.at(-1)[1].visible, false);
  assert.equal(updates.at(-1)[1].onScreen, true);
  stage.setBlinkVisible(false, { onScreen: false });
  assert.equal(updates.at(-1)[1].onScreen, false);
  stage.render(directions, { cue: 'first', animate: false });
  assert.equal(layer.classList.contains('has-live-portrait'), false);
  assert.equal(request.signal.aborted, true);
  assert.equal(disposals, 1);
  stage.setBlinkVisible(true, { onScreen: true });
  stage.render(directions, { cue: 'second' });
  assert.equal(layer.classList.contains('has-live-portrait'), false);
  await setImmediate();
  const restored = requests[1];
  restored.resolve({ hasBlink: false, update: actor => updates.push([actor.performanceKey]), dispose: () => disposals++ });
  await setImmediate();
  draw();
  assert.equal(layer.classList.contains('has-live-portrait'), true);
  assert.equal(updates.at(-1)[0], 'second:gesture');
  assert.equal(requests.length, 2);

  restored.canvas.dispatchEvent(new Event('webglcontextlost'));
  await setImmediate();
  assert.equal(layer.classList.contains('has-live-portrait'), false);
  assert.equal(layer.querySelector('.stage-actor-live'), undefined);
  assert.equal(layer.querySelector('.stage-actor-motion')?.src, 'gesture.webm');
  assert.equal(restored.signal.aborted, true);
  assert.equal(disposals, 2);

  stage.render({ actors: [] });
  stage.render({ actors: [{ ...directions.actors[0], action: undefined }] });
  await setImmediate();
  const discarded = requests[2];
  stage.render({ actors: [] });
  discarded.resolve({ dispose: () => disposals++ });
  await setImmediate();
  draw();
  assert.equal(discarded.signal.aborted, true);
  assert.equal(disposals, 3);
  assert.equal(root.querySelector('.stage-actor'), undefined);
});
