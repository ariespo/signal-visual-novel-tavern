import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlinkClock, createTextSpeech } from '../game/portrait-performance.mjs';
import { createStageCatalog, resolveStageFrame } from '../game/stage-model.mjs';
import {
  advancePortraitPlayback, paintPortrait, portraitFrameIndex, portraitPageWindow, updatePortraitFace,
} from '../game/portrait-composition.mjs';

test('measures each 2–4 second wait from the last actual blink onset', () => {
  const draws = [0, .5, 1, 0];
  const blink = createBlinkClock(16, () => draws.shift());
  assert.equal(blink(100, true), 'open');
  assert.equal(blink(2099, true), 'open');
  assert.equal(blink(2108, true), 'closed');
  assert.equal(blink(2207, true), 'closed');
  assert.equal(blink(2208, true), 'open');
  assert.equal(blink(5107, true), 'open');
  assert.equal(blink(5108, true), 'closed');
  assert.equal(blink(9107, true), 'open');
  assert.equal(blink(9108, true), 'closed');
  assert.deepEqual(draws, []);
});

test('keeps separate actors independent and starts a fresh wait when the stage returns', () => {
  const first = createBlinkClock(16, () => .25);
  const second = createBlinkClock(16, () => .75);
  assert.equal(first(0, true), 'open');
  assert.equal(second(0, true), 'open');
  assert.equal(first(2500, true), 'closed');
  assert.equal(second(2500, true), 'open');
  assert.equal(first(2510, false), 'open');
  assert.equal(second(2510, false), 'open');
  assert.equal(first(10_000, true), 'open');
  assert.equal(second(10_000, true), 'open');
  assert.equal(first(12_499, true), 'open');
  assert.equal(first(12_500, true), 'closed');
  assert.equal(second(12_500, true), 'open');
  assert.equal(second(13_500, true), 'closed');
});

test('keeps a short text speech cue ready while a cold portrait decodes', () => {
  let now = 0;
  const cue = createTextSpeech('speaker', '你好！', () => now);
  assert.equal(cue.active(), false);
  assert.equal(cue.shape(), 0);
  now = 4000;
  assert.equal(cue.remaining(), 440);
  assert.equal(cue.start(), true);
  assert.equal(cue.active(), true);
  assert.equal(cue.shape(), 1);
  now += 185;
  assert.equal(cue.shape(), 2);
  assert.equal(cue.start(), false);
  assert.equal(cue.shape(), 2);
  cue.pause(true);
  now += 800;
  assert.equal(cue.active(), false);
  cue.pause(false);
  assert.equal(cue.shape(), 2);
  cue.stop();
  assert.equal(cue.remaining(), 0);
  assert.equal(cue.start(), false);
});

test('retains consecutive motion samples over a delayed page or browser callback', () => {
  const entry = { frameRate: 30, frames: Array(3).fill({}) };
  const playback = { index: null, due: null, stalledAt: null };
  assert.equal(advancePortraitPlayback(entry, playback, 0, 'ready'), 'advanced');
  assert.equal(advancePortraitPlayback(entry, playback, 16.7, 'ready'), 'hold');
  assert.equal(advancePortraitPlayback(entry, playback, 34, 'waiting'), 'hold');
  assert.equal(playback.index, 0);
  assert.equal(advancePortraitPlayback(entry, playback, 350, 'ready'), 'advanced');
  assert.equal(playback.index, 1);
  assert.equal(advancePortraitPlayback(entry, playback, 360, 'ready'), 'hold');
  assert.equal(advancePortraitPlayback(entry, playback, 367, 'ready'), 'advanced');
  assert.equal(playback.index, 2);
  assert.equal(advancePortraitPlayback(entry, playback, 392, 'ready'), 'hold');
  assert.equal(advancePortraitPlayback(entry, playback, 400, 'ready'), 'finished');
  assert.equal(portraitFrameIndex(entry, 34), 1);
  assert.equal(portraitFrameIndex({ frames: entry.frames }, 34), 0);
});

test('prefetches the actual page sequence within budget and wraps loop pages', () => {
  const pages = Array(4).fill({ atlasWidth: 100, atlasHeight: 100 });
  const entry = {
    pages, frames: [0, 0, 1, 1, 2, 3].map(page => ({ page })),
    loopStartFrame: 2, loopEndFrame: 6,
  };
  assert.deepEqual([...portraitPageWindow(entry, 0, 22000)], [0, 1]);
  assert.deepEqual([...portraitPageWindow(entry, 5, 30000)], [3, 1, 2]);
  assert.deepEqual([...portraitPageWindow(entry, 4, 1)], [2]);
  const playback = { index: null, due: null, stalledAt: null };
  assert.equal(advancePortraitPlayback(entry, playback, 200, 'waiting'), 'hold');
  assert.equal(advancePortraitPlayback(entry, playback, 5199, 'waiting'), 'hold');
  assert.equal(advancePortraitPlayback(entry, playback, 5200, 'waiting'), 'finished');
  assert.equal(advancePortraitPlayback(entry, playback, 240, 'failed'), 'finished');
});

test('catches up a late compact action using only decoded frames', () => {
  const entry = { detail: 'tight-motion', frameRate: 30, frames: Array(8).fill({}) };
  const playback = { index: null, due: null, stalledAt: null };
  assert.equal(advancePortraitPlayback(entry, playback, 0, 'ready', () => true), 'advanced');
  assert.equal(advancePortraitPlayback(entry, playback, 34, 'waiting', () => false), 'hold');
  assert.equal(advancePortraitPlayback(entry, playback, 169, 'ready', index => index < 3), 'advanced');
  assert.equal(playback.index, 2);
  assert.equal(advancePortraitPlayback(entry, playback, 190, 'ready', () => true), 'advanced');
  assert.equal(playback.index, 3);
  assert.equal(advancePortraitPlayback(entry, playback, 370, 'ready', () => true), 'advanced');
  assert.equal(playback.index, 5);
  assert.equal(advancePortraitPlayback(entry, playback, 387, 'ready', () => true), 'advanced');
  assert.equal(playback.index, 6);
  assert.equal(advancePortraitPlayback(entry, playback, 420, 'ready', () => true), 'advanced');
  assert.equal(playback.index, 7);
  assert.equal(advancePortraitPlayback(entry, playback, 454, 'ready', () => true), 'finished');
});

test('reserves the next compact motion page when several actors share the cache', () => {
  const entry = {
    detail: 'motion',
    pages: Array(4).fill({ atlasWidth: 3072, atlasHeight: 3072 }),
    frames: [0, 0, 1, 1, 2, 3].map(page => ({ page })),
    loopStartFrame: 2,
    loopEndFrame: 6,
  };
  const perActorBudget = 32 * 1024 * 1024 / 3;
  assert.deepEqual([...portraitPageWindow(entry, 0, perActorBudget)], [0, 1]);
  assert.deepEqual([...portraitPageWindow(entry, 5, perActorBudget)], [3, 1]);
  assert.deepEqual([...portraitPageWindow({ ...entry, detail: 'close' }, 0, perActorBudget)], [0]);
  assert.deepEqual([...portraitPageWindow(entry, 0, perActorBudget, 1)], [0]);
});

test('restores only the old facial patch region when the underlying pose holds', () => {
  const frame = { body: [10, 10, 120, 120, 20, 20], mouth: [null, [12, 30, 7, 8, 18, 23]] };
  const calls = [];
  const context = {
    clearRect: (...values) => calls.push(['clear', ...values]),
    drawImage: (image, ...values) => calls.push(['draw', ...values]),
  };
  updatePortraitFace(context, {}, frame, 1, 'open', 0, 'open');
  assert.deepEqual(calls, [['clear', 18, 23, 7, 8], ['draw', 10, 13, 5, 8, 20, 23, 5, 8]]);
});

test('clears the previous portrait and its exposed face patch before painting the next pose', () => {
  const previous = {
    frame: { body: [1, 2, 120, 100, 40, 60], mouth: [null], blink: [[3, 4, 30, 20, 30, 45]] },
    mouth: 0,
    eyes: 'closed',
  };
  const frame = { body: [10, 20, 110, 95, 60, 70], mouth: [null] };
  const image = {};
  const calls = [];
  const context = {
    canvas: { width: 500, height: 400 },
    clearRect: (...values) => calls.push(['clear', ...values]),
    drawImage: (...values) => calls.push(['draw', ...values]),
  };

  paintPortrait(context, image, frame, 0, 'open', previous);
  assert.deepEqual(calls, [['clear', 30, 45, 130, 115], ['draw', image, 10, 20, 110, 95, 60, 70, 110, 95]]);
});

test('keeps full-detail stills and binds compact 30 fps motion independently', async () => {
  const character = 'suzuha', variant = 'a', expression = 'timeline-020', action = 'timeline-050';
  const asset = (detail, crop, width, height, gesture = '') => ({
    character, variant, expression, action: gesture, detail, crop, width, height,
    src: `/assets/portrait-detail/performance-suzuha-${detail}.webp`,
    durationMs: gesture ? 67 : 0, frameRate: gesture ? 30 : 15,
    frames: Array(gesture ? 2 : 1).fill({ body: [0, 0, 5, 5, 0, 0], mouth: [null, null, null] }),
  });
  const still = asset('tight', { size: 7168, left: 1536, top: 0 }, 4096, 2560);
  const compact = asset('tight-motion', { size: 3584, left: 768, top: 0 }, 2048, 1280, action);
  const sharp = asset('sharp-motion', { size: 5376, left: 1152, top: 0 }, 3072, 1920, action);
  const fullBody = asset('motion', undefined, 1536, 1536, action);
  const entries = new Map([still, compact, sharp, fullBody].map(entry => [entry.detail, entry]));
  const catalog = createStageCatalog({
    characters: [{ id: character, variants: [{ id: variant, still: `${character}/${variant}/still.webp`, actions: [
      { id: expression, src: `${character}/${variant}/${expression}.webp`, durationMs: 0 },
      { id: action, src: `${character}/${variant}/${action}.webp`, durationMs: 67 },
    ] }] }],
    detailAvailable: true, tightDetailAvailable: true, motionDetailAvailable: true, sharpMotionAvailable: true,
    loadPerformance: (_character, _variant, _expression, _action, quality) => entries.get(quality),
  });
  assert.equal(catalog.requestPerformance(character, variant, expression, '', 'tight-motion'), null);
  assert.ok(await catalog.requestPerformance(character, variant, expression, '', 'tight'));
  assert.ok(await catalog.requestPerformance(character, variant, expression, action, 'tight-motion'));
  assert.ok(await catalog.requestPerformance(character, variant, expression, action, 'motion'));
  const directions = { actors: [{
    id: character, character, variant, expression, action, halfBody: true, scale: 3.1,
  }] };
  const [portrait] = resolveStageFrame(directions, catalog).actors;
  assert.equal(portrait.performanceStill.width, 4096);
  assert.equal(portrait.performanceAction.width, 2048);
  assert.equal(portrait.performanceAction.frameRate, 30);
  const [small] = resolveStageFrame(directions, catalog, { stagePixelHeight: 650 }).actors;
  assert.equal(small.performanceAction.detail, 'tight-motion');
  const [waiting] = resolveStageFrame(directions, catalog, { stagePixelHeight: 996 }).actors;
  assert.equal(waiting.performanceAction, null);
  assert.equal(waiting.pendingPerformanceAction, true);
  assert.equal(waiting.performanceStill.detail, 'tight');
  assert.ok(await catalog.requestPerformance(character, variant, expression, action, 'sharp-motion'));
  const [desktop] = resolveStageFrame(directions, catalog, { stagePixelHeight: 1024 }).actors;
  assert.equal(desktop.performanceAction.detail, 'sharp-motion');
  assert.equal(desktop.performanceAction.width, 3072);
  assert.equal(desktop.performanceAction.frameRate, 30);
  const [oversized] = resolveStageFrame(directions, catalog, { stagePixelHeight: 1200 }).actors;
  assert.equal(oversized.performanceAction, null);
  assert.equal(oversized.pendingPerformanceAction, false);
  assert.equal(oversized.action, null);
  assert.equal(oversized.performanceStill.width, 4096);
});

test('uses a taller tight still for Faris without changing the group framing or the motion crop', async () => {
  const character = 'faris', variant = 'b-4', action = 'timeline-040';
  const actors = [
    { id: 'faris', character, variant, action, halfBody: true, scale: 3.1, closeScale: .98, x: 18 },
    { id: 'middle', character, variant, halfBody: true, scale: 3.1, x: 50 },
    { id: 'right', character, variant, halfBody: true, scale: 3.1, x: 82 },
  ];
  const framing = ({ x, y, scale, anchorOffset }) => ({ x, y, scale, anchorOffset });
  for (const height of [2560, 2688]) {
    const asset = (detail, width, height, crop, gesture = '') => ({
      character, variant, expression: '', action: gesture, detail, width, height, crop,
      src: `/assets/portrait-detail/performance-faris-${detail}.webp`,
      durationMs: gesture ? 67 : 0, frameRate: gesture ? 30 : 15,
      frames: [{ body: [0, 0, 5, 5, 0, 0], mouth: [null, null, null] }],
    });
    const stills = [
      asset('tight', 4096, height, { size: 7168, left: 1536, top: 0 }),
      asset('close', 2304, 2304),
      asset('sharp-motion', 3072, 1920, { size: 5376, left: 1152, top: 0 }, action),
    ];
    const catalog = createStageCatalog({
      characters: [{ id: character, variants: [{ id: variant, still: `${character}/${variant}/still.webp`, actions: [
        { id: action, src: `${character}/${variant}/${action}.webp`, durationMs: 67 },
      ] }] }],
      detailAvailable: true, tightDetailAvailable: true, sharpMotionAvailable: true,
      loadPerformance: (_character, _variant, _expression, _action, quality) => stills.find(entry => entry.detail === quality),
    });
    assert.ok(await catalog.requestPerformance(character, variant, '', '', 'close'));
    const [pending] = resolveStageFrame({ actors }, catalog).actors;
    assert.equal(pending.detail, 'tight');
    assert.equal(pending.performanceStill.detail, 'close');

    assert.ok(await catalog.requestPerformance(character, variant, '', '', 'tight'));
    assert.ok(await catalog.requestPerformance(character, variant, '', action, 'sharp-motion'));
    const [group] = resolveStageFrame({ actors }, catalog).actors;
    const expectedDetail = height === 2688 ? 'tight' : 'close';
    assert.equal(group.detail, expectedDetail);
    assert.equal(group.performanceStill.detail, expectedDetail);
    assert.deepEqual(framing(group), framing(pending));
    assert.equal(group.motionDetail, 'close');

    const [raisedPair] = resolveStageFrame({ actors: [{ ...actors[0], framingY: -6 }, actors[2]] }, catalog,
      { stagePixelHeight: 1200 }).actors;
    assert.equal(raisedPair.detail, expectedDetail);
    assert.equal(raisedPair.motionDetail, 'close');
    assert.ok(!raisedPair.motionQualities.includes('sharp-motion'));
    assert.equal(raisedPair.performanceAction, null);
    const [pair] = resolveStageFrame({ actors: [actors[0], actors[2]] }, catalog, { stagePixelHeight: 1200 }).actors;
    assert.equal(pair.detail, 'tight');
    assert.equal(pair.performanceAction?.detail, 'sharp-motion');
  }
});

test('allows cropped motion for the focused actor only in a group of three close actors', async () => {
  const character = 'suzuha', variant = 'a', action = 'timeline-050';
  const sharpMotion = {
    character, variant, expression: '', action, detail: 'sharp-motion', width: 3072, height: 1920,
    crop: { size: 5376, left: 1152, top: 0 },
    src: '/assets/portrait-detail/performance-suzuha-sharp-motion.webp', durationMs: 67, frameRate: 30,
    frames: [{ body: [0, 0, 5, 5, 0, 0], mouth: [null, null, null] }],
  };
  const catalog = createStageCatalog({
    characters: [{ id: character, variants: [{ id: variant, still: `${character}/${variant}/still.webp`, actions: [
      { id: action, src: `${character}/${variant}/${action}.webp`, durationMs: 67 },
    ] }] }],
    detailAvailable: true, tightDetailAvailable: true, sharpMotionAvailable: true,
    loadPerformance: () => sharpMotion,
  });
  assert.ok(await catalog.requestPerformance(character, variant, '', action, 'sharp-motion'));
  const actors = ['left', 'speaker', 'right'].map((id, index) => ({
    id, character, variant, action, halfBody: true, scale: 3.1, x: 18 + index * 32,
  }));
  const selectedMotion = directions => resolveStageFrame(directions, catalog, { stagePixelHeight: 1200 })
    .actors.map(actor => [actor.motionDetail, actor.performanceAction?.detail ?? null]);
  assert.deepEqual(selectedMotion({ actors, focus: 'speaker' }), [
    ['close', null], ['tight', 'sharp-motion'], ['close', null],
  ]);
  for (const focus of [undefined, 'offstage']) {
    assert.deepEqual(selectedMotion({ actors, focus }), [['close', null], ['close', null], ['close', null]]);
  }
  const raised = [actors[0], { ...actors[1], framingY: -16 }, actors[2]];
  assert.deepEqual(selectedMotion({ actors: raised, focus: 'speaker' }), [['close', null], ['close', null], ['close', null]]);
});
