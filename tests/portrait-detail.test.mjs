import assert from 'node:assert/strict';
import test from 'node:test';
import { setMediaBase } from '../game/asset-url.mjs';
import { paintPortrait } from '../game/portrait-composition.mjs';
import { createStageCatalog, resolveStageFrame } from '../game/stage-model.mjs';

setMediaBase('http://127.0.0.1:47842/');

const identity = ['kurisu', 'c-lab-coat', '', ''];
const body = [0, 0, 60, 90, 30, 2];
const closed = [65, 0, 30, 28, 43, 9];
const aperture = [100, 0, 17, 8, 45, 23];
const base = {
  character: identity[0], variant: identity[1], expression: identity[2], action: identity[3],
  width: 1536, height: 1536, durationMs: 0,
  src: 'performance-kurisu-default.webp', frames: [{ body, mouth: [null, aperture, aperture] }],
};
const detailed = {
  ...base, width: 2304, height: 2304, detail: 'close',
  src: '/assets/portrait-detail/performance-kurisu-close.webp',
  frames: [{ ...base.frames[0], blink: [closed, closed, closed] }],
};
function setup(loadPerformance) {
  return createStageCatalog({
    local: [base.src, 'close-kurisu-c-lab-coat-still.webp', 'actor-face-kurisu-open-0.webp'],
    characters: [{ id: identity[0], variants: [{ id: identity[1], still: 'kurisu/c-lab-coat/still.webp' }] }],
    performances: [base], loadPerformance, detailAvailable: true,
  });
}
const near = { actors: [{ id: 'lead', character: identity[0], variant: identity[1], halfBody: true }] };

test('keeps the near portrait out of the legacy whole-face frame bank and uses a separate HD cache', async () => {
  const calls = [];
  const catalog = setup(async (...args) => { calls.push(args); return detailed; });
  const [fallback] = resolveStageFrame(near, catalog).actors;
  assert.equal(fallback.detail, 'close');
  assert.equal(fallback.face, null);
  assert.equal(fallback.performanceStill.height, 1536);
  assert.equal((await catalog.requestPerformance(...identity, 'close')).height, 2304);
  assert.deepEqual(calls, [[...identity, 'close']]);
  assert.equal(catalog.findPerformance(...identity).height, 1536);
  const [ready] = resolveStageFrame(near, catalog).actors;
  assert.equal(ready.performanceStill.height, 2304);
  assert.ok(ready.performanceStill.hasBlink);
  assert.match(ready.performanceStill.src, /\/assets\/portrait-detail\//u);
});

test('paints the corresponding eye and mouth patch without replacing the portrait body', () => {
  const calls = [];
  const image = {};
  const context = {
    canvas: { width: 2304, height: 2304 },
    clearRect: (...args) => calls.push(['clear', ...args]),
    drawImage: (_, ...args) => calls.push(['draw', ...args]),
  };
  paintPortrait(context, image, detailed.frames[0], 2, 'closed');
  assert.deepEqual(calls, [
    ['clear', 0, 0, 2304, 2304],
    ['draw', 0, 0, 60, 90, 30, 2, 60, 90],
    ['clear', 43, 9, 30, 28],
    ['draw', 65, 0, 30, 28, 43, 9, 30, 28],
  ]);
});

test('uses the neutral blink atlas for middle and far portraits without changing their framing', async () => {
  const catalog = setup(async () => detailed);
  await catalog.requestPerformance(...identity, 'close');
  const actors = [
    { ...near.actors[0], id: 'middle', halfBody: false, highDetail: true, scale: 1.5, y: 146 },
    { ...near.actors[0], id: 'far', halfBody: false, scale: 1, y: 100 },
  ];
  const visible = resolveStageFrame({ actors }, catalog).actors;
  assert.deepEqual(visible.map(actor => [actor.scale, actor.y, actor.anchorOffset]), [[1.5, 146, 0], [1, 100, 0]]);
  assert.ok(visible.every(actor => actor.performanceStill.hasBlink && actor.face === null));
});
