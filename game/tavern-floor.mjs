import { floorOptions } from './floor-resources.mjs';
import { compileFloorScript } from './floor-script.mjs';

const hiddenMarkup = /<!--[\s\S]*?(?:-->|$)|<(UpdateVariable|think|thinking|analysis)(?=[\s/>])[^<>]*?(?:\/>|>[\s\S]*?(?:<\/\1\s*>|$))/gi;
const vnPlayStart = /<VNPlay(?=[\s>])/i;
const vnPlayBlock = /<VNPlay(?=[\s>])(?:[^<>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/VNPlay\s*>/i;
const openingFloorFence = /^`{3,}(?:text|txt|plaintext)?[ \t]*\r?\n[ \t]*/iu;
const playbackOptions = floorOptions({ characters: new Map() });
const plainFloorNames = new Set([
  '场景', '音乐', '旁白', '选项', '冈部伦太郎', '岡部倫太郎', '冈伦', 'オカリン',
  ...playbackOptions.roles.keys(),
].map(name => name.toLowerCase()));

function floorText(message, requireFloorStart = false) {
  const visibleText = message.replace(hiddenMarkup, '');
  if (requireFloorStart) {
    const start = visibleText.trimStart().replace(openingFloorFence, '');
    const speaker = /^([^|\r\n]+)\|/u.exec(start)?.[1].trimEnd().toLowerCase();
    if (!plainFloorNames.has(speaker) && vnPlayStart.exec(start)?.index !== 0) return '';
  }
  const body = vnPlayStart.test(visibleText) ? vnPlayBlock.exec(visibleText)?.[1] ?? '' : visibleText;
  return body.split(/\r\n?|\n/)
    .map(line => line.trim())
    .filter(line => /^(?![#>`|~])[^<>|]+\|\s*\S/u.test(line))
    .join('\n');
}

export function compileTavernFloor(message) {
  if (typeof message !== 'string') return null;
  const text = floorText(message, true);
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
    if (floor) latest = { messageId, text: floor.text };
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
