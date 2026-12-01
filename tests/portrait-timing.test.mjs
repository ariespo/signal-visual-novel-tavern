import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlinkClock } from '../game/portrait-performance.mjs';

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
