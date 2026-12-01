const performanceFrameRate = 15;

export function portraitFrameIndex(entry, elapsedMs) {
  const frame = Math.max(0, Math.floor(elapsedMs * performanceFrameRate / 1000));
  const { loopStartFrame, loopEndFrame } = entry;
  if (frame >= loopEndFrame) {
    return loopStartFrame + (frame - loopStartFrame) % (loopEndFrame - loopStartFrame);
  }
  return Math.min(entry.frames.length - 1, frame);
}

export function portraitMouth(frame, requested, eyes = 'open') {
  if (eyes === 'closed') {
    if (frame.blink?.[requested]) return requested;
    if (frame.blink?.[0]) return 0;
  }
  return frame.mouth[requested] ? requested : 0;
}

export function paintPortrait(context, image, frame, mouth, eyes = 'open') {
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  const [sx, sy, width, height, dx, dy] = frame.body;
  context.drawImage(image, sx, sy, width, height, dx, dy, width, height);
  const closed = eyes === 'closed' && (frame.blink?.[mouth] ?? frame.blink?.[0]);
  const patch = closed || frame.mouth[mouth];
  if (!patch) return;
  const [patchX, patchY, patchWidth, patchHeight, destX, destY] = patch;
  context.clearRect(destX, destY, patchWidth, patchHeight);
  context.drawImage(image, patchX, patchY, patchWidth, patchHeight, destX, destY, patchWidth, patchHeight);
}

export function voiceAperture(shape) {
  return shape >= 4 ? 2 : shape > 0 ? 1 : 0;
}
