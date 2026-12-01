import assert from 'node:assert/strict';
import test from 'node:test';
import { compileFloorScript } from '../game/floor-script.mjs';
import { isTavernFloor, readTavernFloor, readTavernState } from '../game/tavern-floor.mjs';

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
      return [{ message_id: 0, role: 'assistant', message: swipes[selectedSwipe] }];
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
  mockFloor(t, '## 示例\n```txt\n  旁白|灯亮了。\n```\n| A | B |\n— 说明文字');
  assert.equal(readTavernFloor().text, '旁白|灯亮了。');
});

test('keeps valid plain rows ahead of an unfinished variable update', (t) => {
  mockFloor(t, '旁白|收到。\n<UpdateVariable>\n旁白|还在写入的变量说明');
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
      return [{ message_id: 4, role: 'assistant', message: '旁白|灯亮了。' }];
    },
  });

  assert.equal(isTavernFloor(), true);
  assert.equal(readTavernFloor(), null);
  ready = true;
  assert.equal(readTavernFloor().text, '旁白|灯亮了。');
});
