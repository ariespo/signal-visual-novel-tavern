function easingAt(curve, fraction) {
  if (!curve) return fraction;
  const { x, y } = curve;
  let end = 1;
  while (end < x.length - 1 && x[end] < fraction) end++;
  const length = x[end] - x[end - 1];
  if (length <= 0) return fraction;
  return y[end - 1] + (y[end] - y[end - 1]) * (fraction - x[end - 1]) / length;
}

function atTime(keys, frame, curves) {
  let i = keys.length - 1;
  while (i >= 0 && keys[i].at > frame) i--;
  const key = keys[i];
  if (!key?.show) return null;
  const after = keys[i + 1];
  if (!key.tween || !after?.show || after.at <= key.at) return key;
  const fraction = easingAt(curves[key.curve], (frame - key.at) / (after.at - key.at));
  const blend = (name) => key[name] + (after[name] - key[name]) * fraction;
  return {
    ...key, x: blend('x'), y: blend('y'), sx: blend('sx'), sy: blend('sy'), alpha: blend('alpha'),
  };
}

export function atlasFrame(timeline, frame) {
  const drawn = [];
  for (const layer of timeline.layers) {
    let x = 0, y = 0, sx = 1, sy = 1, alpha = 1;
    for (const path of layer) {
      const key = atTime(path, frame, timeline.curves);
      if (!key) break;
      x += key.x * sx;
      y += key.y * sy;
      sx *= key.sx;
      sy *= key.sy;
      alpha *= key.alpha;
      if (key.sprite && alpha > 0) drawn.push({ sprite: key.sprite, x, y, sx, sy, alpha, blend: key.blend });
    }
  }
  return drawn;
}

export function timelineCanvas(timeline, { loop = false, onEnd } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = timeline.width;
  canvas.height = timeline.height;
  const context = canvas.getContext('2d');
  const sprites = new Map();
  for (const [id, sprite] of Object.entries(timeline.sprites)) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = sprite.src;
    sprites.set(id, { image, origin: sprite.origin });
  }

  Promise.all([...sprites.values()].map(({ image }) => image.decode())).then(() => {
    if (!canvas.isConnected) return;
    let start;
    const tick = (now) => {
      if (!canvas.isConnected) return;
      start ??= now;
      const index = (now - start) * timeline.fps / 1000;
      const frame = loop ? index % timeline.duration : Math.min(timeline.duration - 1, index);
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const draw of atlasFrame(timeline, frame)) {
        const sprite = sprites.get(draw.sprite);
        if (!sprite) continue;
        const [left, top] = sprite.origin;
        context.globalAlpha = Math.min(1, Math.max(0, draw.alpha));
        context.globalCompositeOperation = draw.blend === 'add' ? 'lighter' : 'source-over';
        context.drawImage(
          sprite.image, canvas.width / 2 + draw.x - left * draw.sx,
          canvas.height / 2 + draw.y - top * draw.sy,
          sprite.image.naturalWidth * draw.sx, sprite.image.naturalHeight * draw.sy,
        );
      }
      canvas.dataset.frame = Math.floor(frame);
      if (loop || index < timeline.duration - 1) requestAnimationFrame(tick);
      else onEnd?.(canvas);
    };
    requestAnimationFrame(tick);
  }).catch(() => {});
  return canvas;
}
