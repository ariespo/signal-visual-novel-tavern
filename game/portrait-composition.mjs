const legacyFrameRate = 15;
const maxPlaybackDelay = 5000;

function isCompactMotion(entry) {
  return entry.detail === 'motion' || entry.detail === 'tight-motion' || entry.detail === 'sharp-motion';
}

function frameRate(entry) {
  return entry.frameRate ?? legacyFrameRate;
}

export function portraitFrameIndex(entry, elapsedMs) {
  const frame = Math.max(0, Math.floor(elapsedMs * frameRate(entry) / 1000));
  const { loopStartFrame, loopEndFrame } = entry;
  if (frame >= loopEndFrame) {
    return loopStartFrame + (frame - loopStartFrame) % (loopEndFrame - loopStartFrame);
  }
  return Math.min(entry.frames.length - 1, frame);
}

export function nextPortraitFrame(entry, index) {
  if (index === null) return 0;
  const next = index + 1;
  if (next === entry.loopEndFrame) return entry.loopStartFrame;
  return next < entry.frames.length ? next : null;
}

export function portraitPageWindow(entry, index, pixelBudget, maxPages = 4) {
  const pages = new Set();
  // Keep the current and next compact page even when several actors split the soft budget.
  const minimum = isCompactMotion(entry) ? 2 : 1;
  let pixels = 0;
  for (let remaining = entry.frames.length; index !== null && remaining--; index = nextPortraitFrame(entry, index)) {
    const page = entry.frames[index].page ?? 0;
    if (pages.has(page)) continue;
    const tile = entry.pages[page];
    pixels += tile.atlasWidth * tile.atlasHeight;
    if (pages.size >= minimum && pixels > pixelBudget) break;
    pages.add(page);
    if (pages.size === Math.min(entry.pages.length, maxPages)) break;
  }
  return pages;
}

export function advancePortraitPlayback(entry, playback, now, readiness, readyFrame) {
  let next = nextPortraitFrame(entry, playback.index);
  if (playback.due !== null && now + 0.25 < playback.due) return 'hold';
  if (next === null || readiness === 'failed') return 'finished';
  if (readiness !== 'ready') playback.stalledAt ??= now;
  const waitingMs = playback.stalledAt === null ? 0 : now - playback.stalledAt;
  const delayedMs = (playback.delayedMs ?? 0) + waitingMs;
  if (delayedMs >= maxPlaybackDelay) return 'finished';
  if (readiness !== 'ready') return 'hold';
  const interval = 1000 / frameRate(entry);
  const due = playback.due ?? now;
  let steps = 1;
  if (readyFrame && isCompactMotion(entry) && now - due >= interval * 2) {
    // A long delay can lose one overdue sample. Keep later samples visible.
    const candidate = nextPortraitFrame(entry, next);
    if (candidate !== null && readyFrame(candidate)) {
      next = candidate;
      steps = 2;
    }
  }
  playback.index = next;
  playback.due = Math.max(due + interval * steps, now + interval / 2);
  playback.stalledAt = null;
  playback.delayedMs = delayedMs;
  return 'advanced';
}

export function portraitMouth(frame, requested, eyes = 'open') {
  if (eyes === 'closed') {
    if (frame.blink?.[requested]) return requested;
    if (frame.blink?.[0]) return 0;
  }
  return frame.mouth[requested] ? requested : 0;
}

export function paintPortrait(context, image, frame, mouth, eyes = 'open', previous) {
  if (previous?.frame) {
    const [,, width, height, x, y] = previous.frame.body;
    const patch = portraitPatch(previous.frame, previous.mouth, previous.eyes);
    if (patch) {
      const [,, patchWidth, patchHeight, patchX, patchY] = patch;
      const left = Math.min(x, patchX), top = Math.min(y, patchY);
      const right = Math.max(x + width, patchX + patchWidth);
      const bottom = Math.max(y + height, patchY + patchHeight);
      context.clearRect(left, top, right - left, bottom - top);
    } else {
      context.clearRect(x, y, width, height);
    }
  } else {
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  }
  const [sx, sy, width, height, dx, dy] = frame.body;
  context.drawImage(image, sx, sy, width, height, dx, dy, width, height);
  drawPortraitPatch(context, image, portraitPatch(frame, mouth, eyes));
}

function portraitPatch(frame, mouth, eyes) {
  return (eyes === 'closed' && (frame.blink?.[mouth] ?? frame.blink?.[0])) || frame.mouth[mouth];
}

function drawPortraitPatch(context, image, patch) {
  if (!patch) return;
  const [patchX, patchY, patchWidth, patchHeight, destX, destY] = patch;
  context.clearRect(destX, destY, patchWidth, patchHeight);
  context.drawImage(image, patchX, patchY, patchWidth, patchHeight, destX, destY, patchWidth, patchHeight);
}

export function updatePortraitFace(context, image, frame, priorMouth, priorEyes, mouth, eyes) {
  const previous = portraitPatch(frame, priorMouth, priorEyes);
  const patch = portraitPatch(frame, mouth, eyes);
  if (previous === patch) return;

  if (previous) {
    const [,, pw, ph, px, py] = previous;
    context.clearRect(px, py, pw, ph);
    const [sx, sy, bw, bh, bx, by] = frame.body;
    const x = Math.max(bx, px), y = Math.max(by, py);
    const width = Math.min(bx + bw, px + pw) - x;
    const height = Math.min(by + bh, py + ph) - y;
    if (width > 0 && height > 0) context.drawImage(image, sx + x - bx, sy + y - by, width, height, x, y, width, height);
  }
  drawPortraitPatch(context, image, patch);
}

export function voiceAperture(shape) {
  return shape >= 4 ? 2 : shape > 0 ? 1 : 0;
}
