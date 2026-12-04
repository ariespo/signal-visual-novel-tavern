export function mountSourceDialogueHud({ dialogue, line, marker, advance }) {
  dialogue.dataset.sourceDialogue = '';

  // message.nut positions the wait motion at the current render cursor.
  function positionWaitMarker() {
    if (!line?.textContent || !advance || !marker || dialogue.dataset.sourceWaiting !== 'true') return;

    const tail = line.lastChild;
    if (tail?.nodeType !== Node.TEXT_NODE || !tail.length) return;
    const cursor = line.ownerDocument.createRange();
    cursor.setStart(tail, tail.length);
    cursor.collapse(true);
    let end = cursor.getClientRects()[0];
    if (!end?.height) {
      const lastCharacter = Array.from(tail.textContent).at(-1);
      cursor.setStart(tail, tail.length - lastCharacter.length);
      end = cursor.getClientRects()[0];
    }
    const origin = advance.getBoundingClientRect();
    if (!end?.height || !origin.width) return;

    const scale = origin.width / 1920;
    const lineHeight = parseFloat(line.ownerDocument.defaultView.getComputedStyle(line).lineHeight);
    const lineTop = end.top - (lineHeight - end.height) / 2;
    marker.style.setProperty('--source-wait-x', `${end.right - origin.left + 5 * scale}px`);
    marker.style.setProperty('--source-wait-y', `${lineTop - origin.top + 38 * scale}px`);
  }

  if (line && marker && advance) {
    const view = line.ownerDocument.defaultView;
    const resizeObserver = new view.ResizeObserver(positionWaitMarker);
    resizeObserver.observe(advance);
    resizeObserver.observe(line);
    line.ownerDocument.fonts?.addEventListener('loadingdone', positionWaitMarker);
  }

  return {
    update({ speaker, waiting = false, ending = false, visible = true, instant = false }) {
      const { dataset } = dialogue;
      dataset.sourceInstant = String(instant || dataset.sourceVisible === undefined);
      dataset.sourceVisible = String(visible);
      dataset.sourceSpeaker = String(Boolean(speaker));
      dataset.sourceWaiting = String(visible && waiting && !ending);
      dataset.sourceEnding = String(ending);
      dialogue.inert = !visible;
      positionWaitMarker();
    },
  };
}
