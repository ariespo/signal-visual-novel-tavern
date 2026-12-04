import assert from 'node:assert/strict';
import test from 'node:test';
import { updateOpeningPlayerName } from '../tavern/host-opening.mjs';

const old = '<VNPlay>\n铃羽|……嗯？哟，雄太！\n旁白|雄太哥哥。\n</VNPlay>';
const updated = '<VNPlay>\n铃羽|……嗯？哟，{{user}}！\n旁白|{{user}}哥哥。\n</VNPlay>';
const withGreeting = (message, name) => message.replace('</VNPlay>', `天王寺绹|呀……！${name}哥哥下午好……\n</VNPlay>`);

function bridge(swipes, swipeId = 0, last = 0) {
  const calls = [];
  return {
    calls,
    getLastMessageId: () => last,
    getChatMessages: (id, options) => {
      assert.equal(id, 0);
      assert.deepEqual(options, { role: 'assistant', include_swipes: true });
      return [{ message_id: 0, role: 'assistant', is_hidden: false, swipe_id: swipeId, swipes }];
    },
    setChatMessages: async (...args) => { calls.push(args); },
    isCurrent: () => true,
  };
}

test('replaces every authored player name in the first greeting without writing swipe metadata', async () => {
  const host = bridge([old, '备选开场白里的雄太']);
  assert.equal(await updateOpeningPlayerName(host), true);
  assert.deepEqual(host.calls, [[[{ message_id: 0, message: updated }], { refresh: 'none' }]]);
});

test('updates the first greeting even when another one is selected, preserving that selection', async () => {
  const swipes = [old, '备选开场白里的雄太'];
  const host = bridge(swipes, 1);
  assert.equal(await updateOpeningPlayerName(host), true);
  assert.deepEqual(host.calls, [[[{ message_id: 0, swipes: [updated, swipes[1]] }], { refresh: 'none' }]]);
  assert.equal(swipes[0], old);
});

test('removes the stutter before the old name when updating the first greeting', async () => {
  const host = bridge([withGreeting(old, '雄、雄太')]);
  assert.equal(await updateOpeningPlayerName(host), true);
  assert.deepEqual(host.calls, [[[{ message_id: 0, message: withGreeting(updated, '{{user}}') }], { refresh: 'none' }]]);
});

test('repairs the stutter in an already migrated greeting without touching the selected alternate', async () => {
  const alternate = withGreeting(updated, '雄、{{user}}');
  const host = bridge([alternate, alternate], 1);
  assert.equal(await updateOpeningPlayerName(host), true);
  assert.deepEqual(host.calls, [[[{ message_id: 0, swipes: [withGreeting(updated, '{{user}}'), alternate] }], { refresh: 'none' }]]);
});

test('ignores an existing story, a personalized or patched greeting, and a marker only in an alternate greeting', async () => {
  for (const host of [bridge([old], 0, 2), bridge([withGreeting(updated, '雄、{{user}}')], 0, 2),
    bridge([withGreeting(updated, '{{user}}')]), bridge([withGreeting('嗯？哟，博士！雄太。\n</VNPlay>', '雄、雄太')]),
    bridge(['其他开局', old], 1)]) {
    assert.equal(await updateOpeningPlayerName(host), false);
    assert.deepEqual(host.calls, []);
  }
});

test('does not write if the chat changes or advances while the opening is being read', async () => {
  for (const changesChat of [true, false]) {
    const host = bridge([old]);
    let reads = 0;
    host[changesChat ? 'isCurrent' : 'getLastMessageId'] = () => changesChat ? ++reads === 1 : reads++;
    assert.equal(await updateOpeningPlayerName(host), false);
    assert.deepEqual(host.calls, []);
  }
});
