import assert from 'node:assert/strict';
import test from 'node:test';
import { setMediaBase } from '../game/asset-url.mjs';
import { floorOptions } from '../game/floor-resources.mjs';
import { compileFloorScript } from '../game/floor-script.mjs';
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

const exampleCharacters = [
  { id: 'suzuha', variants: [{
    id: 'b', still: 'suzuha/b/still.webp', actions: [
      { id: 'timeline-004', src: 'suzuha/b/timeline-004.webp', durationMs: 0 },
      { id: 'timeline-044', src: 'suzuha/b/timeline-044.webp', durationMs: 2200 },
    ],
  }] },
  { id: 'yugo', variants: [{
    id: 'ab-2', still: 'yugo/ab-2/still.webp', actions: [
      { id: 'timeline-002', src: 'yugo/ab-2/timeline-002.webp', durationMs: 0 },
    ],
  }] },
];

test('keeps the same costume and pose during atlas loading and excludes catalog previews from enlarged shots', async () => {
  const catalog = createStageCatalog({
    characters: exampleCharacters, detailAvailable: true, loadPerformance: async () => null,
  });
  const cue = ['suzuha', 'b', 'timeline-004', '', 'close'];
  const rendering = catalog.requestPerformance(...cue);
  const [middle] = resolveStageFrame({ actors: [{
    id: 'suzuha', character: 'suzuha', variant: 'b', expression: 'timeline-004', highDetail: true,
  }] }, catalog).actors;
  assert.equal(middle.expression, 'timeline-004');
  assert.equal(middle.still, 'http://127.0.0.1:47842/assets/imported/characters/suzuha/b/still.webp');

  assert.equal(await rendering, null);
  const [far, close, farAction, closeAction] = resolveStageFrame({ actors: [
    { id: 'far', character: 'yugo', variant: 'ab-2', expression: 'timeline-002', blink: 0 },
    { id: 'close', character: 'yugo', variant: 'ab-2', expression: 'timeline-002', halfBody: true },
    { id: 'far-action', character: 'suzuha', variant: 'b', action: 'timeline-044', blink: 0 },
    { id: 'close-action', character: 'suzuha', variant: 'b', action: 'timeline-044', halfBody: true },
  ] }, createStageCatalog({ characters: exampleCharacters })).actors;
  assert.match(far.still, /\/yugo\/ab-2\/timeline-002\.webp$/);
  assert.match(close.still, /\/yugo\/ab-2\/still\.webp$/);
  assert.match(farAction.action.src, /\/suzuha\/b\/timeline-044\.webp$/);
  assert.equal(closeAction.action, null);
});

test('an authored middle shot requests the exact costume and expression atlas with blinking disabled', async () => {
  const source = '/assets/portrait-detail/performance-suzuha-b-timeline-004-still.webp';
  const catalog = createStageCatalog({
    characters: exampleCharacters, detailAvailable: true,
    loadPerformance: async (character, variant, expression, action, detail) => ({
      ...detailed, character, variant, expression, action, detail, src: source,
    }),
  });
  const { graph } = compileFloorScript(
    '阿万音铃羽|服装=常服|姿势=B|表情=timeline-004|远近=中|测试',
    floorOptions(catalog),
  );
  const [line] = Object.values(graph);
  const directions = { ...line, actors: line.actors.map(actor => ({ ...actor, blink: 0 })) };
  const [shot] = resolveStageFrame(directions, catalog).actors;
  assert.equal(shot.detail, 'close');
  assert.equal(shot.scale, 1.5625);
  await catalog.requestPerformance(shot.character, shot.variant, shot.expression, '', shot.detail);
  const [ready] = resolveStageFrame(directions, catalog).actors;
  assert.equal(ready.performanceStill.src, 'http://127.0.0.1:47842' + source);
  assert.equal(ready.performanceStill.height, 2304);
});
