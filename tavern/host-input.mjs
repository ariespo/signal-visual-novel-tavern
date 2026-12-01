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

export function createHostInput({ getChatId, getTextarea, isHostBusy, onBusy, append, getGenerate, getLastMessageId, waitForReply }) {
  let revision = 0;
  let pending = false;
  let disposed = false;
  let lastBusy = false;

  function isBusy() {
    return pending || isHostBusy();
  }

  function refreshBusy(force = false) {
    if (disposed) return;
    const busy = isBusy();
    if (force || busy !== lastBusy) onBusy(busy);
    lastBusy = busy;
  }

  async function send(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw new Error('请输入要发送的内容。');
    const chatId = getChatId();
    if (disposed || chatId == null) throw new Error('当前酒馆聊天不可用。');
    if (isBusy()) throw new Error('正在等待酒馆回复。');
    const generate = getGenerate();
    if (!append || !generate) throw new Error('酒馆未开启游戏消息发送接口。');

    const originalRevision = revision;
    const sameChat = () => revision === originalRevision && getChatId() === chatId;
    const afterMessageId = getLastMessageId?.();
    pending = true;
    refreshBusy();
    try {
      await append(text);
      if (disposed || !sameChat()) return { accepted: true, warning: '消息已写入原来的聊天。' };
      const startGeneration = !isHostBusy();
      if (!startGeneration && !waitForReply) return { accepted: true, warning: '消息已写入酒馆。请等待当前回复。' };
      const textarea = startGeneration ? getTextarea() : null;
      const restoreDraft = holdNativeDraft(textarea);
      // Standard generation reads and clears the native composer, even for a pre-inserted message.
      try {
        if (startGeneration) await generate();
        if (waitForReply && !await waitForReply({ afterMessageId, active: () => !disposed && sameChat() })) {
          return { accepted: true, warning: '消息已写入酒馆。暂未收到可播放的新回复。' };
        }
        return { accepted: true };
      } catch {
        return { accepted: true, warning: '消息已写入酒馆。可返回聊天重试生成。' };
      } finally {
        restoreDraft(sameChat() && getTextarea() === textarea);
      }
    } finally {
      pending = false;
      refreshBusy();
    }
  }

  return {
    isBusy,
    refreshBusy,
    send,
    chatChanged() { revision++; refreshBusy(); },
    dispose() { disposed = true; },
  };
}
