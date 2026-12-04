import assert from 'node:assert/strict';
import test from 'node:test';
import { mountPortraitStill } from '../game/portrait-still.mjs';

class ImageElement extends EventTarget {
  getAttribute(name) { return this[name] ?? null; }
  removeAttribute(name) { delete this[name]; }
}

test('a broken portrait switches to the alternate image without repeated requests on redraw', () => {
  const image = new ImageElement();
  const show = mountPortraitStill(image);
  show('primary.webp', 'expression.webp', 'primary.webp');
  assert.equal(image.src, 'primary.webp');
  assert.equal(image.hidden, true);
  image.dispatchEvent(new Event('error'));
  assert.equal(image.src, 'expression.webp');
  image.dispatchEvent(new Event('load'));
  assert.equal(image.hidden, false);
  show('primary.webp', 'expression.webp', 'primary.webp');
  assert.equal(image.src, 'expression.webp');
  assert.equal(image.hidden, false);

  show('next.webp', null, 'next.webp');
  image.dispatchEvent(new Event('error'));
  assert.equal(image.hidden, true);
  assert.equal(image.getAttribute('src'), null);
});
