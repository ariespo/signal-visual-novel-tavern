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

test('retries a temporary portrait bridge failure on replay and remembers unsupported combinations', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const cue = [...identity, 'close'];
  let attempts = 0;
  const catalog = setup(async () => {
    if (++attempts === 1) throw new Error('Portrait render queue is busy');
    return detailed;
  });
  assert.equal(await catalog.requestPerformance(...cue), null);
  assert.equal(catalog.awaitingPerformance(...cue), false);
  assert.equal(catalog.requestPerformance(...cue), null);
  assert.equal(attempts, 1);
  t.mock.timers.tick(3000);
  assert.equal(catalog.awaitingPerformance(...cue), true);
  assert.equal((await catalog.requestPerformance(...cue)).height, 2304);
  assert.equal(attempts, 2);
  const unsupported = setup(async () => null);
  assert.equal(await unsupported.requestPerformance(...cue), null);
  t.mock.timers.tick(3000);
  assert.equal(unsupported.awaitingPerformance(...cue), false);
});

test('requests a cropped high-resolution atlas only for suitable close shots and keeps the same framing', async () => {
  const tight = {
    ...detailed, detail: 'tight', width: 4096, height: 2560,
    src: '/assets/portrait-detail/performance-kurisu-tight.webp',
    crop: { size: 7168, left: 1536, top: 0 },
  };
  const calls = [];
  const catalog = createStageCatalog({
    local: [base.src],
    characters: [{ id: identity[0], variants: [{ id: identity[1], still: 'kurisu/c-lab-coat/still.webp' }] }],
    performances: [base], detailAvailable: true, tightDetailAvailable: true,
    loadPerformance: async (...args) => {
      calls.push(args);
      return args.at(-1) === 'tight' ? tight : detailed;
    },
  });
  const directions = { actors: [{ ...near.actors[0], scale: 3.1 }] };
  await catalog.requestPerformance(...identity, 'close');
  const [before] = resolveStageFrame(directions, catalog).actors;
  assert.equal(before.detail, 'tight');
  assert.equal(before.performanceStill.width, 2304);
  await catalog.requestPerformance(...identity, 'tight');
  const [after] = resolveStageFrame(directions, catalog).actors;
  assert.equal(after.performanceStill.width, 4096);
  assert.deepEqual(after.performanceStill.crop, tight.crop);
  assert.deepEqual([before.x, before.y, before.scale, before.anchorOffset],
    [after.x, after.y, after.scale, after.anchorOffset]);
  assert.deepEqual(calls, [[...identity, 'close'], [...identity, 'tight']]);
  const pair = { actors: [...directions.actors, { ...directions.actors[0], id: 'right', x: 65 }] };
  assert.deepEqual(resolveStageFrame(pair, catalog).actors.map(actor => actor.detail), ['tight', 'tight']);
  const group = { actors: [...pair.actors, { ...directions.actors[0], id: 'center', x: 50 }] };
  assert.deepEqual(resolveStageFrame(group, catalog).actors.map(actor => [actor.detail, actor.motionDetail]),
    [['tight', 'close'], ['tight', 'close'], ['tight', 'close']]);
  group.actors[2] = { ...group.actors[2], y: 75 };
  assert.deepEqual(resolveStageFrame(group, catalog).actors.map(actor => actor.detail), ['tight', 'tight', 'close']);
  const [middle] = resolveStageFrame({
    actors: [{ ...near.actors[0], halfBody: false, highDetail: true }],
  }, catalog).actors;
  assert.equal(middle.detail, 'close');
  assert.equal(middle.performanceStill.width, 2304);
});

test('uses the cropped still for the lab close-up while keeping group gestures compact', () => {
  const cues = [
    ['ruka', 'ac-3', 'timeline-017'],
    ['kurisu', 'c-lab-coat', ''],
    ['suzuha', 'a', 'timeline-020'],
  ];
  const catalog = createStageCatalog({
    characters: cues.map(([id, variant, expression]) => ({
      id, variants: [{ id: variant, still: `${id}/${variant}/still.webp`, actions: [
        ...(expression ? [{ id: expression, src: `${id}/${variant}/${expression}.webp`, durationMs: 0 }] : []),
        { id: 'timeline-052', src: `${id}/${variant}/timeline-052.webp`, durationMs: 1700 },
      ] }],
    })),
    detailAvailable: true, tightDetailAvailable: true, motionDetailAvailable: true,
  });
  const directions = { actors: cues.map(([character, variant, expression], index) => ({
    id: character, character, variant, expression, action: 'timeline-052', halfBody: true,
    scale: character === 'kurisu' ? 2.852 : 3.1, x: [24, 50, 76][index], fixedPosition: true,
  })) };
  const frame = resolveStageFrame(directions, catalog);
  assert.deepEqual(frame.actors.map(actor => [actor.expression, actor.detail, actor.motionDetail]),
    cues.map(([, , expression]) => [expression, 'tight', 'close']));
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

function suzuhaFloorOptions() {
  const variants = [
    ['a', 'timeline-020', '表情_楽しい00', 'timeline-050'],
    ['b', 'timeline-016', '楽しい00', 'timeline-044'],
    ['a-2', 'timeline-020', '表情_楽しい00', 'timeline-050'],
    ['b-4', 'timeline-016', '楽しい00', 'timeline-044'],
  ].map(([id, expression, label, action]) => ({
    id, still: `suzuha/${id}/still.webp`,
    actions: [
      { id: expression, label, src: `suzuha/${id}/${expression}.webp`, durationMs: 0 },
      { id: action, label: '笑い', src: `suzuha/${id}/${action}.webp`, durationMs: 2200 },
    ],
  }));
  return floorOptions(createStageCatalog({ characters: [{ id: 'suzuha', variants }] }));
}

test('routes an AI-authored Suzuha B laugh to the original casual A performance', () => {
  const options = suzuhaFloorOptions();
  const first = compileFloorScript(
    '阿万音铃羽|服装=常服|姿势=B|表情=高兴|动作=笑出声|站位=中|远近=近|噗哈哈！冈部你这敬礼的架势还挺像模像样的嘛！那我也不能输给队长，得赶紧上去把水分补满才行！',
    options,
  );
  const [line] = Object.values(first.graph);
  assert.deepEqual(first.warnings, []);
  assert.deepEqual(line.actors[0], {
    id: 'suzuha', character: 'suzuha', variant: 'a', expression: 'timeline-020', action: 'timeline-050',
    x: 50, scale: 3.1, z: 20, halfBody: true,
  });

  const continuation = compileFloorScript([
    '铃羽|站位=右|笑容还在。',
    '铃羽|表情=默认|笑完回到 B 姿势。',
  ].join('\n'), options, line);
  assert.deepEqual(continuation.warnings, []);
  const [smiling, reset] = Object.values(continuation.graph).map(node => node.actors[0]);
  assert.deepEqual([smiling.variant, smiling.expression, smiling.action, smiling.x], ['a', 'timeline-020', undefined, 62]);
  assert.deepEqual([reset.variant, reset.expression, reset.x], ['b', undefined, 62]);
});

test('translates native cue IDs in the same costume and preserves a military B laugh on its own', () => {
  const { graph, warnings } = compileFloorScript([
    '铃羽|服装=军服|姿势=B|表情=timeline-016|动作=timeline-044|测试原始轨道号',
    '铃羽|表情=默认|动作=笑出声|军服 B 自带的动作',
  ].join('\n'), suzuhaFloorOptions());
  assert.deepEqual(warnings, []);
  const [joy, motionOnly] = Object.values(graph).map(node => node.actors[0]);
  assert.deepEqual([joy.variant, joy.expression, joy.action], ['a-2', 'timeline-020', 'timeline-050']);
  assert.deepEqual([motionOnly.variant, motionOnly.expression, motionOnly.action], ['b-4', undefined, 'timeline-044']);
});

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
    [
      '阿万音铃羽|服装=常服|姿势=B|表情=timeline-004|远近=中|中景',
      '阿万音铃羽|远近=远|远景',
      '阿万音铃羽|远近=近|近景',
    ].join('\n'),
    floorOptions(catalog),
  );
  const [line, far, near] = Object.values(graph);
  const directions = { ...line, actors: line.actors.map(actor => ({ ...actor, blink: 0 })) };
  const [shot] = resolveStageFrame(directions, catalog).actors;
  assert.equal(shot.detail, 'close');
  assert.equal(shot.scale, 1.4375);
  assert.equal(shot.y, 146);
  assert.deepEqual([far.actors[0].scale, near.actors[0].scale], [1, 3.1]);
  await catalog.requestPerformance(shot.character, shot.variant, shot.expression, '', shot.detail);
  const [ready] = resolveStageFrame(directions, catalog).actors;
  assert.equal(ready.performanceStill.src, 'http://127.0.0.1:47842' + source);
  assert.equal(ready.performanceStill.height, 2304);
});

// The native 2304 px atlas bounds are measured at an authored pose. Project the
// relevant vertical pixel using the stage's 93% portrait box and bottom origin.
const middleImageY = (actor, pixel) => actor.y - 93 * actor.scale * (1 - pixel / 2304);

test('replaces the previous portrait in an occupied slot and restores its pose when it returns', () => {
  const catalog = createStageCatalog({ characters: [
    ['moeka', 'a'], ['mayuri', 'ac'], ['ruka', 'ac-2'],
  ].map(([id, variant]) => ({ id, variants: [{ id: variant, still: `${id}/${variant}/still.webp` }] })) });
  const options = floorOptions(catalog);
  const initial = compileFloorScript([
    '场景|秋叶原商场招牌主街-白天',
    '真由理|站位=24%|远近=中|我先过去。',
    '萌郁|服装=常服|姿势=A|站位=右|远近=近|喝点水。',
  ].join('\n'), options).graph['floor-2'];
  const { graph, warnings } = compileFloorScript([
    '琉华|服装=巫女服|姿势=AC|站位=62%|远近=中|我也来帮忙。',
    '冈部伦太郎|帮大忙了。',
    '旁白|大家来到阴凉处。',
    '选项|一起喝茶。',
  ].join('\n'), options, initial);
  assert.deepEqual(warnings, []);
  assert.deepEqual(initial.actors.map(actor => actor.id), ['mayuri', 'moeka']);
  for (const node of Object.values(graph)) {
    assert.deepEqual(node.actors.map(actor => actor.id), ['mayuri', 'ruka']);
  }
  assert.deepEqual(graph['floor-3'].replyOptions, ['一起喝茶。']);

  const continuation = compileFloorScript('萌郁|……\n场景|设备室\n旁白|回到室内。', options, graph['floor-3']).graph;
  assert.deepEqual(continuation['floor-1'].actors.map(actor => actor.id), ['mayuri', 'moeka']);
  const [, returned] = resolveStageFrame(continuation['floor-1'], catalog).actors;
  assert.deepEqual([returned.variant, returned.z], ['a', 20]);
  assert.deepEqual(continuation['floor-2'].actors, []);
});

test('hides an old close-up covering a newcomer and keeps clear slots in natural depth order', () => {
  const catalog = createStageCatalog({ characters: [
    ['suzuha', 'b'], ['moeka', 'a'], ['mayuri', 'ac'], ['kurisu', 'c'], ['ruka', 'ac-2'],
  ].map(([id, variant]) => ({ id, variants: [{ id: variant, still: `${id}/${variant}/still.webp` }] })) });
  const options = floorOptions(catalog);
  const street = '秋叶原商场招牌主街-白天';
  const prior = compileFloorScript(`场景|${street}\n旁白|分发传单。`, options).graph['floor-1'];
  const { graph, warnings } = compileFloorScript([
    '铃羽|服装=常服|姿势=B|站位=左|远近=中|开始吧。',
    '萌郁|服装=常服|姿势=A|站位=右|远近=近|喝点水。',
    '真由理|服装=常服|姿势=AC|站位=24%|远近=中|让你久等了。',
    '琉华|服装=巫女服|姿势=AC|站位=76%|远近=中|我也来帮忙。',
    '萌郁|站位=91%|远近=近|……',
    '红莉栖|服装=常服|姿势=C|站位=50%|远近=远|我带了冰块。',
  ].join('\n'), options, prior);
  assert.deepEqual(warnings, []);

  assert.deepEqual(graph['floor-4'].actors.map(actor => actor.id), ['suzuha', 'mayuri', 'ruka']);
  const last = resolveStageFrame(graph['floor-6'], catalog).actors;
  assert.deepEqual(last.map(actor => actor.id), ['suzuha', 'mayuri', 'ruka', 'moeka', 'kurisu']);
  const layers = Object.fromEntries(last.map(actor => [actor.id, actor.z]));
  assert.ok(layers.kurisu < layers.ruka && layers.ruka < layers.moeka);
});

test('places Ruka’s casual middle shot low enough to hide its cut-off calves', () => {
  const { graph, warnings } = compileFloorScript([
    '漆原琉华|服装=私服|姿势=AC|站位=中|远近=中|中景',
    '漆原琉华|远近=近|近景',
    '漆原琉华|远近=远|远景',
  ].join('\n'), floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  const [middle, near, far] = Object.values(graph).map(line => line.actors[0]);
  assert.equal(middle.variant, 'ac-3');
  assert.equal(middle.x, 50);
  assert.ok(middleImageY(middle, 48) >= 10, 'head needs room above it');
  assert.ok(middleImageY(middle, 1531) >= 104, 'painted calves must extend past the stage');
  assert.deepEqual([near.halfBody, near.y, near.scale, near.z], [true, undefined, 3.1, 20]);
  assert.deepEqual([far.highDetail, far.y, far.scale, far.z], [undefined, undefined, 1, -20]);
});

test('keeps the middle lab coat poses at a consistent height below taller co-stars', () => {
  const { graph, warnings } = compileFloorScript([
    '桥田至|站位=左|远近=中|左侧',
    '桐生萌郁|站位=右|远近=中|右侧',
    '牧濑红莉栖|服装=白大褂|姿势=AB|站位=中|远近=中|AB',
    '牧濑红莉栖|姿势=C|C',
  ].join('\n'), floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  const [daru, moeka, ab] = graph['floor-3'].actors;
  const c = graph['floor-4'].actors[2];
  assert.deepEqual([daru.x, moeka.x, ab.x, c.x], [38, 62, 50, 50]);
  assert.deepEqual([ab.variant, c.variant], ['ab-2', 'c-lab-coat']);
  const abTop = middleImageY(ab, 183);
  const cTop = middleImageY(c, 70);
  assert.ok(abTop > middleImageY(daru, 80) && abTop > middleImageY(moeka, 65));
  assert.ok(abTop < 12 && cTop < 12, 'retain suitable foreground size at this depth');
  assert.ok(Math.abs(abTop - cTop) < 2, 'the same character should not jump when changing pose');
});

test('raises Mayuri only in the far shot across outfit changes', () => {
  const catalog = createStageCatalog({ characters: [{
    id: 'mayuri', variants: ['b', 'ac-2'].map(id => ({ id, still: `mayuri/${id}/still.webp` })),
  }] });
  const { graph, warnings } = compileFloorScript([
    '椎名真由理|服装=常服|姿势=B|远近=远|常服远景',
    '椎名真由理|服装=女仆装|姿势=AC|女仆装远景',
    '椎名真由理|远近=中|中景',
    '椎名真由理|远近=近|近景',
  ].join('\n'), floorOptions(catalog));
  assert.deepEqual(warnings, []);

  const [casual, maid] = [graph['floor-1'], graph['floor-2']]
    .map(node => resolveStageFrame(node, catalog).actors[0]);
  assert.deepEqual([casual.variant, maid.variant], ['b', 'ac-2']);
  assert.deepEqual([casual.y, maid.y, casual.scale, maid.scale], [96, 96, .87, .87]);
  assert.equal(graph['floor-3'].actors[0].y, 146);
  assert.equal(graph['floor-4'].actors[0].y, undefined);
});

test('frames one close portrait tighter and keeps both faces clear in a paired close shot', () => {
  const catalog = createStageCatalog({
    characters: [...exampleCharacters,
      { id: 'kurisu', variants: [{ id: 'ab-2', still: 'kurisu/ab-2/still.webp' }] },
      { id: 'mayuri', variants: [{ id: 'b', still: 'mayuri/b/still.webp' }] },
    ],
  });
  const { graph } = compileFloorScript([
    '椎名真由理|站位=中|远近=近|单人近景',
    '场景|设备室',
    '阿万音铃羽|服装=常服|姿势=B|站位=中|远近=近|近景',
    '牧濑红莉栖|服装=白大褂|姿势=AB|站位=左|远近=近|双人近景',
    '牧濑红莉栖|站位=75%|按指定百分比站位',
  ].join('\n'), floorOptions(catalog));

  const [mayuri] = resolveStageFrame(graph['floor-1'], catalog).actors;
  const [suzuha, kurisu] = resolveStageFrame(graph['floor-3'], catalog).actors;
  const [, fixedKurisu] = resolveStageFrame(graph['floor-4'], catalog).actors;
  const eyeY = (actor, pixel) => actor.y + .93 * (
    actor.anchorOffset - actor.scale * 100 * (1 - pixel / 2304)
  );
  assert.ok(mayuri.scale > 5.5 && mayuri.scale < 6);
  assert.ok(eyeY(mayuri, 278) >= 30 && eyeY(mayuri, 278) <= 36);
  assert.ok(suzuha.x - kurisu.x > 30, 'both faces need their own space');
  assert.ok(Math.abs(eyeY(suzuha, 232) - eyeY(kurisu, 363)) < 3);
  assert.equal(fixedKurisu.x, 75);
});
