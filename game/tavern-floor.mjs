import { floorOptions } from './floor-resources.mjs';

const hiddenMarkup = /<!--[\s\S]*?(?:-->|$)|<(UpdateVariable|think|thinking|analysis)(?=[\s/>])[^<>]*?(?:\/>|>[\s\S]*?(?:<\/\1\s*>|$))/gi;
const vnPlayStart = /<VNPlay(?=[\s>])/i;
const vnPlayBlock = /<VNPlay(?=[\s>])(?:[^<>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/VNPlay\s*>/i;
const openingFloorFence = /^`{3,}(?:text|txt|plaintext)?[ \t]*\r?\n[ \t]*/iu;
const plainFloorNames = new Set([
  '场景', '音乐', '旁白', '选项', '冈部伦太郎', '岡部倫太郎', '冈伦', 'オカリン',
  ...floorOptions({ characters: new Map() }).roles.keys(),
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

export function findPlayableTavernFloor(source) {
  if (!Array.isArray(source)) return null;

  let latest = null;
  for (const reply of source) {
    if (reply?.role !== 'assistant' || reply.is_hidden || typeof reply.message !== 'string') continue;
    const messageId = reply.message_id;
    if (!Number.isSafeInteger(messageId) || messageId < 0 || (latest && messageId <= latest.messageId)) continue;
    const text = floorText(reply.message, true);
    if (text && text.split('\n').some(line => !/^(?:场景|音乐)\s*\|/u.test(line))) {
      latest = { messageId, text };
    }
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
