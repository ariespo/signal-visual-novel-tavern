import assert from 'node:assert/strict';
import test from 'node:test';
import { createHostArchive } from '../tavern/host-archive.mjs';

const reply = (messageId, message, extra) => ({ message_id: messageId, role: 'assistant', message, ...extra });
const vnplay = text => `<VNPlay>\n${text}\n</VNPlay>`;
const opening = vnplay('旁白|开场。');
const scene = '<think>隐藏草稿</think>\n' + vnplay('旁白|她推开门。');

function fixture(overrides = {}) {
  const state = { chatId: 'Main', latest: 5, busy: false, messages: [
    reply(3, scene),
    reply(2, vnplay('旁白|已经隐藏。'), { is_hidden: true }),
    reply(0, opening, { is_hidden: false }),
    reply(4, vnplay('旁白|玩家输入。'), { role: 'user' }),
    reply(1, vnplay('旁白|系统说明。'), { role: 'system' }),
    reply(5, vnplay('场景|设备室')),
  ] };
  const calls = [];
  const controller = createHostArchive({
    getChatId: () => state.chatId,
    getLastMessageId: () => state.latest,
    getChatMessages: (request, filter) => {
      calls.push(['read', request, filter]);
      const { role = 'all', hide_state = 'all' } = filter ?? {};
      // TavernHelper compares the visibility filter strictly against the native flag.
      return state.messages.filter(record =>
        (typeof request !== 'number' || record.message_id === request) &&
        (role === 'all' || record.role === role) &&
        (hide_state === 'all' || (hide_state === 'hidden') === record.is_hidden),
      );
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

test('lists playable assistant floors in ID order even when a generated reply has no visibility flag', () => {
  const { getArchive, getLatestMessageId, calls } = fixture();
  assert.equal(getLatestMessageId(), 5);
  assert.deepEqual(calls, []);
  assert.deepEqual(getArchive(), {
    chatId: 'Main', latestMessageId: 5, entries: [
      { messageId: 0, text: opening },
      { messageId: 3, text: scene },
    ],
  });
});

test('rejects stale, hidden, player, malformed and unplayable floors before branching', async () => {
  const { branch, calls } = fixture();
  for (const selection of [
    ['Other chat', 0], ['Main', '0 | /other'], ['Main', 10], ['Main', 2], ['Main', 4], ['Main', 5], ['Main', 3, '已被编辑的旧文本'],
  ]) await assert.rejects(branch(...selection));
  assert.equal(calls.some(([name]) => name === 'slash'), false);
});

test('allows selecting floor zero when it is the only floor', async () => {
  const { getArchive, branch, state, calls } = fixture();
  state.latest = 0;
  state.messages = [reply(0, opening, { is_hidden: false })];
  assert.deepEqual(getArchive().entries, [{ messageId: 0, text: opening }]);
  assert.deepEqual(await branch('Main', 0, opening), { newChatId: 'Main - Branch #1' });
  assert.deepEqual(calls.filter(([name]) => name === 'slash'), [['slash', '/branch-create 0']]);
});

test('branches from a generated reply without a visibility flag and verifies the exact destination', async () => {
  const { branch, calls } = fixture();
  assert.deepEqual(await branch('Main', 3, scene), { newChatId: 'Main - Branch #1' });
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
