const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

export function* dialogueCharacters(text) {
  if (!graphemeSegmenter) {
    yield* text;
    return;
  }
  for (const { segment } of graphemeSegmenter.segment(text)) yield segment;
}

export function fitDialoguePages(text, fits) {
  if (!text || fits(text)) return [text];

  const offsets = [0];
  for (const character of dialogueCharacters(text)) offsets.push(offsets.at(-1) + character.length);
  const length = offsets.length - 1;
  const slice = (start, end) => text.slice(offsets[start], offsets[end]);

  function fittingLength(anchor, limit, backwards = false) {
    const fitsLength = count => fits(backwards ? slice(anchor - count, anchor) : slice(anchor, anchor + count));
    let low = 0;
    let high = Math.min(32, limit);
    while (fitsLength(high)) {
      if (high === limit) return high;
      low = high;
      high = Math.min(high * 2, limit);
    }
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (fitsLength(middle)) low = middle;
      else high = middle;
    }
    return low;
  }

  // Filling each page first establishes how many boxes are needed with this font and layout.
  const fullPages = [];
  for (let start = 0; start < length;) {
    const end = start + Math.max(1, fittingLength(start, length - start));
    fullPages.push(slice(start, end));
    start = end;
  }
  const count = fullPages.length;
  const evenPages = [];
  for (let start = 0; evenPages.length < count;) {
    const end = start + Math.ceil((length - start) / (count - evenPages.length));
    evenPages.push(slice(start, end));
    start = end;
  }
  if (evenPages.every(fits)) return evenPages;

  const shorter = Math.floor(length / count);
  const longer = Math.ceil(length / count);
  if (shorter !== longer) {
    // An extra character can fit on a different page when glyphs have unequal widths.
    let cuts = new Map([[0, null]]);
    for (let left = count - 1; left >= 0 && cuts.size; left--) {
      const nextCuts = new Map();
      for (const [start, previous] of cuts) {
        for (const size of [longer, shorter]) {
          const end = start + size;
          const remainder = length - end;
          if (remainder < left * shorter || remainder > left * longer || nextCuts.has(end)) continue;
          if (fits(slice(start, end))) nextCuts.set(end, { start, end, previous });
        }
      }
      cuts = nextCuts;
    }
    if (cuts.has(length)) {
      const pages = [];
      for (let cut = cuts.get(length); cut; cut = cut.previous) pages.push(slice(cut.start, cut.end));
      return pages.reverse();
    }
  }

  // Mixed glyph widths may force a cut away from the average. Reserve enough room on later pages.
  const suffixStarts = [length];
  while (suffixStarts.length < count) {
    const end = suffixStarts.at(-1);
    if (!end) return fullPages;
    const available = fittingLength(end, end, true);
    if (!available) return fullPages;
    suffixStarts.push(end - available);
  }
  const pages = [];
  let start = 0;
  for (let left = count; left > 1; left--) {
    const earliest = Math.max(start + 1, suffixStarts[left - 1]);
    const target = Math.max(earliest, start + Math.ceil((length - start) / left));
    const end = start + fittingLength(start, target - start);
    if (end < earliest) return fullPages;
    pages.push(slice(start, end));
    start = end;
  }
  pages.push(slice(start, length));
  return pages.every(fits) ? pages : fullPages;
}

export function measureDialoguePages(line, advance, text) {
  if (!text) return [text];
  const view = line.ownerDocument.defaultView;
  const layout = view.getComputedStyle(advance);
  const width = parseFloat(view.getComputedStyle(line).width);
  const box = advance.getBoundingClientRect();
  const scaleY = box.height / parseFloat(layout.height);
  // The probe lives in the same scaled box. Its width and padding are local CSS values.
  const available = (box.bottom - line.getBoundingClientRect().top) / scaleY -
    parseFloat(layout.paddingBottom) - parseFloat(layout.borderBottomWidth);
  if (!(width > 0 && Number.isFinite(available) && available > 0 && scaleY > 0)) return [text];

  const probe = line.cloneNode(false);
  probe.removeAttribute('id');
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: `${width}px`, top: '0', left: '0' });
  advance.append(probe);
  try {
    return fitDialoguePages(text, candidate => {
      probe.textContent = candidate;
      return probe.getBoundingClientRect().height / scaleY <= available + .1;
    });
  } finally {
    probe.remove();
  }
}
