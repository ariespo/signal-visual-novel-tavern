const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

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

  const shortTail = Math.min(8, Math.floor(low / 4));
  const balance = text.length - ends[low] <= shortTail;
  const earliest = Math.floor(low * (balance ? .5 : .75));
  // Look farther back for a sentence break when the remaining text can still fit on one page.
  for (let boundary = low; boundary > earliest; boundary--) {
    const page = text.slice(0, ends[boundary]);
    if (!/[。！？!?；;…][」』）”’】》〉]*\s*$/u.test(page)) continue;
    const remainder = text.slice(ends[boundary]);
    if (/^[。！？!?；;…」』）”’】》〉]/u.test(remainder)) continue;
    if (balance && (remainder.length <= shortTail || !fits(remainder))) continue;
    return page;
  }
  return text.slice(0, ends[Math.max(1, low)]);
}

export function measureDialoguePage(line, advance, text) {
  const width = line.getBoundingClientRect().width;
  const bottomPadding = parseFloat(getComputedStyle(advance).paddingBottom);
  const available = advance.getBoundingClientRect().bottom - line.getBoundingClientRect().top - bottomPadding;
  if (!width || available <= 0 || !text) return text;

  const probe = line.cloneNode(false);
  probe.removeAttribute('id');
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: `${width}px`, top: '0', left: '0' });
  advance.append(probe);
  try {
    return fitDialoguePage(text, candidate => {
      probe.textContent = candidate;
      return probe.getBoundingClientRect().height <= available + .1;
    });
  } finally {
    probe.remove();
  }
}
