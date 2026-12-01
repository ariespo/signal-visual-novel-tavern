import { floorOptions } from './floor-resources.mjs';
import { compileFloorScript } from './floor-script.mjs';

const floorMarkup = /<!--[\s\S]*?(?:-->|$)|<(\/?)(game|vnplay|think(?:ing)?(?:[_-][a-z0-9]+)*|analysis|UpdateVariable|bbs_start|bbs_end|options|summary|comment|StatusPlaceHolderImpl)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
const closingVnPlay = /^<\/vnplay\s*>$/i;
const playbackOptions = floorOptions({ characters: new Map() });

function lastClosedVnPlay(message) {
  let visible = '';
  let offset = 0;
  let hiddenTag;
  let hiddenDepth = 0;
  const openBlocks = [];
  let lastBlock;
  for (const match of message.matchAll(floorMarkup)) {
    const [tag, closing, name] = match;
    const label = name?.toLowerCase();
    if (!hiddenDepth) visible += message.slice(offset, match.index);
    offset = match.index + tag.length;
    if (!label || label === 'game' || tag.endsWith('/>')) continue;
    if (label === 'vnplay') {
      if (hiddenDepth) continue;
      if (!closing) openBlocks.push(visible.length);
      else if (closingVnPlay.test(tag) && openBlocks.length) {
        lastBlock = { start: openBlocks.pop(), end: visible.length };
      }
      continue;
    }
    // Treat metadata as opaque and match the outer tag even if its children are malformed.
    if (closing) {
      if (hiddenDepth && label === hiddenTag) hiddenDepth--;
    } else if (!hiddenDepth || label === hiddenTag) {
      hiddenTag = label;
      hiddenDepth++;
    }
  }
  return lastBlock ? visible.slice(lastBlock.start, lastBlock.end) : '';
}

function floorText(message) {
  const block = lastClosedVnPlay(message);
  // A hard break on the opening tag line marks a Markdown-formatted block.
  const markdownBreaks = /^[ \t]*\\[ \t]*(?:\r\n?|\n)/u.test(block);
  return block.split(/\r\n?|\n/)
    .map(line => {
      const text = line.trim();
      if (!markdownBreaks) return text;
      return text.replace(/\\+$/u, slashes => slashes.length % 2 ? slashes.slice(0, -1) : slashes).trimEnd();
    })
    .filter(line => /^(?![#>`|~])[^<>|]+\|\s*\S/u.test(line))
    .join('\n');
}

export function compileTavernFloor(message) {
  if (typeof message !== 'string') return null;
  const text = floorText(message);
  if (!text) return null;
  const { graph } = compileFloorScript(text, playbackOptions);
  return graph['floor-1'] ? { text, graph } : null;
}

export function findPlayableTavernFloor(source) {
  if (!Array.isArray(source)) return null;

  let latest = null;
  for (const reply of source) {
    if (reply?.role !== 'assistant' || reply.is_hidden) continue;
    const messageId = reply.message_id;
    if (!Number.isSafeInteger(messageId) || messageId < 0 || (latest && messageId <= latest.messageId)) continue;
    const floor = compileTavernFloor(reply.message);
    if (floor) latest = { messageId, text: floor.text, message: reply.message };
  }
  return latest;
}

export function isTavernFloor() {
  return typeof getCurrentMessageId === 'function' && typeof getChatMessages === 'function';
}

export function readTavernState(messageId) {
  if (!Number.isSafeInteger(messageId) || messageId < 0) return null;
  try {
    if (typeof Mvu !== 'undefined' && typeof Mvu?.getMvuData === 'function') {
      return Mvu.getMvuData({ type: 'message', message_id: messageId }) ?? null;
    }
  } catch {
    // MVU can still be initializing, or the current message can have no variables.
  }
  return null;
}

function populatedStatData(value) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length ? value : null;
}

export function readLatestTavernStatData() {
  try {
    if (typeof getSignalVnLatestStatData === 'function') {
      return populatedStatData(getSignalVnLatestStatData());
    }
    if (typeof getLastMessageId !== 'function' || typeof getChatMessages !== 'function') return null;
    const last = getLastMessageId();
    if (!Number.isSafeInteger(last) || last < 0) return null;

    for (let end = last; end >= 0; end -= 50) {
      const start = Math.max(0, end - 49);
      const range = start === end ? end : `${start}-${end}`;
      const floors = getChatMessages(range, { hide_state: 'unhidden' })
        .filter(floor => !floor?.is_hidden && (floor?.role === 'assistant' || floor?.role === 'user') &&
          Number.isSafeInteger(floor.message_id) && floor.message_id >= start && floor.message_id <= end)
        .sort((a, b) => b.message_id - a.message_id);
      for (const floor of floors) {
        const state = populatedStatData(floor.data?.stat_data) ??
          populatedStatData(readTavernState(floor.message_id)?.stat_data);
        if (state) return state;
      }
    }
  } catch {
    // Chat floors and their variables can be temporarily unavailable during a chat switch.
  }
  return null;
}

export function readTavernFloor() {
  if (!isTavernFloor()) return null;
  let messageId;
  let message;
  try {
    messageId = getCurrentMessageId();
    if (!Number.isSafeInteger(messageId) || messageId < 0) return null;
    // TavernHelper's default view contains the active swipe's raw message.
    message = getChatMessages(messageId)[0]?.message;
  } catch {
    return null;
  }
  if (typeof message !== 'string') return null;

  return { text: floorText(message), state: readTavernState(messageId), messageId };
}
