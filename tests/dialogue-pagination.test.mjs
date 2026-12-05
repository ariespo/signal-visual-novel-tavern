import test from 'node:test';
import assert from 'node:assert/strict';
import { dialogueCharacters, fitDialoguePages, measureDialoguePages } from '../game/dialogue-pagination.mjs';

test('a short dialogue stays together, and an empty dialogue remains empty', () => {
  assert.deepEqual(fitDialoguePages('铃羽点点头。', text => text.length <= 10), ['铃羽点点头。']);
  assert.deepEqual(fitDialoguePages('', () => false), ['']);
});

test('splits across two equally long pages even if punctuation suggests an earlier cut', () => {
  const dialogue = '灯灭了。她朝窗外望去再回头。';
  const pages = fitDialoguePages(dialogue, text => text.length <= 10);
  assert.deepEqual(pages.map(page => page.length), [7, 7]);
  assert.equal(pages.join(''), dialogue);
});

test('a long unbroken text splits at a complete grapheme and always progresses', () => {
  const grapheme = '👩🏽‍💻';
  assert.deepEqual(fitDialoguePages(`${grapheme}abc`, text => text.length <= grapheme.length + 1), [`${grapheme}a`, 'bc']);
  assert.deepEqual(fitDialoguePages(`${grapheme}abc`, () => false), [grapheme, 'a', 'b', 'c']);
  assert.deepEqual(fitDialoguePages('1234567890', text => text.length <= 4), ['1234', '567', '890']);
});

test('uses as many pages as needed and shares spare characters between them', () => {
  const fits = candidate => candidate.length <= 10;
  for (const [length, expected] of [[25, [9, 8, 8]], [37, [10, 9, 9, 9]]]) {
    const dialogue = '甲'.repeat(length);
    const pages = fitDialoguePages(dialogue, fits);
    assert.deepEqual(pages.map(page => page.length), expected);
    assert.equal(pages.join(''), dialogue);
  }
});

test('adjusts the equal split when mixed glyph widths make one half overflow', () => {
  const fits = candidate => candidate.length + (candidate.match(/甲/g)?.length ?? 0) <= 8;
  for (const expected of [['甲甲甲甲', 'abcde'], ['abcde甲', '甲甲甲甲']]) {
    const pages = fitDialoguePages(expected.join(''), fits);
    assert.deepEqual(pages, expected);
    assert.ok(pages.every(fits));
  }
});

test('can place the extra character on a later page to keep every page balanced', () => {
  const fits = candidate => candidate.length + 2 * (candidate.match(/甲/g)?.length ?? 0) <= 5;
  assert.deepEqual(fitDialoguePages('abc甲甲de', fits), ['ab', 'c甲', '甲de']);
});

test('balances and cuts by grapheme rather than UTF-16 code units', () => {
  const dialogue = '甲乙👩🏽‍💻丙丁戊己';
  const count = value => Array.from(dialogueCharacters(value)).length;
  const pages = fitDialoguePages(dialogue, value => count(value) <= 6);
  assert.deepEqual(pages.map(count), [4, 3]);
  assert.equal(pages.join(''), dialogue);
});

test('keeps two fitting pages even when the closest sentence boundary would add a third', () => {
  const dialogue = '甲'.repeat(15) + '。' + '乙'.repeat(23) + '。';
  const pages = fitDialoguePages(dialogue, text => text.length <= 20);
  assert.deepEqual(pages.map(page => page.length), [20, 20]);
  assert.equal(pages.join(''), dialogue);
});

test('measures the text in CSS pixels when the dialogue box is scaled on screen', () => {
  const scale = 1 / 3;
  const probe = {
    style: {}, removeAttribute() {}, setAttribute() {}, remove() {},
    getBoundingClientRect() {
      const charactersPerLine = Math.floor(parseFloat(this.style.width) / 10);
      return { height: Math.ceil(this.textContent.length / charactersPerLine) * 20 * scale };
    },
  };
  const advance = { append() {}, getBoundingClientRect: () => ({ height: 60 * scale, bottom: 60 * scale }) };
  const line = {
    cloneNode: () => probe,
    getBoundingClientRect: () => ({ width: 120 * scale, top: 0 }),
  };
  const getComputedStyle = element => element === advance
    ? { height: '60px', paddingBottom: '0px', borderBottomWidth: '0px' } : { width: '120px' };
  line.ownerDocument = { defaultView: { getComputedStyle } };

  const dialogue = '喂，那边的罪魁祸首，别一进门就发呆。';
  assert.deepEqual(measureDialoguePages(line, advance, dialogue), [dialogue]);
});
