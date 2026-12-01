import assert from 'node:assert/strict';
import test from 'node:test';
import { createHostArchive } from '../tavern/host-archive.mjs';

const reply = (messageId, message, extra) => ({ message_id: messageId, role: 'assistant', message, ...extra });

function fixture(overrides = {}) {
  const state = { chatId: 'Main', latest: 5, busy: false, messages: [
    reply(3, '旁白|她推开门。'),
    reply(2, '已经隐藏', { is_hidden: true }),
    reply(0, '旁白|开场。'),
    reply(4, '玩家的选择', { role: 'user' }),
    reply(1, '系统说明', { role: 'system' }),
    reply(5, '最后一层', { role: 'user' }),
  ] };
  const calls = [];
  const controller = createHostArchive({
    getChatId: () => state.chatId,
    getLastMessageId: () => state.latest,
    getChatMessages: (request, filter) => {
      calls.push(['read', request, filter]);
      return typeof request === 'number' ? state.messages.filter(record => record.message_id === request) : state.messages;
    },
    isBusy: () => state.busy,
    runSlash: async command => {
      calls.push(['slash', command]);
      const messageId = Number(command.split(' ')[1]);
      state.latest = messageId;
      state.chatId = 'Main - Branch #1';
      return state.chatId;
    },
    ...overrides,
  });
  return { state, calls, ...controller };
}

test('uses actual assistant message IDs and the latest host floor as the archive gate', () => {
  const { getArchive, getLatestMessageId, calls } = fixture();
  assert.equal(getLatestMessageId(), 5);
  assert.deepEqual(calls, []);
  assert.deepEqual(getArchive(), {
    chatId: 'Main', latestMessageId: 5, entries: [
      { messageId: 0, text: '旁白|开场。' },
      { messageId: 3, text: '旁白|她推开门。' },
    ],
  });
});

test('rejects stale, hidden, player and malformed IDs without issuing a slash command', async () => {
  const { branch, state, calls } = fixture();
  for (const selection of [
    ['Other chat', 0], ['Main', '0 | /other'], ['Main', 10], ['Main', 2], ['Main', 4], ['Main', 3, '已被编辑的旧文本'],
  ]) await assert.rejects(branch(...selection));
  state.latest = 1;
  await assert.rejects(branch('Main', 0), /读取/);
  assert.equal(calls.some(([name]) => name === 'slash'), false);
});

test('awaits native branch opening and confirms the destination is the exact selected floor', async () => {
  const { branch, calls } = fixture();
  assert.deepEqual(await branch('Main', 3, '旁白|她推开门。'), { newChatId: 'Main - Branch #1' });
  assert.deepEqual(calls.filter(([name]) => name === 'slash'), [['slash', '/branch-create 3']]);
});

test('rejects a native branch that opened at a different floor', async () => {
  const { branch, state } = fixture({ runSlash: async () => {
    state.chatId = 'Main - Branch #1';
    state.latest = 2;
    return state.chatId;
  } });
  await assert.rejects(branch('Main', 3), /分支/);
});

test('blocks concurrent branch requests and checks that native command selected the expected chat', async () => {
  let finish;
  let count = 0;
  const { branch, isBranching } = fixture({ runSlash: () => {
    count++;
    return new Promise(resolve => { finish = () => resolve('Another chat'); });
  } });
  const first = branch('Main', 0);
  assert.equal(isBranching(), true);
  await assert.rejects(branch('Main', 3), /正在/);
  finish();
  await assert.rejects(first, /分支/);
  assert.equal(isBranching(), false);
  assert.equal(count, 1);
});

test('defers branching while the host is generating', async () => {
  const { branch, state, calls } = fixture();
  state.busy = true;
  await assert.rejects(branch('Main', 0), /回复/);
  assert.equal(calls.length, 0);
});
