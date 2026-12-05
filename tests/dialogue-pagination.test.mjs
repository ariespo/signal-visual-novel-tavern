import test from 'node:test';
import assert from 'node:assert/strict';
import { fitDialoguePage, measureDialoguePage } from '../game/dialogue-pagination.mjs';

function paginate(dialogue, fits) {
  const pages = [];
  for (let offset = 0; offset < dialogue.length;) {
    const page = fitDialoguePage(dialogue.slice(offset), fits);
    pages.push(page);
    offset += page.length;
  }
  return pages;
}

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

test('a nearly fitting dialogue breaks at a sentence instead of leaving a three-character page', () => {
  const first = '研究室忽然传来一声清脆的铃响，窗边的旧风扇还在慢悠悠地转。你刚才也听见了吗？';
  const second = '她把没拆封的信轻轻搁在桌角，顺手关掉亮了一夜的台灯，等脚步声远去才伸手去拿。';
  const fits = text => text.length <= first.length + second.length - 3;

  assert.equal(fitDialoguePage(first + second, fits), first);
  assert.equal(fitDialoguePage(second, fits), second);
});

test('moves a whole clause to a short final page when there is no sentence break', () => {
  const dialogue = '她抬手拨开脸颊旁的碎发，继续盯着窗外发呆。';
  assert.deepEqual(paginate(dialogue, text => text.length <= 18), [
    '她抬手拨开脸颊旁的碎发，', '继续盯着窗外发呆。',
  ]);
});

test('balances a long unpunctuated sentence instead of leaving only three characters', () => {
  const dialogue = '她抬手拨开脸颊旁的碎发继续盯着窗外发呆。';
  const pages = paginate(dialogue, text => text.length <= 17);
  assert.equal(pages.length, 2);
  assert.ok(pages.every(page => page.length >= 6 && page.length <= 17));
  assert.equal(pages.join(''), dialogue);
});

test('keeps two fitting pages even when the closest sentence boundary would add a third', () => {
  const dialogue = '甲'.repeat(15) + '。' + '乙'.repeat(23) + '。';
  const pages = paginate(dialogue, text => text.length <= 20);
  assert.deepEqual(pages.map(page => page.length), [20, 20]);
  assert.equal(pages.join(''), dialogue);
});

test('measures the text in CSS pixels when the dialogue box is scaled on screen', t => {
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
  const original = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle');
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: getComputedStyle });
  t.after(() => original ? Object.defineProperty(globalThis, 'getComputedStyle', original) :
    Reflect.deleteProperty(globalThis, 'getComputedStyle'));

  const dialogue = '喂，那边的罪魁祸首，别一进门就发呆。';
  assert.equal(measureDialoguePage(line, advance, dialogue), dialogue);
});
