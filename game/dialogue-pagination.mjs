const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const wordSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
const sentenceEnd = /[。！？!?；;…][」』）”’】》〉]*\s*$/u;
const clauseEnd = /(?:[，、：,:]|——)[」』）”’】》〉]*\s*$/u;
const forbiddenPageStart = /^[。！？!?；;…，、：,:—」』）”’】》〉]/u;
const forbiddenPageEnd = /[「『（“‘【《〈]\s*$/u;

export function* dialogueCharacters(text) {
  if (!graphemeSegmenter) {
    yield* text;
    return;
  }
  for (const { segment } of graphemeSegmenter.segment(text)) yield segment;
}

export function fitDialoguePage(text, fits) {
  if (!text) return '';
  const characters = dialogueCharacters(text);
  const ends = [0];
  let low = 0;
  for (let probe = 64; ; probe *= 2) {
    while (ends.length <= probe && ends.at(-1) < text.length) {
      ends.push(ends.at(-1) + characters.next().value.length);
    }
    const end = ends.at(-1);
    if (!fits(text.slice(0, end))) break;
    if (end === text.length) return text;
    low = ends.length - 1;
  }

  let high = ends.length - 1;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(text.slice(0, ends[middle]))) low = middle;
    else high = middle;
  }

  if (low <= 1) return text.slice(0, ends[1]);

  const minTail = Math.ceil(low / 3);
  while (ends.length <= low + minTail && ends.at(-1) < text.length) {
    ends.push(ends.at(-1) + characters.next().value.length);
  }
  const maxFitRemainder = text.slice(ends[low]);
  const fitsNextPage = fits(maxFitRemainder);
  const shortTail = fitsNextPage && ends.at(-1) === text.length && ends.length - 1 - low < minTail;
  const target = shortTail ? ends.length - 1 - minTail : low;
  const earliest = Math.floor(low * (shortTail ? .5 : .75));

  function acceptableBreak(boundary) {
    const cut = ends[boundary];
    const remainder = text.slice(cut);
    return !forbiddenPageStart.test(remainder.trimStart()) && !forbiddenPageEnd.test(text.slice(0, cut)) &&
      (!fitsNextPage || boundary === low || fits(remainder));
  }

  for (const punctuation of [sentenceEnd, clauseEnd]) {
    for (let boundary = target; boundary > earliest; boundary--) {
      const page = text.slice(0, ends[boundary]);
      if (punctuation.test(page) && acceptableBreak(boundary)) return page;
    }
  }
  if (wordSegmenter) {
    const wordStarts = new Set();
    for (const { index } of wordSegmenter.segment(text)) {
      if (index > ends[target]) break;
      wordStarts.add(index);
    }
    for (let boundary = target; boundary > earliest; boundary--) {
      if (wordStarts.has(ends[boundary]) && acceptableBreak(boundary)) return text.slice(0, ends[boundary]);
    }
  }

  // Fit the largest possible tail without turning the last two pages into three.
  for (let boundary = target; boundary < low; boundary++) {
    if (acceptableBreak(boundary)) return text.slice(0, ends[boundary]);
  }
  return text.slice(0, ends[low]);
}

export function measureDialoguePage(line, advance, text) {
  if (!text) return text;
  const view = line.ownerDocument.defaultView;
  const layout = view.getComputedStyle(advance);
  const width = parseFloat(view.getComputedStyle(line).width);
  const box = advance.getBoundingClientRect();
  const scaleY = box.height / parseFloat(layout.height);
  // The probe lives in the same scaled box. Its width and padding are local CSS values.
  const available = (box.bottom - line.getBoundingClientRect().top) / scaleY -
    parseFloat(layout.paddingBottom) - parseFloat(layout.borderBottomWidth);
  if (!(width > 0 && Number.isFinite(available) && available > 0 && scaleY > 0)) return text;

  const probe = line.cloneNode(false);
  probe.removeAttribute('id');
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: `${width}px`, top: '0', left: '0' });
  advance.append(probe);
  try {
    return fitDialoguePage(text, candidate => {
      probe.textContent = candidate;
      return probe.getBoundingClientRect().height / scaleY <= available + .1;
    });
  } finally {
    probe.remove();
  }
}
