import test from 'node:test';
import assert from 'node:assert/strict';
import { fitDialoguePage } from '../game/dialogue-pagination.mjs';

test('a short dialogue stays together, and an empty dialogue remains empty', () => {
  assert.equal(fitDialoguePage('铃羽点点头。', text => text.length <= 10), '铃羽点点头。');
  assert.equal(fitDialoguePage('', () => false), '');
});

test('pagination prefers a nearby sentence boundary and preserves every character', () => {
  const dialogue = '她放下手机，走到窗前。 「要一起出去吗？」下一句还未说完。';
  const pages = [];
  for (let offset = 0; offset < dialogue.length;) {
    const page = fitDialoguePage(dialogue.slice(offset), text => text.length <= 14);
    pages.push(page);
    offset += page.length;
  }
  assert.equal(pages[0].trimEnd(), '她放下手机，走到窗前。');
  assert.ok(pages.every(page => page.length <= 14));
  assert.equal(pages.join(''), dialogue);
});

test('a long unbroken text splits at a complete grapheme and always progresses', () => {
  const grapheme = '👩🏽‍💻';
  assert.equal(fitDialoguePage(`${grapheme}abc`, text => text.length <= grapheme.length + 1), `${grapheme}a`);
  assert.equal(fitDialoguePage(`${grapheme}abc`, () => false), grapheme);
  assert.equal(fitDialoguePage('1234567890', text => text.length <= 4), '1234');
});
