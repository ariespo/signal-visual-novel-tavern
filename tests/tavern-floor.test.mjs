import assert from 'node:assert/strict';
import test from 'node:test';
import { floorOptions } from '../game/floor-resources.mjs';
import { compileFloorScript } from '../game/floor-script.mjs';
import { compileTavernFloor, findPlayableTavernFloor, isTavernFloor, readLatestTavernStatData, readTavernFloor, readTavernState } from '../game/tavern-floor.mjs';
import { createTavernReadingPages } from '../game/tavern-reader-data.mjs';

function addGlobals(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
}

function mockFloor(t, message) {
  addGlobals(t, {
    getCurrentMessageId: () => 4,
    getChatMessages: (messageId) => messageId === 4
      ? [{ message_id: 4, role: 'assistant', message }]
      : [],
  });
}

function vnplay(text) {
  return '<VNPlay>\n' + text + '\n</VNPlay>';
}

test('returns no floor in a standalone browser', () => {
  assert.equal(isTavernFloor(), false);
  assert.equal(readTavernFloor(), null);
});

test('rereads the selected raw swipe of floor zero', (t) => {
  const swipes = ['旁白|旧文本', '旁白|新文本'];
  let selectedSwipe = 0;
  addGlobals(t, {
    getCurrentMessageId: () => 0,
    getChatMessages: (messageId, { include_swipes = false } = {}) => {
      if (messageId !== 0) return [{ message_id: 8, message: '旁白|最新楼层' }];
      if (include_swipes) return [{ message_id: 0, swipe_id: selectedSwipe, swipes }];
      return [{ message_id: 0, role: 'assistant', message: vnplay(swipes[selectedSwipe]) }];
    },
  });

  assert.equal(isTavernFloor(), true);
  assert.deepEqual(readTavernFloor(), { text: '旁白|旧文本', state: null, messageId: 0 });
  selectedSwipe = 1;
  assert.deepEqual(readTavernFloor(), { text: '旁白|新文本', state: null, messageId: 0 });
});

test('keeps playable rows within a titled VNPlay block and ignores MVU commands', (t) => {
  mockFloor(t, [
    '旁白|这一行在楼层剧本外。',
    '<VNPlay title="等待 > 收到">',
    '# 信号来临',
    '```text',
    '场景|观察室',
    '音乐|无',
    '普通散文不会成为对白。',
    '<UpdateVariable>',
    '旁白|变量块里的占位说明不会显示。',
    '</UpdateVariable>',
    '值班员|表情=默认|收到|完毕',
    '旁白|灯亮了。',
    '```',
    '</VNPlay>',
    '旁白|这一行也在楼层剧本外。',
  ].join('\r\n'));

  const { text } = readTavernFloor();
  assert.equal(text, '场景|观察室\n音乐|无\n值班员|表情=默认|收到|完毕\n旁白|灯亮了。');
  const { graph } = compileFloorScript(text, {
    scenes: new Map([['观察室', 'room']]),
    music: new Map([['无', '']]),
    roles: new Map(),
  });
  assert.equal(graph['floor-1'].scene, 'room');
  assert.equal(graph['floor-1'].speaker, '值班员');
  assert.equal(graph['floor-1'].text, '收到|完毕');
  assert.equal(graph['floor-2'].text, '灯亮了。');
});

test('reads fenced floor text and skips common Markdown decorations', (t) => {
  mockFloor(t, '## 示例\n```txt\n<VNPlay>\n  旁白|灯亮了。\n| A | B |\n— 说明文字\n</VNPlay>\n```');
  assert.equal(readTavernFloor().text, '旁白|灯亮了。');
});

test('keeps a closed VNPlay block ahead of an unfinished variable update', (t) => {
  mockFloor(t, vnplay('旁白|收到。') + '\n<UpdateVariable>\n旁白|还在写入的变量说明');
  assert.equal(readTavernFloor().text, '旁白|收到。');
});

test('waits for a complete VNPlay block before treating its lines as playable', (t) => {
  mockFloor(t, '<VNPlay>\n旁白|文本尚未完成。');
  assert.equal(readTavernFloor().text, '');
});

test('reads optional MVU only for the current floor after it becomes available', (t) => {
  mockFloor(t, '旁白|灯亮了。');
  assert.equal(readTavernFloor().state, null);
  const floorState = {
    initialized_lorebooks: ['值班记事'],
    stat_data: { signal: 'received' },
    display_data: { signal: '未收到->收到' },
    delta_data: { signal: '未收到->收到' },
  };
  addGlobals(t, {
    Mvu: {
      getMvuData(options) {
        if (options.type === 'message' && options.message_id === 4) return floorState;
        throw new Error('No MVU data for this scope');
      },
    },
  });

  assert.deepEqual(readTavernFloor().state, floorState);
  assert.equal(readTavernState(5), null);
});

test('reads the latest attached stat_data independently of the replayed floor', (t) => {
  const settled = { 角色: { 牧濑红莉栖: { 好感度: 20, 当前心情: '平静' } } };
  const hydrated = { 角色: { 牧濑红莉栖: { 好感度: 23, 当前心情: '高兴' } } };
  let latestData;
  const requests = [];
  addGlobals(t, {
    getCurrentMessageId: () => 0,
    getLastMessageId: () => 8,
    getChatMessages: (range, { hide_state = 'all' } = {}) => {
      requests.push(range);
      return [
        { message_id: 5, role: 'assistant', is_hidden: false, data: { stat_data: settled, schema: 'not part of state' } },
        { message_id: 8, role: 'user', is_hidden: false, data: {} },
        { message_id: 7, role: 'assistant', message: '<VNPlay>まだストリーミング', data: latestData },
        { message_id: 6, role: 'assistant', is_hidden: true, data: { stat_data: { hidden: true } } },
      ].filter(record => hide_state === 'all' || (hide_state === 'hidden') === record.is_hidden);
    },
  });
  assert.deepEqual(readLatestTavernStatData(), settled);
  latestData = { stat_data: hydrated, display_data: { 角色: '内部差分' } };
  assert.deepEqual(readLatestTavernStatData(), hydrated);
  latestData = { stat_data: {}, delta_data: { 角色: '下个流式候选还没写入' } };
  assert.deepEqual(readLatestTavernStatData(), settled);
  assert.deepEqual(requests, ['0-8', '0-8', '0-8']);
});

test('uses the fullscreen latest state gateway on each read and clears its prior value when the chat changes', (t) => {
  let current = { 角色: { 阿万音铃羽: { 当前心情: '兴奋' } } };
  addGlobals(t, {
    getSignalVnLatestStatData: () => current,
    getLastMessageId: () => assert.fail('the game frame must not read host chat rows'),
  });
  assert.deepEqual(readLatestTavernStatData(), current);
  current = null;
  assert.equal(readLatestTavernStatData(), null);
  current = { 角色: { 阿万音铃羽: { 当前心情: '好奇' } } };
  assert.deepEqual(readLatestTavernStatData(), current);
});

test('falls back to the scoped MVU reader when host message rows omit stat_data', (t) => {
  const state = { 玩家: { 资金: 0 } };
  const reads = [];
  addGlobals(t, {
    getLastMessageId: () => 51,
    getChatMessages: range => range === '2-51'
      ? [{ message_id: 51, role: 'assistant' }]
      : [{ message_id: 1, role: 'assistant', data: { display_data: {} } }],
    Mvu: {
      getMvuData(options) {
        reads.push(options);
        if (options.message_id === 51) throw new Error('latest swipe is still hydrating');
        return { stat_data: state, initialized_lorebooks: ['internal'] };
      },
    },
  });
  assert.deepEqual(readLatestTavernStatData(), state);
  assert.deepEqual(reads, [
    { type: 'message', message_id: 51 },
    { type: 'message', message_id: 1 },
  ]);
});

test('does not read the latest message if the current floor is unavailable', (t) => {
  addGlobals(t, {
    getCurrentMessageId: () => -1,
    getChatMessages: () => [{ message_id: 8, message: '旁白|最新楼层' }],
  });
  assert.equal(readTavernFloor(), null);
});

test('can read a floor after a transient TavernHelper startup error', (t) => {
  let ready = false;
  addGlobals(t, {
    getCurrentMessageId: () => 4,
    getChatMessages: () => {
      if (!ready) throw new Error('Chat not ready');
      return [{ message_id: 4, role: 'assistant', message: vnplay('旁白|灯亮了。') }];
    },
  });

  assert.equal(isTavernFloor(), true);
  assert.equal(readTavernFloor(), null);
  ready = true;
  assert.equal(readTavernFloor().text, '旁白|灯亮了。');
});

test('selects the newest visible assistant floor by message ID', () => {
  const message = '<think>分析</think>\n```text\n' + vnplay('场景|设备室\nKURISU|灯亮了。') + '\n```';
  assert.deepEqual(findPlayableTavernFloor([
    { message_id: 2, role: 'assistant', message: vnplay('旁白|旧楼层。') },
    { message_id: 7, role: 'assistant', message },
    { message_id: 9, role: 'assistant', is_hidden: true, message: vnplay('旁白|隐藏楼层。') },
    { message_id: 6, role: 'assistant', message: vnplay('旁白|更早的楼层。') },
    { message_id: 10, role: 'system', message: vnplay('旁白|系统消息。') },
    { message_id: 11, role: 'user', message: vnplay('旁白|用户消息。') },
    { message_id: 12, role: 'assistant', message: '旁白|没有标签的内容。' },
  ]), { messageId: 7, text: '场景|设备室\nKURISU|灯亮了。', message });
});

test('keeps the latest playable scene when a newer reply only sets background and music', () => {
  assert.deepEqual(findPlayableTavernFloor([
    { message_id: 0, role: 'assistant', message: '<VNPlay>\n旁白|第一轮。\n</VNPlay>' },
    { message_id: 2, role: 'assistant', message: '<VNPlay>\n场景|设备室\n音乐|无\n</VNPlay>' },
  ]), { messageId: 0, text: '旁白|第一轮。', message: vnplay('旁白|第一轮。') });
});

test('requires the compiled reply to contain a playable node', () => {
  const choices = { message_id: 2, role: 'assistant', message: '<VNPlay>\n音乐|无\n选项|打开柜门\n</VNPlay>' };
  const discarded = { ...choices, message_id: 4, message: '<VNPlay>\n选项|打开柜门\n音乐|无\n</VNPlay>' };
  assert.equal(findPlayableTavernFloor([discarded]), null);
  assert.deepEqual(findPlayableTavernFloor([choices, discarded]), { messageId: 2, text: '音乐|无\n选项|打开柜门', message: choices.message });
});

test('selects a complete VNPlay block with an unlisted actor', () => {
  const message = '<VNPlay title="等待 > 收到">\n值班员|收到。\n</VNPlay>\n旁白|块外内容。';
  assert.deepEqual(findPlayableTavernFloor([
    { message_id: 0, role: 'assistant', message },
    { message_id: 1, role: 'assistant', message: '<VNPlay>\n旁白|未完成。' },
  ]), { messageId: 0, text: '值班员|收到。', message });
});

test('reads a VNPlay floor wrapped in the reasoning and game envelopes', (t) => {
  const message = [
    '<think_nya><VNPlay>\n旁白|思考中的示例。\n</VNPlay></think_nya></think>',
    '<game mode="story"><bbs_start>日志\n旁白|论坛标题。\n</bbs_start>',
    '~~~text', '<VNPlay title="入口 > 内部">',
    '场景|设备室', '音乐|无', '旁白|灯光亮起。', '值班员|收到。', '选项|关门。', '</VNPlay>', '~~~',
    '<UpdateVariable><Analysis>旁白|变量分析。</Analysis></UpdateVariable>',
    '<bbs_end>日志</bbs_end><options>\n选项|块外操作。\n</options>',
    '<summary>\n旁白|摘要。\n</summary><comment>\n旁白|评论。\n</comment></game>',
    '<StatusPlaceHolderImpl/>',
  ].join('\r\n');
  const text = '场景|设备室\n音乐|无\n旁白|灯光亮起。\n值班员|收到。\n选项|关门。';
  mockFloor(t, message);
  assert.equal(readTavernFloor().text, text);
  assert.deepEqual(findPlayableTavernFloor([{ message_id: 4, role: 'assistant', message }]), { messageId: 4, text, message });
  assert.deepEqual(compileTavernFloor(message)?.graph['floor-2'].replyOptions, ['关门。']);
  assert.deepEqual(createTavernReadingPages([{ messageId: 4, text: message }]), [{
    messageId: 4,
    lines: [{ speaker: '', text: '灯光亮起。' }, { speaker: '值班员', text: '收到。' }],
  }]);
});

test('requires complete and visible VNPlay content', () => {
  assert.equal(compileTavernFloor('<think_nya><think_nya>思考</think_nya><VNPlay>\n旁白|隐藏。\n</VNPlay></think_nya>'), null);
  assert.equal(compileTavernFloor('<game><summary><VNPlay>\n旁白|摘要。\n</VNPlay></summary></game>'), null);
  assert.equal(compileTavernFloor('<game><bbs_start>头部</bbs_start><VNPlay>\n旁白|生成中。'), null);
  assert.equal(compileTavernFloor('<game>\n旁白|缺少演出标签。\n</game>'), null);
  assert.equal(compileTavernFloor('旁白|没有演出标签。'), null);
});

test('reads the last closed visible VNPlay even when a newer block is still open', (t) => {
  const message = [
    '这里是前言。', '</VNPlay>', vnplay('旁白|最早的一稿。'),
    '<VNPlay title="采用 > v2">\n旁白|正式内容。\n</vnpLAY >',
    '<options>' + vnplay('旁白|选项中的示例。') + '</options>',
    '<VNPlay />', '<VNPlay>\n旁白|下一稿还未闭合。',
  ].join('\n');
  mockFloor(t, message);
  assert.equal(readTavernFloor().text, '旁白|正式内容。');
  assert.equal(compileTavernFloor(message)?.text, '旁白|正式内容。');
  assert.deepEqual(createTavernReadingPages([{ messageId: 4, text: message }]), [{
    messageId: 4,
    lines: [{ speaker: '', text: '正式内容。' }],
  }]);
  assert.equal(compileTavernFloor(message + '</VNPlay>')?.text, '旁白|下一稿还未闭合。');
  assert.equal(compileTavernFloor(message + '</VNPlay>' + vnplay('音乐|无')), null);
});

test('removes Markdown hard breaks after an escaped VNPlay opening without stripping literal backslashes', (t) => {
  const message = [
    vnplay('旁白|前一个版本。'),
    '\\<VNPlay>\\',
    '场景|研究所电脑区-白天\\',
    '音乐|研究所日常\\',
    '旁白|电脑亮了，备份在 C:\\temp 里。\\',
    '旁白|路径保留转义符 C:\\\\',
    '选项|查看备份。\\',
    '\\</VNPlay>',
    '<VNPlay>还在生成。',
  ].join('\r\n');
  const text = [
    '场景|研究所电脑区-白天',
    '音乐|研究所日常',
    '旁白|电脑亮了，备份在 C:\\temp 里。',
    '旁白|路径保留转义符 C:\\\\',
    '选项|查看备份。',
  ].join('\n');
  mockFloor(t, message);
  assert.equal(readTavernFloor().text, text);
  const compiled = compileTavernFloor(message);
  assert.equal(compiled.text, text);
  assert.equal(compiled.graph['floor-1'].scene, 'bg004a1');
  assert.equal(compiled.graph['floor-1'].music, 'bgm03');
  assert.deepEqual(compiled.graph['floor-2'].replyOptions, ['查看备份。']);
  assert.equal(compileTavernFloor(vnplay('旁白|原始路径 C:\\')).text, '旁白|原始路径 C:\\');
});

test('reads the active raw swipe from each TavernHelper message', () => {
  const swipes = ['换成普通回复 | 只有一个分隔符', vnplay('旁白|当前候选。')];
  const reply = {
    message_id: 2,
    role: 'assistant',
    message: swipes[1],
    swipe_id: 1,
    swipes,
  };
  assert.deepEqual(findPlayableTavernFloor([reply]), { messageId: 2, text: '旁白|当前候选。', message: swipes[1] });
  assert.equal(findPlayableTavernFloor([{ ...reply, message: swipes[0], swipe_id: 0 }]), null);
});

test('does not treat prose, JSON, or Markdown tables with pipes as a playable floor', () => {
  assert.equal(findPlayableTavernFloor([
    { message_id: 0, role: 'assistant', message: '今天的议题 | 下一次会议' },
    { message_id: 1, role: 'assistant', message: '{ "message": "旁白|灯亮了。" }' },
    { message_id: 2, role: 'assistant', message: '| 旁白 | 内容 |\n| --- | --- |' },
    { message_id: 3, role: 'assistant', message: '这是一个示例：\n旁白|灯亮了。' },
    { message_id: 4, role: 'assistant', message: '<think><VNPlay>\n旁白|隐藏文本。\n</VNPlay></think>' },
  ]), null);
});

test('compiles the same background and track names that the LLM writes', () => {
  const options = floorOptions({ characters: new Map() });
  const { graph, warnings } = compileFloorScript([
    '场景|设备室',
    '音乐|研究所日常',
    '牧濑红莉栖|服装=白大褂|姿势=C|站位=左|我先核对一下。',
    '场景|实验室',
    '音乐|bgm03',
    '椎名真由理|服装=女仆装|姿势=AC|站位=右|我也来帮忙。',
    '场景|天台-白天',
    '旁白|她们推开了天台的铁门。',
    '场景|天台-夕阳',
    '旁白|最后一班电车经过。',
    '场景|天台-夜晚',
    '音乐|天台夜曲',
    '旁白|楼下的灯都亮了。',
    '音乐|无',
    '旁白|四周安静了下来。',
  ].join('\n'), options);
  assert.deepEqual(warnings, []);
  const nodes = Object.values(graph);
  assert.deepEqual(nodes.map(node => node.scene), ['workshop', 'workshop', 'rooftop', 'roof-evening', 'roof-night', 'roof-night']);
  assert.deepEqual(nodes.map(node => node.music), ['bgm03', 'bgm03', 'bgm03', 'bgm03', 'bgm09', '']);
  assert.deepEqual(nodes[1].actors.map(actor => actor.variant), ['c-lab-coat', 'ac-2']);
  assert.deepEqual(nodes[2].actors, []);
});

test('keeps the research rooftop and omits unused scene names from the Delta floor', () => {
  const options = floorOptions({ characters: new Map() });
  assert.equal(options.scenes.get('研究所天台-夜晚'), 'roof-night');
  assert.ok(options.scenes.has('研究所休息区-夜晚'));
  assert.ok(options.scenes.has('May Queen咖啡厅内'));
  assert.ok(options.scenes.has('柳林神社'));

  const removed = [
    '研究所休息区另一陈设', '广播会馆楼顶卫星装置停放-白天',
    '广播会馆楼顶卫星装置撞入屋面-夜晚', '广播会馆楼顶撞击残骸',
  ];
  const { graph, warnings } = compileFloorScript([
    '场景|天台-夜晚', ...removed.map(name => `场景|${name}`), '旁白|夜风吹过。',
  ].join('\n'), options);
  assert.equal(graph['floor-1'].scene, 'roof-night');
  assert.deepEqual(warnings.map(warning => warning.message), removed.map(name => `无法识别场景：${name}`));
});

test('attaches reply options to the last dialogue without turning them into local branches', (t) => {
  mockFloor(t, [
    '<VNPlay>', '旁白|楼梯上传来脚步声。', '牧濑红莉栖|我们去哪？',
    '选项 | 上天台看看', '选项|照着标记 A|B 去找', '</VNPlay>',
    '<UpdateVariable>选项|内部变量</UpdateVariable>',
  ].join('\n'));
  const { graph, warnings } = compileFloorScript(readTavernFloor().text, floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.keys(graph), ['floor-1', 'floor-2']);
  assert.equal(graph['floor-1'].next, 'floor-2');
  assert.equal(graph['floor-1'].replyOptions, undefined);
  assert.equal(graph['floor-2'].ending, true);
  assert.equal(graph['floor-2'].choices, undefined);
  assert.deepEqual(graph['floor-2'].replyOptions, ['上天台看看', '照着标记 A|B 去找']);
});

test('recognizes option-only floors and renders a terminal reply without dialogue', () => {
  const text = '选项|返回研究所\n选项|先打电话';
  const replies = [{ message_id: 8, role: 'assistant', message: vnplay(text) }];
  const floor = findPlayableTavernFloor(replies);
  assert.deepEqual(floor, { messageId: 8, text, message: replies[0].message });

  const { graph, warnings } = compileFloorScript('场景|设备室\n' + floor.text, floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(graph, { 'floor-1': {
    text: '', scene: 'workshop', music: '', actors: [], replyOptions: ['返回研究所', '先打电话'], ending: true,
  } });
});

test('does not turn misplaced or empty reply options into dialogue', () => {
  const { graph, warnings } = compileFloorScript([
    '选项|这项太早了', '旁白|楼梯上传来脚步声。', '选项|  ', '选项|  仔细听  ',
  ].join('\n'), floorOptions({ characters: new Map() }));
  assert.deepEqual(Object.keys(graph), ['floor-1']);
  assert.equal(graph['floor-1'].text, '楼梯上传来脚步声。');
  assert.deepEqual(graph['floor-1'].replyOptions, ['仔细听']);
  assert.deepEqual(warnings.map(warning => warning.line), [1, 3]);
});

test('carries the current scene, score and portrait poses into a continuing floor', () => {
  const options = { ...floorOptions({ characters: new Map() }), resolveAction: () => 'nod' };
  const old = compileFloorScript([
    '场景|天台-夜晚', '音乐|天台夜曲',
    '椎名真由理|服装=女仆装|姿势=AC|站位=左|稍等。',
    '牧濑红莉栖|服装=白大褂|姿势=AB|站位=右|动作=点头|我知道了。',
    '选项|留下来。',
  ].join('\n'), options).graph['floor-2'];
  const { graph, warnings } = compileFloorScript([
    '旁白|风还在吹。', '牧濑红莉栖|接着说吧。',
    '场景|设备室', '音乐|无', '旁白|他们回到了室内。',
  ].join('\n'), options, old);
  assert.deepEqual(warnings, []);
  assert.deepEqual([graph['floor-1'].scene, graph['floor-1'].music], ['roof-night', 'bgm09']);
  assert.deepEqual(graph['floor-1'].actors.map(actor => actor.variant), ['ac-2', 'ab-2']);
  assert.equal(graph['floor-1'].actors[1].action, undefined);
  assert.equal(graph['floor-2'].actors[1].variant, 'ab-2');
  assert.equal(graph['floor-2'].actors[1].x, 62);
  assert.deepEqual([graph['floor-3'].scene, graph['floor-3'].music, graph['floor-3'].actors], ['workshop', '', []]);
});
