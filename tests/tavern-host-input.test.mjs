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
  const state = { id: 'chat-A', textarea: new Draft(), busy: false,
    rows: [{ message_id: 0, role: 'assistant', message: '<VNPlay>已有剧情</VNPlay>' }] };
  const calls = [];
  const addRow = (role, message, extra) => {
    state.rows.push({ message_id: state.rows.length, role, message, extra });
  };
  const addUser = (message, submissionId) => addRow('user', message, { signal_vn_submission: submissionId });
  const deleteRows = ids => {
    state.rows = state.rows.filter(row => !ids.includes(row.message_id))
      .map((row, message_id) => ({ ...row, message_id }));
  };
  const controller = createHostInput({
    getChatId: () => state.id,
    getTextarea: () => state.textarea,
    isHostBusy: () => state.busy,
    onBusy: busy => calls.push(['busy', busy]),
    append: async (message, submissionId) => {
      calls.push(['append', message]);
      addUser(message, submissionId);
    },
    getLastMessageId: () => state.rows.length - 1,
    getChatMessages: range => {
      if (typeof range === 'number') return state.rows.slice(range, range + 1);
      const [start, end] = range.split('-').map(Number);
      return state.rows.slice(start, end + 1);
    },
    remove: async ids => {
      calls.push(['remove', ids]);
      deleteRows(ids);
    },
    getGenerate: () => async () => calls.push(['generate', state.textarea.value]),
    ...overrides,
  });
  return { ...controller, state, calls, addRow, addUser, deleteRows };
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
  const failed = await missing.send('发言');
  assert.equal(failed.failed, true);
  assert.equal(failed.accepted, false);
  assert.ok(missing.calls.every(([call]) => call === 'busy'));
  const host = fixture();
  host.state.busy = true;
  host.refreshBusy();
  await assert.rejects(host.send('发言'), /正在等待/);
  host.state.busy = false;
  host.refreshBusy();
  assert.deepEqual(host.calls, [['busy', true], ['busy', false]]);
});

test('reports both append failure and generation failure for recovery', async () => {
  const missing = fixture({ append: async () => { throw new Error('write failed'); } });
  const missed = await missing.send('发言');
  assert.equal(missed.failed, true);
  assert.equal(missed.accepted, false);
  const accepted = fixture({ getGenerate: () => async () => { throw new Error('generation failed'); } });
  const result = await accepted.send('发言');
  assert.equal(result.accepted, true);
  assert.equal(result.failed, true);
  assert.equal(accepted.state.textarea.value, '原生草稿');
  assert.equal(accepted.isBusy(), false);
});

test('does not trigger generation after a chat change or disposal during append', async () => {
  for (const dispose of [false, true]) {
    const { promise, resolve } = Promise.withResolvers();
    const bridge = fixture({ append: (text, id) => { bridge.addUser(text, id); return promise; } });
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
  const bridge = fixture({
    append: async (text, id) => { bridge.addUser(text, id); },
    waitForReply: ({ afterMessageId, readReplies }) => {
      assert.equal(afterMessageId, 1);
      assert.deepEqual(readReplies(), []);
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
  assert.equal(response.failed, true);
  assert.equal(bridge.isBusy(), false);
});

test('waits for an external generation started during append without touching its composer', async () => {
  let draftDuringReply;
  const bridge = fixture({
    append: async (text, id) => {
      bridge.addUser(text, id);
      bridge.state.busy = true;
    },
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

test('retries an unreadable reply by deleting only the failed assistant tail', async () => {
  let tries = 0;
  const bridge = fixture({
    getGenerate: () => async () => bridge.addRow('assistant', ++tries === 1 ? '不是剧情' : '<VNPlay>新剧情</VNPlay>'),
    waitForReply: async ({ readReplies }) => readReplies().some(row => row.message.startsWith('<VNPlay>')),
  });
  const failed = await bridge.send('行动');
  assert.equal(failed.failed, true);
  assert.deepEqual(bridge.calls.filter(([call]) => call === 'remove'), []);
  assert.deepEqual(await bridge.recover(failed.failureId, 'retry'), { accepted: true });
  assert.deepEqual(bridge.calls.filter(([call]) => call === 'remove'), [['remove', [2]]]);
  assert.deepEqual(bridge.state.rows.map(row => row.message), ['<VNPlay>已有剧情</VNPlay>', '行动', '<VNPlay>新剧情</VNPlay>']);
});

test('rolls back only this submission and its failed reply and returns exact original text', async () => {
  const bridge = fixture({
    getGenerate: () => async () => bridge.addRow('assistant', '坏回复'),
    waitForReply: async () => false,
  });
  const text = '  行动\n继续  ';
  const failed = await bridge.send(text);
  assert.deepEqual(await bridge.recover(failed.failureId, 'rollback'), { restored: true, text });
  assert.deepEqual(bridge.calls.filter(([call]) => call === 'remove'), [['remove', [2, 1]]]);
  assert.equal(bridge.state.rows.length, 1);
});

test('recovers differently when append throws before and after the user floor was created', async () => {
  for (const partiallyAppended of [true, false]) {
    let attempts = 0;
    const bridge = fixture({
      append: async (text, id) => {
        attempts++;
        if (partiallyAppended || attempts > 1) bridge.addUser(text, id);
        if (attempts === 1) throw new Error('append failed');
      },
    });
    const failed = await bridge.send('行动');
    assert.equal(failed.accepted, partiallyAppended);
    assert.deepEqual(await bridge.recover(failed.failureId, 'retry'), { accepted: true });
    assert.equal(attempts, partiallyAppended ? 1 : 2);
    assert.deepEqual(bridge.state.rows.filter(row => row.role === 'user').map(row => row.message), ['行动']);
  }
});

test('refuses to delete if either failed message or the active chat has changed', async () => {
  for (const change of ['replacement assistant', 'new user', 'different chat', 'different player floor with same text']) {
    const bridge = fixture({
      getGenerate: () => async () => bridge.addRow('assistant', '坏回复'),
      waitForReply: async () => false,
    });
    const failed = await bridge.send('行动');
    if (change === 'replacement assistant') bridge.state.rows[2].message = '<VNPlay>后来修好的回复</VNPlay>';
    if (change === 'new user') bridge.addRow('user', '另一条输入');
    if (change === 'different chat') bridge.state.id = 'chat-B';
    if (change === 'different player floor with same text') bridge.state.rows[1].extra = {};
    await assert.rejects(bridge.recover(failed.failureId, 'rollback'), /聊天|楼层/);
    assert.deepEqual(bridge.calls.filter(([call]) => call === 'remove'), []);
  }
});

test('allows recovery again after an unsuccessful delete without creating a second player floor', async () => {
  let removals = 0;
  const bridge = fixture({
    getGenerate: () => async () => bridge.addRow('assistant', '坏回复'),
    waitForReply: async () => false,
    remove: async ids => {
      if (++removals === 1) throw new Error('delete failed');
      bridge.deleteRows(ids);
    },
  });
  const failed = await bridge.send('行动');
  await assert.rejects(bridge.recover(failed.failureId, 'retry'), /delete failed/);
  assert.equal(bridge.isBusy(), false);
  const retried = await bridge.recover(failed.failureId, 'retry');
  assert.equal(retried.failed, true);
  assert.equal(bridge.state.rows.filter(row => row.role === 'user').length, 1);
});

test('keeps recovery usable when delete removed the requested tail before it rejected', async () => {
  for (const action of ['retry', 'rollback']) {
    let removals = 0;
    let attempts = 0;
    const bridge = fixture({
      getGenerate: () => async () => bridge.addRow('assistant', ++attempts === 1 ? '坏回复' : '<VNPlay>新剧情</VNPlay>'),
      waitForReply: async ({ readReplies }) => readReplies().some(row => row.message.startsWith('<VNPlay>')),
      remove: async ids => {
        removals++;
        bridge.deleteRows(ids);
        throw new Error('save after delete failed');
      },
    });
    const failed = await bridge.send('  行动  ');
    await assert.rejects(bridge.recover(failed.failureId, action), /save after delete failed/);
    const result = await bridge.recover(failed.failureId, action);
    assert.deepEqual(result, action === 'retry' ? { accepted: true } : { restored: true, text: '  行动  ' });
    assert.equal(removals, 1);
    assert.equal(attempts, action === 'retry' ? 2 : 1);
  }
});

test('does not delete or append when undoing a preflight failure', async () => {
  const bridge = fixture({ getGenerate: () => { throw new Error('offline'); } });
  const failed = await bridge.send('  行动  ');
  assert.equal(failed.failed, true);
  assert.deepEqual(await bridge.recover(failed.failureId, 'rollback'), { restored: true, text: '  行动  ' });
  assert.equal(bridge.state.rows.length, 1);
  assert.ok(bridge.calls.every(([call]) => call === 'busy'));
});
