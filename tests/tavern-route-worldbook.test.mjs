import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRouteWorldbookSync,
  listActiveWorldbookNames,
  matchRouteEntryId,
  readFloorStatData,
  resolveRouteSelection,
  syncRouteEntries,
} from '../game/tavern-route-worldbook.mjs';

function makeRouteBook() {
  const mk = (uid, name, extra = {}) => ({
    uid,
    name,
    enabled: true,
    strategy: { type: 'selective', keys: [name], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' },
    position: { type: 'before_character_definition', role: 'system', depth: 4, order: 102 },
    content: name,
    ...extra,
  });
  return [
    mk(1, '共通剧情与开局时间', { strategy: { type: 'constant', keys: [] } }),
    mk(15, '牧濑红莉栖'),
    mk(25, '剧情线：牧濑红莉栖线'),
    mk(26, '剧情线：椎名真由理线'),
    mk(27, '剧情线：桐生萌郁线'),
    mk(28, '剧情线：漆原琉华线'),
    mk(29, '剧情线：菲莉丝·喵喵线'),
    mk(30, '剧情线：阿万音铃羽线'),
  ];
}

test('matches all six route entry titles and leaves character/setting entries untouched', () => {
  assert.equal(matchRouteEntryId('剧情线：牧濑红莉栖线'), 'kurisu');
  assert.equal(matchRouteEntryId('剧情线: 红莉栖线（哀哭悲叹的窘境）'), 'kurisu');
  assert.equal(matchRouteEntryId('剧情线：椎名真由理线'), 'mayuri');
  assert.equal(matchRouteEntryId('剧情线：桐生萌郁线'), 'moeka');
  assert.equal(matchRouteEntryId('剧情线：漆原琉华线'), 'ruka');
  assert.equal(matchRouteEntryId('剧情线：菲莉丝·喵喵线'), 'faris');
  assert.equal(matchRouteEntryId('剧情线：阿万音铃羽线'), 'suzuha');
  assert.equal(matchRouteEntryId('牧濑红莉栖'), null);
  assert.equal(matchRouteEntryId('比翼恋理新增未来道具与路线导引'), null);
});

test('resolves common and individual routes including full-name aliases', () => {
  assert.deepEqual(resolveRouteSelection({ 全局: { 路线: '共通' } }), {
    mode: 'common', routeId: null, routeName: '共通',
  });
  assert.deepEqual(resolveRouteSelection({ 全局: { 路线: '菲莉丝线' } }), {
    mode: 'selected', routeId: 'faris', routeName: '菲莉丝线',
  });
  assert.deepEqual(resolveRouteSelection({ 全局: { 路线: '漆原琉华线' } }), {
    mode: 'selected', routeId: 'ruka', routeName: '漆原琉华线',
  });
  assert.equal(resolveRouteSelection({ 全局: {} }), null);
  assert.equal(resolveRouteSelection({ 全局: { 路线: '未知路线' } }), null);
});

test('switches selected route entry to constant blue light at depth 4 and disables all other route entries', () => {
  const initial = makeRouteBook();
  const selection = resolveRouteSelection({ 全局: { 路线: '红莉栖线' } });
  const first = syncRouteEntries(initial, selection);

  assert.equal(first.matched, true);
  assert.equal(first.changed, true);

  // Non-route entries remain untouched
  assert.deepEqual(first.entries[0], initial[0]);
  assert.deepEqual(first.entries[1], initial[1]);

  // Selected Kurisu route is enabled, constant (blue light), at_depth with depth 4
  const kurisu = first.entries.find(e => e.uid === 25);
  assert.equal(kurisu.enabled, true);
  assert.equal(kurisu.strategy.type, 'constant');
  assert.equal(kurisu.position.type, 'at_depth');
  assert.equal(kurisu.position.role, 'system');
  assert.equal(kurisu.position.depth, 4);

  // Other 5 routes are disabled
  for (const uid of [26, 27, 28, 29, 30]) {
    assert.equal(first.entries.find(e => e.uid === uid).enabled, false);
  }

  // Subsequent check with identical target reports changed = false
  const second = syncRouteEntries(first.entries, selection);
  assert.equal(second.matched, true);
  assert.equal(second.changed, false);
});

test('handles save-loading across different routes and back to the common route', async () => {
  let stored = makeRouteBook();
  const writes = [];
  const states = new Map([
    [0, { 全局: { 路线: '共通' } }],
    [4, { 全局: { 路线: '菲莉丝线' } }],
    [8, { 全局: { 路线: '铃羽线' } }],
  ]);

  const controller = createRouteWorldbookSync({
    getCharWorldbookNames: () => ({ primary: '命运石之门同层', additional: [] }),
    getChatWorldbookName: () => null,
    getGlobalWorldbookNames: () => [],
    getWorldbook: async name => {
      assert.equal(name, '命运石之门同层');
      return structuredClone(stored);
    },
    replaceWorldbook: async (name, entries) => {
      writes.push([name, entries.filter(e => e.uid >= 25).map(e => [e.uid, e.enabled, e.strategy.type, e.position.type, e.position.depth])]);
      stored = structuredClone(entries);
    },
    getChatMessages: () => [],
    getMvuData: ({ type, message_id }) => type === 'message' && states.has(message_id)
      ? { stat_data: states.get(message_id) }
      : null,
  });

  // 1. Fresh start on Floor 0 (Common route): entries already selective & enabled -> no disk write needed
  await controller.sync({ messageId: 0, text: '旁白|开局', message: '<VNPlay>\n旁白|开局\n</VNPlay>' });
  assert.equal(writes.length, 0);

  // 2. AI reply on Floor 4 enters Faris route -> Faris (uid 29) becomes constant @ depth 4, others disabled
  await controller.sync({ messageId: 4, text: '旁白|女仆店', message: '<VNPlay>\n旁白|女仆店\n</VNPlay>' });
  assert.equal(writes.length, 1);
  assert.equal(stored.find(e => e.uid === 29).enabled, true);
  assert.equal(stored.find(e => e.uid === 29).strategy.type, 'constant');
  assert.equal(stored.find(e => e.uid === 29).position.type, 'at_depth');
  assert.equal(stored.find(e => e.uid === 29).position.depth, 4);
  assert.equal(stored.find(e => e.uid === 25).enabled, false);

  // 3. Player loads a save on Floor 8 (Suzuha route) -> Suzuha (uid 30) opens as blue light @ depth 4, Faris closes
  await controller.sync({ messageId: 8, text: '旁白|工房', message: '<VNPlay>\n旁白|工房\n</VNPlay>' });
  assert.equal(writes.length, 2);
  assert.equal(stored.find(e => e.uid === 30).enabled, true);
  assert.equal(stored.find(e => e.uid === 30).strategy.type, 'constant');
  assert.equal(stored.find(e => e.uid === 30).position.type, 'at_depth');
  assert.equal(stored.find(e => e.uid === 30).position.depth, 4);
  assert.equal(stored.find(e => e.uid === 29).enabled, false);

  // 4. Player loads an early save back to Floor 0 (Common route) -> all 6 routes unlock back to selective
  await controller.sync({ messageId: 0, text: '旁白|开局', message: '<VNPlay>\n旁白|开局\n</VNPlay>' });
  assert.equal(writes.length, 3);
  for (const uid of [25, 26, 27, 28, 29, 30]) {
    const entry = stored.find(e => e.uid === uid);
    assert.equal(entry.enabled, true);
    assert.equal(entry.strategy.type, 'selective');
  }
});

test('waits for MVU commit when reply contains UpdateVariable before applying route, with safe fallback', async () => {
  let stored = makeRouteBook();
  stored = syncRouteEntries(stored, resolveRouteSelection({ 全局: { 路线: '红莉栖线' } })).entries;
  let floor2Committed = null;
  let fallbackFn = null;
  const writes = [];

  const controller = createRouteWorldbookSync({
    getCharWorldbookNames: () => ({ primary: '命运石之门同层', additional: [] }),
    getWorldbook: async () => structuredClone(stored),
    replaceWorldbook: async (_name, entries) => {
      writes.push(entries);
      stored = structuredClone(entries);
    },
    getChatMessages: range => range === '0-2' || range === 0
      ? [{ message_id: 0, role: 'assistant', is_hidden: false, data: { stat_data: { 全局: { 路线: '共通' } } } }]
      : [],
    getMvuData: ({ type, message_id }) => type === 'message' && message_id === 2 && floor2Committed
      ? { stat_data: floor2Committed }
      : null,
    scheduleFallback: fn => { fallbackFn = fn; return 99; },
    cancelFallback: () => { fallbackFn = null; },
  });

  const replyWithUpdate = '<VNPlay>\n旁白|新楼层\n</VNPlay>\n<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable>';

  // Before MVU finishes committing Floor 2, do NOT prematurely revert Kurisu route to Floor 0's Common route!
  await controller.sync({ messageId: 2, text: '旁白|新楼层', message: replyWithUpdate });
  assert.equal(writes.length, 0);
  assert.equal(typeof fallbackFn, 'function');

  // Now MVU commits Floor 2 switching to Luka route -> sync applies Luka route immediately and cancels timer
  floor2Committed = { 全局: { 路线: '琉华线' } };
  await controller.sync({ messageId: 2, text: '旁白|新楼层', message: replyWithUpdate });
  assert.equal(fallbackFn, null);
  assert.equal(writes.length, 1);
  assert.equal(stored.find(e => e.uid === 28).enabled, true);
  assert.equal(stored.find(e => e.uid === 28).strategy.type, 'constant');
  assert.equal(stored.find(e => e.uid === 25).enabled, false);
});

test('deduplicates active worldbook names and reads fallback floor stat_data up to target floor only', () => {
  const names = listActiveWorldbookNames({
    getCharWorldbookNames: () => ({ primary: '命运石之门同层', additional: ['全局设定', '命运石之门同层'] }),
    getChatWorldbookName: () => '聊天专属书',
    getGlobalWorldbookNames: () => ['全局设定', '附加书'],
  });
  assert.deepEqual(names, ['命运石之门同层', '全局设定', '聊天专属书', '附加书']);

  const state = readFloorStatData(
    { messageId: 3, message: '<VNPlay>\n旁白|读档楼层\n</VNPlay>' },
    {
      getChatMessages: range => range === '0-3' ? [
        { message_id: 1, role: 'assistant', is_hidden: false, data: { stat_data: { 全局: { 路线: '真由理线' } } } },
        { message_id: 5, role: 'assistant', is_hidden: false, data: { stat_data: { 全局: { 路线: '萌郁线' } } } },
      ] : [],
      getMvuData: () => null,
    },
  );
  assert.deepEqual(state, { 全局: { 路线: '真由理线' } });
});

test('discards a pending route retry when the player switches chats', async () => {
  let chatId = 'old-chat';
  let retry;
  let writes = 0;
  const controller = createRouteWorldbookSync({
    getChatId: () => chatId,
    getCharWorldbookNames: () => ({ primary: '命运石之门同层' }),
    getWorldbook: async () => makeRouteBook(),
    replaceWorldbook: async () => { writes++; },
    getMvuData: ({ type }) => type === 'chat' ? { stat_data: { 全局: { 路线: '红莉栖线' } } } : null,
    scheduleFallback: fn => { retry = fn; return 1; },
    cancelFallback: () => {},
  });
  await controller.sync({ messageId: 2, message: '<UpdateVariable></UpdateVariable>' });
  assert.equal(typeof retry, 'function');
  chatId = 'new-chat';
  retry();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes, 0);
});

test('applies the route to fresh worldbook entries and preserves a concurrent non-route edit', async () => {
  const snapshot = makeRouteBook();
  const latest = structuredClone(snapshot);
  latest[0].content = 'edited while reading';
  let saved;
  const controller = createRouteWorldbookSync({
    getCharWorldbookNames: () => ({ primary: '命运石之门同层' }),
    getWorldbook: async () => snapshot,
    replaceWorldbook: async (_name, entries) => { saved = entries; },
    updateWorldbookWith: async (_name, update) => { saved = update(latest); },
    getMvuData: () => ({ stat_data: { 全局: { 路线: '红莉栖线' } } }),
  });
  await controller.sync({ messageId: 2 });
  assert.equal(saved?.[0].content, 'edited while reading');
  assert.equal(saved.find(entry => entry.uid === 25).strategy.type, 'constant');
});
