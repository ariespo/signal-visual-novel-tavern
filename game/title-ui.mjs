import { sourceButtonArt } from './source-button-art.mjs';

function canFocus(button) {
  return !button.disabled && !button.hidden && button.getClientRects().length > 0;
}

export function focusSourceGroup(group, { selector = 'button', vertical = false } = {}) {
  group.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Enter' && event.target.matches?.(selector) && canFocus(event.target)) {
      event.preventDefault();
      if (!event.repeat) event.target.click();
      return;
    }
    const back = vertical ? 'ArrowUp' : 'ArrowLeft';
    const next = vertical ? 'ArrowDown' : 'ArrowRight';
    const direction = event.key === back ? -1 : event.key === next ? 1 : 0;
    if (!direction) return;
    const buttons = [...group.querySelectorAll(selector)].filter(canFocus);
    const index = buttons.indexOf(event.target);
    if (index < 0 || buttons.length < 2) return;
    event.preventDefault();
    buttons[(index + direction + buttons.length) % buttons.length].focus();
  });
}

export function initTitleNavigation(menu) {
  focusSourceGroup(menu);
}

export function setTitleButtonLabel(button, label) {
  if (button.getAttribute('aria-label') === label) return;
  button.setAttribute('aria-label', label);
  const skin = button.querySelector('.source-button-skin');
  if (skin) {
    skin.querySelector('.source-localized-label').textContent = label;
    skin.querySelector('.source-localized-sweep').dataset.label = label;
  } else {
    button.textContent = label;
  }
}

function image(source, className) {
  const sprite = new Image();
  sprite.crossOrigin = 'anonymous';
  sprite.className = className;
  sprite.alt = '';
  sprite.draggable = false;
  sprite.src = source;
  return sprite;
}

function renderButtonMotion(button) {
  let mouse = false;
  const root = button.ownerDocument;
  let focused = false;
  let pressed = false;
  const update = () => {
    const prior = button.dataset.sourceMotion;
    const inputMode = root.documentElement.dataset.sourceInput;
    const selected = inputMode === 'pointer' ? mouse : focused;
    const next = pressed ? 'press' : selected ? 'over'
      : prior === 'over' || prior === 'press' ? 'out' : prior ?? 'idle';
    if (next !== prior) button.dataset.sourceMotion = next;
  };
  button.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    mouse = true;
    update();
  });
  button.addEventListener('pointerleave', () => {
    mouse = pressed = false;
    update();
  });
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    pressed = true;
    update();
  });
  const release = () => {
    pressed = false;
    update();
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('focus', () => {
    focused = true;
    update();
  });
  button.addEventListener('blur', () => {
    focused = pressed = false;
    update();
  });
  button.addEventListener('keydown', event => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    pressed = true;
    update();
  });
  button.addEventListener('keyup', event => {
    if (event.key === ' ' || event.key === 'Enter') release();
  });
  button.dataset.sourceMotion = 'idle';
  root.addEventListener('sourceinputchange', update);
}

export function mountWipeButton(button, { confirmation = false, textImage } = {}) {
  const layout = sourceButtonArt[confirmation ? 'confirmation' : button.id];
  if (!layout) return null;
  const [width, height, x, y] = layout.frame;
  const [normalWidth, normalHeight, normalX, normalY] = layout.normal ?? layout.frame;
  const label = button.getAttribute('aria-label') || button.textContent.trim();
  button.setAttribute('aria-label', label);
  const skin = document.createElement('span');
  skin.className = 'source-button-skin';
  skin.setAttribute('aria-hidden', 'true');
  skin.style.aspectRatio = normalWidth + '/' + normalHeight;
  const selected = document.createElement('span');
  selected.className = 'source-button-wipe';
  selected.style.setProperty('--wipe-frames-in', layout.enter);
  selected.style.setProperty('--wipe-frames-out', layout.exit);
  selected.style.setProperty('--wipe-enter-end', layout.enter / 14 * 100 + '%');
  selected.style.setProperty('--wipe-in-time', layout.enter / .06 + 'ms');
  selected.style.setProperty('--wipe-out-time', layout.exit / .06 + 'ms');
  if (confirmation) {
    Object.assign(selected.style, {
      left: (normalX - x) / normalWidth * 100 + '%',
      top: (normalY - y) / normalHeight * 100 + '%',
      width: width / normalWidth * 100 + '%',
      height: height / normalHeight * 100 + '%',
      backgroundImage: 'var(--vn-page-dialog-choice-wipe-png, none)',
    });
    skin.append(selected, image(textImage, 'source-confirm-label'));
  } else {
    // The menu's original sprite sheets contain English letterforms.
    const normal = document.createElement('span');
    normal.className = 'source-localized-label';
    normal.textContent = label;
    selected.classList.add('source-localized-label', 'source-localized-sweep');
    selected.dataset.label = label;
    skin.append(normal, selected);
  }
  button.classList.add('source-wipe-button');
  button.replaceChildren(skin);
  renderButtonMotion(button);
  return { width: normalWidth, height: normalHeight, originX: normalX, originY: normalY };
}
