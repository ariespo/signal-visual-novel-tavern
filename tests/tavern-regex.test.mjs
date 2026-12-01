import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const tavernRule = readFileSync(new URL('../tavern/find.txt', import.meta.url), 'utf8').trim();
const end = tavernRule.lastIndexOf('/');
const find = new RegExp(tavernRule.slice(1, end), tavernRule.slice(end + 1));
const preamble = [
  '<!-- <VNPlay>旁白|注释。</VNPlay> -->',
  '<think_nya title="a > b"><VNPlay>旁白|草稿。</VNPlay></think_nya></think>',
  '<game name="a < b">',
  '<bbs_start><VNPlay>旁白|游戏元数据。</VNPlay></bbs_start>',
].join('\n');

test('the Tavern rendering rule matches the full wrapped reply with complete VNPlay', () => {
  const message = [preamble, '<vnplay id="a > b">', '旁白|灯打开了。',
    '</VNPLAY>', '<UpdateVariable>更新说明</UpdateVariable>', '</game>'].join('\n');
  assert.equal(find.exec(message)?.[0], message);
});

test('the Tavern rendering rule ignores examples inside a hidden preamble', () => {
  assert.equal(find.test(preamble + '\n</game>'), false);
  assert.equal(find.test(preamble + '\n<VNPlay>\n旁白|尚未结束。'), false);
  assert.equal(find.test('<think_nya><VNPlay>旁白|隐藏例子。</VNPlay>'), false);
  assert.equal(find.test('<game><summary><VNPlay>旁白|摘要。</VNPlay></summary></game>'), false);
  assert.equal(find.test('<game title="<VNPlay>旁白|属性里。</VNPlay>"></game>'), false);
  assert.equal(find.test('<VNPlay>旁白|尚未结束。<think></VNPlay></think>'), false);
});

test('the Tavern rendering rule accepts a visible closed VNPlay anywhere in the full reply', () => {
  const message = [
    '这是一段前言。', '<VNPlay>上一段尚无结束符。',
    '<VNPlay>旁白|灯打开了。</VNPlay>',
    '中间文字。', '<VNPlay>下一段正在写。',
  ].join('\n');
  assert.equal(find.exec(message)?.[0], message);
  assert.equal(find.test('~~~ plaintext\n<VNPlay>\n旁白|围栏里的正文。\n</VNPlay>\n~~~'), true);
});

test('the Tavern rendering rule accepts Markdown escaped tags and hard breaks', () => {
  const message = ['\\<VNPlay>\\', '旁白|电脑亮了。\\', '\\</VNPlay>'].join('\r\n');
  assert.equal(find.exec(message)?.[0], message);
});

test('the Tavern rendering rule requires VNPlay for all formats', () => {
  assert.equal(find.test('旁白|标准楼层。'), false);
  assert.equal(find.test('<think>前言</think>\n```text\n牧濑红莉栖 | 标准台词。\n```'), false);
  assert.equal(find.test('<game>\n旁白|缺失正文标记。\n</game>'), false);
  assert.equal(find.test('正文摘要\n旁白|格式示例。'), false);
  assert.equal(find.test('| 旁白 | 正文 |\n| --- | --- |'), false);
});
