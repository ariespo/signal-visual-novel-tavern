import assert from 'node:assert/strict';
import test from 'node:test';
import { createStageStartup } from '../tavern/stage-startup.mjs';

function fixture(overrides = {}) {
  const pending = new Set();
  const calls = [];
  let available = false;
  const stage = createStageStartup({
    available: () => available,
    mount: () => {
      calls.push('mount');
      return {
        pause: () => calls.push('pause'),
        resume: () => calls.push('resume'),
        dispose: () => calls.push('dispose'),
      };
    },
    report: () => calls.push('report'),
    clearReport: () => {},
    schedule: step => (pending.add(step), step),
    cancel: step => pending.delete(step),
    retries: 2,
    ...overrides,
  });
  const tick = () => {
    for (const step of [...pending]) {
      pending.delete(step);
      step();
    }
  };
  return { stage, pending, calls, tick, ready: () => { available = true; } };
}

test('waits for TavernHelper and mounts once when the host becomes available', () => {
  const { stage, pending, calls, tick, ready } = fixture();
  stage.retry();
  tick();
  ready();
  tick();
  stage.retry();
  assert.deepEqual(calls, ['mount']);
  assert.equal(pending.size, 0);
});

test('offers a manual retry after host readiness times out', () => {
  const { stage, calls, tick, ready } = fixture();
  stage.retry();
  tick();
  tick();
  assert.deepEqual(calls, ['report']);
  ready();
  stage.retry();
  assert.deepEqual(calls, ['report', 'mount']);
});

test('resumes the same stage after cached navigation and disposes it on real unload', () => {
  const { stage, calls, ready } = fixture();
  ready();
  stage.retry();
  stage.pageHide(true);
  stage.pageShow();
  stage.pageHide(false);
  stage.pageShow();
  assert.deepEqual(calls, ['mount', 'pause', 'resume', 'dispose']);
});

test('a detached script owner cannot mount through its pending retry', () => {
  const { stage, pending, calls, tick, ready } = fixture();
  stage.retry();
  stage.stop();
  ready();
  tick();
  stage.retry();
  assert.deepEqual(calls, []);
  assert.equal(pending.size, 0);
});

test('can unmount while a live script owner is on another card and mount again on return', () => {
  const { stage, calls, ready } = fixture();
  ready();
  stage.retry();
  stage.unmount();
  stage.retry();
  assert.deepEqual(calls, ['mount', 'dispose', 'mount']);
});
