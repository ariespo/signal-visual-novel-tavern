import { compileTavernFloor } from '../game/tavern-floor.mjs';

const assistantFilter = { role: 'assistant', hide_state: 'unhidden' };

function isPlayableAssistantFloor(record) {
  return record?.role === 'assistant' && !record.is_hidden &&
    Number.isSafeInteger(record.message_id) && record.message_id >= 0 &&
    Boolean(compileTavernFloor(record.message));
}

export function createHostArchive({ getChatId, getLastMessageId, getChatMessages, isBusy, runSlash }) {
  let branching = false;

  function getLatestMessageId() {
    try {
      const id = getLastMessageId();
      return Number.isSafeInteger(id) && id >= 0 ? id : -1;
    } catch {
      return -1;
    }
  }

  function getArchive() {
    const chatId = getChatId();
    const latestMessageId = getLatestMessageId();
    let entries = [];
    if (chatId && latestMessageId >= 0) {
      try {
        entries = getChatMessages(latestMessageId === 0 ? 0 : `0-${latestMessageId}`, assistantFilter)
          .filter(record => isPlayableAssistantFloor(record) && record.message_id <= latestMessageId)
          .map(record => ({ messageId: record.message_id, text: record.message }))
          .sort((a, b) => a.messageId - b.messageId);
      } catch {
        // The chat can be temporarily empty while switching sessions.
      }
    }
    return { chatId, latestMessageId, entries };
  }

  async function branch(expectedChatId, messageId, expectedText) {
    if (branching) throw new Error('正在创建时间线分支。');
    if (isBusy()) throw new Error('请等待酒馆回复后再读取游戏。');
    if (!expectedChatId || getChatId() !== expectedChatId) throw new Error('当前酒馆聊天已切换。');
    const latest = getLatestMessageId();
    if (!Number.isSafeInteger(messageId) || messageId < 0 || messageId > latest) throw new Error('所选楼层无效。');
    const selected = getChatMessages(messageId, assistantFilter)
      .find(record => record?.message_id === messageId && isPlayableAssistantFloor(record));
    if (!selected || (expectedText !== undefined && selected.message !== expectedText)) {
      throw new Error('所选 AI 楼层已变化，请重新打开档案。');
    }

    branching = true;
    try {
      // The native command clones through this ID and awaits opening the branch.
      const newChatId = await runSlash(`/branch-create ${messageId}`);
      if (typeof newChatId !== 'string' || !newChatId || newChatId === expectedChatId ||
          getChatId() !== newChatId || getLatestMessageId() !== messageId) {
        throw new Error('酒馆未能打开所选楼层的时间线分支。');
      }
      return { newChatId };
    } finally {
      branching = false;
    }
  }

  return { getArchive, getLatestMessageId, branch, isBranching: () => branching };
}
