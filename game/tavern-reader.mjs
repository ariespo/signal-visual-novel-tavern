import { createTavernReadingPages } from './tavern-reader-data.mjs';

export function createTavernReader(dialog) {
  const floor = dialog.querySelector('#reader-floor');
  const lines = dialog.querySelector('#reader-lines');
  const previous = dialog.querySelector('#reader-prev');
  const next = dialog.querySelector('#reader-next');
  const empty = dialog.querySelector('#reader-empty');
  const pageNumber = dialog.querySelector('#reader-page');
  const close = dialog.querySelector('#reader-close');
  let pages = [];
  let index = 0;

  function showPage(position) {
    index = position;
    const page = pages[index];
    const paragraphs = (page?.lines ?? []).map(({ speaker, text }) => {
      const paragraph = document.createElement('p');
      if (speaker) {
        const byline = document.createElement('strong');
        byline.textContent = speaker;
        paragraph.append(byline);
      }
      paragraph.append(text);
      return paragraph;
    });
    lines.replaceChildren(...paragraphs);
    lines.scrollTop = 0;
    lines.hidden = !page;
    empty.hidden = Boolean(page);
    floor.disabled = !page;
    if (page) floor.value = String(page.messageId);
    previous.disabled = index <= 0;
    next.disabled = index >= pages.length - 1;
    pageNumber.textContent = page ? `第 ${index + 1} 页 / 共 ${pages.length} 页` : '';
  }

  function turnPage(direction) {
    const current = direction < 0 ? previous : next;
    if (current.disabled) return;
    const restoreFocus = document.activeElement === current;
    showPage(index + direction);
    if (restoreFocus && current.disabled) (direction < 0 ? next : previous).focus();
  }

  previous.addEventListener('click', () => turnPage(-1));
  next.addEventListener('click', () => turnPage(1));
  floor.addEventListener('change', () => showPage(floor.selectedIndex));
  dialog.addEventListener('keydown', event => {
    if (event.target === floor || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turnPage(event.key === 'ArrowLeft' ? -1 : 1);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    pages = [];
    floor.replaceChildren();
    lines.replaceChildren();
  });

  return {
    dialog,
    render(entries, currentMessageId) {
      pages = createTavernReadingPages(entries);
      floor.replaceChildren(...pages.map(({ messageId }) => new Option(`第 ${messageId} 层`, String(messageId))));
      const initial = currentMessageId === undefined
        ? 0
        : Math.max(0, pages.findLastIndex(page => page.messageId <= currentMessageId));
      showPage(initial);
    },
    focus() {
      (pages.length ? lines : close).focus();
    },
  };
}
