function holdNativeDraft(textarea) {
  if (!textarea) return () => {};
  const value = textarea.value;
  const readOnly = textarea.readOnly;
  const selection = [textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection];
  let changed = false;
  const noteEdit = event => { if (event.isTrusted || textarea.value) changed = true; };
  textarea.readOnly = true;
  textarea.value = '';
  textarea.addEventListener('input', noteEdit);
  return sameChat => {
    textarea.removeEventListener('input', noteEdit);
    textarea.readOnly = readOnly;
    if (!value || !sameChat || changed || textarea.value) return;
    textarea.value = value;
    textarea.setSelectionRange(...selection);
    const { Event } = textarea.ownerDocument.defaultView;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };
}

const changedConversation = '当前聊天或相关楼层已改变，无法继续处理这次回复。';
const submissionKey = 'signal_vn_submission';

function newToken() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)),
    value => value.toString(16).padStart(8, '0')).join('');
}

function tailSignature(tail) {
  return JSON.stringify([tail.player?.message_id, tail.replies.map(row =>
    [row.message_id, row.message, row.name, row.is_hidden, row.extra?.gen_started, row.extra?.gen_finished])]);
}

export function createHostInput({
  getChatId, getTextarea, isHostBusy, onBusy, append, getGenerate,
  getLastMessageId, getChatMessages, remove, waitForReply,
}) {
  let revision = 0;
  let pending = false;
  let disposed = false;
  let lastBusy = false;
  let failure = null;

  function isBusy() {
    return pending || isHostBusy();
  }

  function refreshBusy(force = false) {
    if (disposed) return;
    const busy = isBusy();
    if (force || busy !== lastBusy) onBusy(busy);
    lastBusy = busy;
  }

  const stillInChat = request => !disposed && revision === request.revision && getChatId() === request.chatId;
  const detached = accepted => accepted
    ? { accepted: true, warning: '消息已写入原来的聊天。' }
    : { accepted: false };

  async function runPending(operation) {
    pending = true;
    refreshBusy();
    try {
      return await operation();
    } finally {
      pending = false;
      refreshBusy();
    }
  }

  function readTail(request) {
    if (!stillInChat(request)) return null;
    try {
      const last = getLastMessageId();
      const first = request.baseline + 1;
      if (!Number.isSafeInteger(last) || last < request.baseline) return null;
      if (last < first) return { player: null, replies: [] };
      const rows = getChatMessages(first === last ? first : `${first}-${last}`);
      if (!Array.isArray(rows) || rows.length !== last - first + 1 ||
          !rows.every((row, index) => row?.message_id === first + index && typeof row.message === 'string')) return null;
      const [player, ...replies] = rows;
      const owner = player.extra?.[submissionKey] ?? player.data?.[submissionKey];
      if (player.role !== 'user' || owner !== request.submissionId || player.message !== request.text ||
          replies.some(row => row.role !== 'assistant')) return null;
      return { player, replies };
    } catch {
      return null;
    }
  }

  function recordFailure(request, accepted) {
    if (!stillInChat(request)) return detached(accepted);
    const tail = request.appendAttempted ? readTail(request) : null;
    if (tail?.player) accepted = true;
    const failureId = newToken();
    failure = { failureId, request, signature: tail && tailSignature(tail) };
    return { failed: true, failureId, accepted };
  }

  function generationHandler() {
    const generate = getGenerate();
    if (!append || !generate || !getChatMessages) throw new Error('酒馆未开启游戏消息发送接口。');
    return generate;
  }

  async function submit(request, generate, playerAlreadyExists = false) {
    if (!playerAlreadyExists) {
      try {
        const baseline = getLastMessageId();
        if (!Number.isSafeInteger(baseline) || baseline < -1) throw new Error('无法确认本次发送前的楼层。');
        request.baseline = baseline;
        request.appendAttempted = true;
        await append(request.text, request.submissionId);
      } catch {
        return recordFailure(request, false);
      }
    }
    if (!stillInChat(request)) return detached(true);
    const tail = readTail(request);
    if (!tail?.player) return recordFailure(request, true);
    const startGeneration = !isHostBusy() && tail.replies.length === 0;
    const textarea = startGeneration ? getTextarea() : null;
    // Standard generation reads and clears the native composer, even for a pre-inserted message.
    const restoreDraft = holdNativeDraft(textarea);
    try {
      let generationFailed = false;
      if (startGeneration) {
        try { await generate(); } catch { generationFailed = true; }
      }
      if (!stillInChat(request)) return detached(true);
      if (waitForReply) {
        const completed = await waitForReply({
          afterMessageId: tail.player.message_id,
          active: () => stillInChat(request),
          readReplies: () => readTail(request)?.replies ?? [],
        });
        if (!stillInChat(request)) return detached(true);
        if (!completed) return recordFailure(request, true);
      } else if (generationFailed) {
        return recordFailure(request, true);
      }
      return { accepted: true };
    } catch {
      return recordFailure(request, true);
    } finally {
      restoreDraft(stillInChat(request) && getTextarea() === textarea);
    }
  }

  async function send(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw new Error('请输入要发送的内容。');
    const chatId = getChatId();
    if (disposed || chatId == null) throw new Error('当前酒馆聊天不可用。');
    if (isBusy()) throw new Error('正在等待酒馆回复。');
    if (failure) throw new Error('请先处理上一次失败的回复。');
    const request = { chatId, revision, text, draft: value, submissionId: newToken() };
    return runPending(async () => {
      let generate;
      try { generate = generationHandler(); } catch { return recordFailure(request, false); }
      return submit(request, generate);
    });
  }

  async function recover(failureId, action) {
    const previous = failure;
    if (!previous || failureId !== previous.failureId || !stillInChat(previous.request)) {
      throw new Error(changedConversation);
    }
    if (action !== 'retry' && action !== 'rollback') throw new Error('无法识别这次恢复操作。');
    if (isBusy()) throw new Error('正在等待酒馆回复。');
    const { request } = previous;
    const rollback = action === 'rollback';
    return runPending(async () => {
      const tail = request.appendAttempted ? readTail(request) : { player: null, replies: [] };
      if (!tail || (request.appendAttempted && tailSignature(tail) !== previous.signature)) {
        throw new Error(changedConversation);
      }
      const generate = rollback ? null : generationHandler();
      const ids = tail.replies.map(row => row.message_id).reverse();
      if (rollback && tail.player) ids.push(tail.player.message_id);
      if (ids.length) {
        if (!remove) throw new Error('酒馆未开启楼层删除接口。');
        if (!stillInChat(request) || isHostBusy()) throw new Error(changedConversation);
        const expected = tailSignature({ player: rollback ? null : tail.player, replies: [] });
        try {
          await remove(ids);
        } catch (error) {
          const updated = readTail(request);
          if (updated && tailSignature(updated) === expected) previous.signature = expected;
          throw error;
        }
        if (!stillInChat(request)) throw new Error(changedConversation);
        const updated = readTail(request);
        if (!updated || tailSignature(updated) !== expected) throw new Error('酒馆未确认楼层删除，请核对聊天后重试。');
      }
      if (!stillInChat(request)) throw new Error(changedConversation);
      failure = null;
      if (rollback) return { restored: true, text: request.draft };
      return submit(request, generate, Boolean(tail.player));
    });
  }

  return {
    isBusy,
    refreshBusy,
    send,
    recover,
    chatChanged() { revision++; failure = null; refreshBusy(); },
    dispose() { disposed = true; failure = null; },
  };
}
