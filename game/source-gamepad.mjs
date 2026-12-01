const buttonKeys = [
  'Enter', 'Backspace', 'F3', 'F2', 'q', 'e', 'z', 'z', 'F4', '1', null, 'F8',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
];
const arrows = new Set(buttonKeys.slice(12));

export function gamepadKeys(pad) {
  if (pad?.mapping !== 'standard') return [];
  const keys = new Set(buttonKeys.filter((key, index) => key && pad.buttons[index]?.pressed));
  if (![...keys].some(key => arrows.has(key))) {
    for (let index = 0; index < 4; index += 2) {
      const [x, y] = pad.axes.slice(index, index + 2);
      const horizontal = Math.abs(x) >= Math.abs(y);
      const amount = horizontal ? x : y;
      if (Math.abs(amount) < .55 || !Number.isFinite(amount)) continue;
      const direction = horizontal ? (amount > 0 ? 'ArrowRight' : 'ArrowLeft')
        : (amount > 0 ? 'ArrowDown' : 'ArrowUp');
      keys.add(direction);
      break;
    }
  }
  return [...keys];
}

export function installSourceGamepad(send, surface = window) {
  let frame;
  const pending = new Map();

  function poll(now) {
    frame = undefined;
    const connected = [...(surface.navigator.getGamepads?.() ?? [])].filter(Boolean);
    const active = new Set(connected.flatMap(gamepadKeys));
    for (const key of pending.keys()) {
      if (!active.has(key)) {
        pending.delete(key);
        send(key, 'keyup');
      }
    }
    for (const key of active) {
      if (!pending.has(key)) {
        pending.set(key, now + 300);
        send(key, 'keydown');
      } else if (arrows.has(key) && now >= pending.get(key)) {
        pending.set(key, now + 100);
        send(key, 'keydown');
      }
    }
    if (connected.length) frame = surface.requestAnimationFrame(poll);
  }

  surface.addEventListener('gamepadconnected', () => {
    if (frame === undefined) frame = surface.requestAnimationFrame(poll);
  });
}
