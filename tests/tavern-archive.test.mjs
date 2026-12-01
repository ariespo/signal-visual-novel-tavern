import assert from 'node:assert/strict';
import test from 'node:test';
import { describeArchiveEntry } from '../game/tavern-archive.mjs';

test('describes the first playable moment without leaking directives or hidden text', () => {
  const text = [
    '<think>不得显示的内容</think>',
    '<VNPlay>', '场景|设备室', '音乐|研究所日常',
    '牧濑红莉栖|服装=白大褂|姿势=C|站位=左|仪表亮了。', '旁白|天台有风。', '</VNPlay>',
  ].join('\n');
  assert.equal(describeArchiveEntry({ messageId: 0, text }), '牧濑红莉栖：仪表亮了。');
});

test('previews playable choice-only floors and identifies presentation-free messages', () => {
  assert.equal(describeArchiveEntry({ messageId: 4, text: '<VNPlay>\n选项|听听楼梯里的声音。\n</VNPlay>' }), '听听楼梯里的声音。');
  assert.equal(describeArchiveEntry({ messageId: 7, text: '场景|设备室\n音乐|无' }), '这条楼层没有可播放的演出文本。');
});
