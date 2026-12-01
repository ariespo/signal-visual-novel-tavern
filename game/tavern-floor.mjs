const hiddenMarkup = /<!--[\s\S]*?(?:-->|$)|<(UpdateVariable|think|thinking|analysis)(?=[\s/>])[^<>]*?(?:\/>|>[\s\S]*?(?:<\/\1\s*>|$))/gi;
const vnPlayStart = /<VNPlay(?=[\s>])/i;
const vnPlayBlock = /<VNPlay(?=[\s>])(?:[^<>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/VNPlay\s*>/i;

function floorText(message) {
  const visibleText = message.replace(hiddenMarkup, '');
  const body = vnPlayStart.test(visibleText) ? vnPlayBlock.exec(visibleText)?.[1] ?? '' : visibleText;
  return body.split(/\r\n?|\n/)
    .map(line => line.trim())
    .filter(line => /^(?![#>`|~])[^<>|]+\|\s*\S/u.test(line))
    .join('\n');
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
