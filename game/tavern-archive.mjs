import { compileFloorScript } from './floor-script.mjs';
import { floorOptions } from './floor-resources.mjs';
import { artwork } from './native-page-shell.mjs';
import { nativeArtwork } from './native-page-source.mjs';
import { findPlayableTavernFloor } from './tavern-floor.mjs';
import { focusSourceGroup } from './title-ui.mjs';

const previewOptions = floorOptions({ characters: new Map() });

export function describeArchiveEntry({ messageId, text }) {
  const floor = findPlayableTavernFloor([{ message_id: messageId, role: 'assistant', message: text }]);
  const first = floor && compileFloorScript(floor.text, previewOptions).graph['floor-1'];
  if (!first) return '这条楼层没有可播放的演出文本。';
  const label = first.text || first.replyOptions?.[0] || '';
  return first.speaker ? `${first.speaker}：${label}` : label;
}

export function createTavernArchive({ onSelect }) {
  const dialog = document.getElementById('tavern-archive-dialog');
  const status = document.getElementById('tavern-archive-status');
  const list = document.getElementById('tavern-archive-list');
  const close = dialog.querySelector('button[type="submit"]');
  dialog.prepend(artwork(nativeArtwork.archive.load[0].src, 'tavern-archive-art'));
  focusSourceGroup(list, { vertical: true });

  let busy = false;
  let error = '';
  let rows = [];

  function sync() {
    dialog.setAttribute('aria-busy', String(busy));
    close.disabled = busy;
    for (const row of rows) row.disabled = busy;
    const text = busy ? '正在创建时间线分支…' : error || (rows.length ? '' : '当前聊天没有可用的 AI 消息楼层。');
    status.textContent = text;
    status.hidden = !text;
  }

  dialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
  });

  return {
    dialog,
    render({ chatId, latestMessageId, entries = [] } = {}) {
      const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.messageId : undefined;
      const incoming = [];
      rows = entries.map(entry => {
        const item = document.createElement('li');
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'tavern-archive-slot';
        row.dataset.messageId = String(entry.messageId);
        const title = document.createElement('strong');
        title.textContent = `第 ${entry.messageId} 层`;
        const excerpt = document.createElement('span');
        excerpt.className = 'tavern-archive-excerpt';
        excerpt.textContent = describeArchiveEntry(entry);
        row.append(title, excerpt);
        row.addEventListener('click', () => onSelect({ ...entry, chatId, latestMessageId }));
        item.append(row);
        incoming.push(item);
        return row;
      });
      error = '';
      list.replaceChildren(...incoming);
      sync();
      if (focusedId !== undefined && !busy) rows.find(row => row.dataset.messageId === focusedId)?.focus();
    },
    setBusy(value) {
      busy = value;
      sync();
    },
    setError(message) {
      error = message;
      sync();
    },
  };
}
