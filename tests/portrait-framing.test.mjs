import assert from 'node:assert/strict';
import test from 'node:test';
import { compileFloorScript } from '../game/floor-script.mjs';
import { floorOptions } from '../game/floor-resources.mjs';
import { validatePortraitFraming } from '../game/portrait-framing.mjs';
import { createStageCatalog, resolveStageFrame } from '../game/stage-model.mjs';

const catalog = createStageCatalog({ characters: [{
  id: 'suzuha', variants: [{ id: 'a', still: 'suzuha/a/still.webp' }],
}] });

function stageAt(distance, framing) {
  const { graph } = compileFloorScript(`铃羽|站位=中|远近=${distance}|测试`, floorOptions(catalog, framing));
  return resolveStageFrame(graph['floor-1'], catalog).actors[0];
}

test('validates stored framing and omits neutral adjustments', () => {
  assert.deepEqual(validatePortraitFraming({ version: 1, roles: { suzuha: { 远: {}, 中: { scale: .95, y: -3 } } } }), {
    version: 1, roles: { suzuha: { 中: { scale: .95, y: -3 } } },
  });
  for (const adjustment of [{ y: '4' }, { scale: 3 }, { y: Number.NaN }, { extra: 1 }]) {
    assert.throws(() => validatePortraitFraming({ version: 1, roles: { suzuha: { 远: adjustment } } }));
  }
});

test('applies saved edits on top of existing framing only at the selected distance', () => {
  const framing = { version: 1, roles: { suzuha: { 中: { scale: 1.1, y: -5 } } } };
  const middle = stageAt('中', framing);
  assert.equal(middle.scale, 1.4375 * 1.1);
  assert.equal(middle.y, 141);
  assert.deepEqual(stageAt('远', framing), stageAt('远'));
  assert.deepEqual(stageAt('近', framing), stageAt('近'));
});

test('allows a close-up to grow beyond the legacy auto-framing cap by a manual edit', () => {
  const before = stageAt('近');
  const after = stageAt('近', { version: 1, roles: { suzuha: { 近: { scale: 1.1, y: -2 } } } });
  assert.equal(before.scale, 6.4);
  assert.equal(after.scale, before.scale * 1.1);
  assert.equal(after.y, before.y - 2);
  assert.ok(after.anchorOffset > before.anchorOffset);
});

test('honors a manual offset beyond the default stage anchor range', () => {
  const framing = { version: 1, roles: { suzuha: { 中: { y: 30 } } } };
  assert.equal(stageAt('中', framing).y, 176);
});
