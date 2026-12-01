import assert from 'node:assert/strict';
import test from 'node:test';
import { createTavernReadingPages } from '../game/tavern-reader-data.mjs';

test('orders transcript pages by their original floor numbers and preserves dialogue and narration', () => {
  const pages = createTavernReadingPages([
    { messageId: 7, text: '<VNPlay>\n值班员|台灯已经打开。\n</VNPlay>' },
    { messageId: 0, text: [
      '<think>内部推理</think>', '<!-- 旁白|内部注释。 -->',
      '```text', '<VNPlay>', '场景|设备室', '音乐|无',
      '牧濑红莉栖|服装=白大褂|姿势=C|站位=左|看仪表上的 A|B。', '旁白|窗外开始下雨。',
      '选项|打开收音机。', '</VNPlay>', '```', '<UpdateVariable>旁白|内部变量。</UpdateVariable>',
    ].join('\n') },
  ]);

  assert.deepEqual(pages, [
    { messageId: 0, lines: [
      { speaker: '牧濑红莉栖', text: '看仪表上的 A|B。' },
      { speaker: '', text: '窗外开始下雨。' },
    ] },
    { messageId: 7, lines: [{ speaker: '值班员', text: '台灯已经打开。' }] },
  ]);
});

test('omits floors without completed plot text', () => {
  const pages = createTavernReadingPages([
    { messageId: -1, text: '旁白|编号超出范围。' },
    { messageId: 0, text: '场景|设备室\n音乐|无' },
    { messageId: 2, text: '<VNPlay>\n选项|打开收音机。\n</VNPlay>' },
    { messageId: 4, text: '<VNPlay>\n旁白|正在生成。' },
    { messageId: 6, text: '随笔 | 与楼层无关' },
    { messageId: 8, text: null },
    { messageId: 9, text: '旁白|缺少演出标签。' },
  ]);

  assert.deepEqual(pages, []);
});
