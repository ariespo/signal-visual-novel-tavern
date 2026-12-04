import { loadMediaElement, releaseMediaElement } from './media-access.mjs';

export function mountPortraitStill(image) {
  let preferred;
  let expression;
  let neutral;
  let sources = [];
  let next = 0;

  function loadNext() {
    const source = sources[next++];
    if (source) {
      loadMediaElement(image, source);
    } else {
      image.hidden = true;
      image.removeAttribute('src');
      releaseMediaElement(image);
    }
  }

  image.hidden = true;
  image.addEventListener('load', () => { image.hidden = false; });
  image.addEventListener('error', () => {
    image.hidden = true;
    loadNext();
  });

  return (primary, expressionStill, neutralStill) => {
    if (primary === preferred && expressionStill === expression && neutralStill === neutral) return;
    preferred = primary;
    expression = expressionStill;
    neutral = neutralStill;
    sources = [...new Set([primary, expressionStill, neutralStill].filter(Boolean))];
    next = 0;
    loadNext();
  };
}
