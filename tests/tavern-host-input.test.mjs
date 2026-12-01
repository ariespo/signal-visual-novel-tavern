import assert from 'node:assert/strict';
import test from 'node:test';
import { createHostInput } from '../tavern/host-input.mjs';

class Draft extends EventTarget {
  ownerDocument = { defaultView: { Event } };
  value = '原生草稿';
  readOnly = false;
  selectionStart = 1;
  selectionEnd = 3;
  selectionDirection = 'forward';
  setSelectionRange(start, end, direction) {
    this.selectionStart = start;
    this.selectionEnd = end;
    this.selectionDirection = direction;
  }
}

function fixture(overrides = {}) {
  const state = { id: 'chat-A', textarea: new Draft(), busy: false };
  const calls = [];
  const controller = createHostInput({
    getChatId: () => state.id,
    getTextarea: () => state.textarea,
    isHostBusy: () => state.busy,
    onBusy: busy => calls.push(['busy', busy]),
    append: async message => calls.push(['append', message]),
    getGenerate: () => async () => calls.push(['generate', state.textarea.value]),
    ...overrides,
  });
  return { ...controller, state, calls };
}

test('sends literal text and preserves the hidden native draft and caret', async () => {
  const { send, state, calls, isBusy } = fixture();
  assert.equal(isBusy(), false);
  const sent = send('  /trigger | 原样文本\n第二行  ');
  assert.equal(isBusy(), true);
  await assert.rejects(send('重复提交'), /正在等待/);
  assert.deepEqual(await sent, { accepted: true });
  assert.deepEqual(calls, [
    ['busy', true], ['append', '/trigger | 原样文本\n第二行'], ['generate', ''], ['busy', false],
  ]);
  assert.equal(state.textarea.value, '原生草稿');
  assert.deepEqual([state.textarea.selectionStart, state.textarea.selectionEnd, state.textarea.selectionDirection], [1, 3, 'forward']);
});

test('checks generation availability before appending and handles host busy state', async () => {
  const missing = fixture({ getGenerate: () => undefined });
  await assert.rejects(missing.send('发言'), /未开启/);
  assert.deepEqual(missing.calls, []);
  const host = fixture();
  host.state.busy = true;
  host.refreshBusy();
  await assert.rejects(host.send('发言'), /正在等待/);
  host.state.busy = false;
  host.refreshBusy();
  assert.deepEqual(host.calls, [['busy', true], ['busy', false]]);
});

test('rejects an append failure and reports generation failure after acceptance', async () => {
  const missing = fixture({ append: async () => { throw new Error('write failed'); } });
  await assert.rejects(missing.send('发言'), /write failed/);
  const accepted = fixture({ getGenerate: () => async () => { throw new Error('generation failed'); } });
  const result = await accepted.send('发言');
  assert.equal(result.accepted, true);
  assert.match(result.warning, /已写入/);
  assert.equal(accepted.state.textarea.value, '原生草稿');
  assert.equal(accepted.isBusy(), false);
});

test('does not trigger generation after a chat change or disposal during append', async () => {
  for (const dispose of [false, true]) {
    const { promise, resolve } = Promise.withResolvers();
    const bridge = fixture({ append: () => promise });
    const sent = bridge.send('发言');
    if (dispose) bridge.dispose();
    else {
      bridge.state.id = 'chat-B';
      bridge.chatChanged();
    }
    resolve();
    const result = await sent;
    assert.equal(result.accepted, true);
    assert.match(result.warning, /已写入/);
    assert.ok(bridge.calls.every(([call]) => call !== 'generate'));
  }
});

test('does not overwrite a later native draft or restore it in a different chat', async () => {
  for (const changeChat of [false, true]) {
    const { promise, resolve } = Promise.withResolvers();
    const bridge = fixture({ getGenerate: () => () => promise });
    const sent = bridge.send('发言');
    await Promise.resolve();
    assert.equal(bridge.state.textarea.value, '');
    if (changeChat) {
      bridge.state.id = 'chat-B';
      bridge.chatChanged();
    } else bridge.state.textarea.value = '后来输入的原生草稿';
    resolve();
    await sent;
    assert.equal(bridge.state.textarea.value, changeChat ? '' : '后来输入的原生草稿');
  }
});

test('locks the native editor during game generation even if its draft is empty', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const bridge = fixture({ getGenerate: () => () => promise });
  bridge.state.textarea.value = '';

  const sent = bridge.send('发言');
  await Promise.resolve();
  assert.equal(bridge.state.textarea.readOnly, true);
  resolve();
  await sent;
  assert.equal(bridge.state.textarea.readOnly, false);
});

test('holds busy until a reply newer than the submission baseline is handed off', async () => {
  const { promise, resolve } = Promise.withResolvers();
  let latest = 2;
  const bridge = fixture({
    getLastMessageId: () => latest,
    append: async () => { latest = 3; },
    waitForReply: ({ afterMessageId }) => {
      assert.equal(afterMessageId, 2);
      bridge.calls.push(['await-floor']);
      return promise;
    },
  });
  const sent = bridge.send('发言');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(bridge.isBusy(), true);
  assert.deepEqual(bridge.calls, [['busy', true], ['generate', ''], ['await-floor']]);
  resolve(true);
  assert.deepEqual(await sent, { accepted: true });
  assert.deepEqual(bridge.calls.at(-1), ['busy', false]);
});

test('unlocks after an accepted message when the host leaves no playable reply', async () => {
  const bridge = fixture({ waitForReply: async () => false });
  const response = await bridge.send('发言');
  assert.equal(response.accepted, true);
  assert.match(response.warning, /可播放/);
  assert.equal(bridge.isBusy(), false);
});

test('waits for an external generation started during append without touching its composer', async () => {
  let draftDuringReply;
  const bridge = fixture({
    append: async () => { bridge.state.busy = true; },
    waitForReply: async () => {
      draftDuringReply = [bridge.state.textarea.value, bridge.state.textarea.readOnly];
      bridge.state.busy = false;
      return true;
    },
  });
  assert.deepEqual(await bridge.send('发言'), { accepted: true });
  assert.deepEqual(draftDuringReply, ['原生草稿', false]);
  assert.deepEqual(bridge.calls, [['busy', true], ['busy', false]]);
});
