import { compileTavernFloor } from './tavern-floor.mjs';

export function createTavernReadingPages(entries = []) {
  const pages = [];
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry?.messageId) || entry.messageId < 0) continue;
    const floor = compileTavernFloor(entry.text);
    if (!floor) continue;
    const lines = Object.values(floor.graph)
      .filter(node => node.text)
      .map(node => ({ speaker: node.speaker ?? '', text: node.text }));
    if (lines.length) pages.push({ messageId: entry.messageId, lines });
  }
  return pages.sort((first, second) => first.messageId - second.messageId);
}
