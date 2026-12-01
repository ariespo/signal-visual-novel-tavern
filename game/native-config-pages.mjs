import { assetUrl } from './asset-url.mjs';
import { settings as settingsLayout, help as helpLayout } from './native-config-data.mjs';

function position(element, [left, top, width, height], canvas) {
  element.classList.add('native-config-positioned');
  element.style.left = `${left / canvas.width * 100}%`;
  element.style.top = `${top / canvas.height * 100}%`;
  element.style.width = `${width / canvas.width * 100}%`;
  element.style.height = `${height / canvas.height * 100}%`;
}

function artworkGroup(layers, layout) {
  const group = document.createElement('div');
  group.className = 'native-config-artwork';
  group.setAttribute('aria-hidden', 'true');
  for (const layer of layers) addImage(group, layer, layout);
  return group;
}

function addImage(parent, { src, bounds, opacity }, layout, className = '') {
  const image = document.createElement('img');
  image.crossOrigin = 'anonymous';
  image.className = className;
  image.src = src;
  image.alt = '';
  image.draggable = false;
  if (opacity !== undefined && opacity !== 1) image.style.opacity = opacity;
  position(image, bounds, layout);
  parent.append(image);
  return image;
}

const crop = (icon) => assetUrl(`/assets/local/page-config-0-${icon}.png`);

function inside(layer, [left, top, width, height]) {
  const [x, y, w, h] = layer.bounds;
  return { ...layer, bounds: [x - left, y - top, w, h], layout: { width, height } };
}

function addButtonImage(button, image, bounds, className) {
  const layer = inside(image, bounds);
  return addImage(button, layer, layer.layout, className);
}

function addFullscreenArtwork(button, { bounds, marker: [x, y], selected, normal }) {
  addButtonImage(button, normal, bounds, 'native-config-choice-normal');
  addButtonImage(button, selected, bounds, 'native-config-choice-selected');
  const gear = { src: crop('0051'), bounds: [960 + x - 22, 540 + y - 22, 44, 44] };
  addButtonImage(button, gear, bounds, 'native-config-choice-gear');
  const flash = addButtonImage(button, { ...gear, src: crop('0052') }, bounds, 'native-config-choice-flash');
  addButtonImage(button, { src: crop('0053'), bounds: [960 + x - 11, 540 + y - 8, 22, 16] }, bounds, 'native-config-choice-arrow');
  pressAnimation(button, flash, [{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], 10);
}

function pressAnimation(button, image, frames, duration) {
  let animation;
  button.addEventListener('click', () => {
    if (document.documentElement.dataset.reducedMotion === 'true' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    animation?.cancel();
    animation = image.animate(frames, duration * 1000 / 60);
  });
}

function pageAdditions({ fullscreen, message }, layout) {
  const group = document.createElement('div');
  if (message) {
    const status = document.createElement('p');
    status.className = 'native-config-page-message';
    status.textContent = message.text;
    position(status, message.bounds, layout);
    group.append(status);
  }
  if (fullscreen) {
    const status = document.createElement('p');
    status.className = 'native-config-page-message';
    status.setAttribute('role', 'status');
    position(status, [575, 929, 725, 62], layout);
    group.append(status);
    const buttons = fullscreen.map((choice) => {
      const { name, bounds, enabled } = choice;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'native-config-fullscreen';
      button.setAttribute('aria-label', name);
      button.disabled = !document.fullscreenEnabled;
      position(button, bounds, layout);
      addFullscreenArtwork(button, choice);
      button.addEventListener('click', async () => {
        status.textContent = '';
        try {
          if (enabled && !document.fullscreenElement) await document.documentElement.requestFullscreen();
          if (!enabled && document.fullscreenElement) await document.exitFullscreen();
        } catch {
          status.textContent = '浏览器未能切换全屏模式。';
        }
      });
      group.append(button);
      return { button, enabled };
    });
    function synchronizeFullscreen() {
      const current = Boolean(document.fullscreenElement);
      for (const { button, enabled } of buttons) button.setAttribute('aria-pressed', String(current === enabled));
    }
    document.addEventListener('fullscreenchange', synchronizeFullscreen);
    synchronizeFullscreen();
  }
  return group;
}

function addReset(surface, { reset, ...layout }) {
  if (!reset) return;
  const controls = [...surface.querySelectorAll('.setting input, .setting select')];
  const defaults = controls.map((control) => ({
    control,
    property: control.type === 'checkbox' ? 'checked' : 'value',
    value: control.type === 'checkbox' ? control.checked : control.value,
  }));
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'native-config-reset';
  button.setAttribute('aria-label', '恢复默认设置');
  position(button, reset.bounds, layout);
  const [left, top, width, height] = reset.bounds;
  const [, , flash] = reset.states.map((src, index) => addButtonImage(
    button, { src, bounds: [left, top, width, height] }, reset.bounds, `native-config-reset-${index}`,
  ));
  pressAnimation(button, flash, [{ opacity: 1 }, { opacity: 1, offset: 4 / 9 }, { opacity: 0 }], 9);
  button.addEventListener('click', () => {
    for (const { control, property, value } of defaults) control[property] = value;
    controls[0]?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  surface.append(button);
}

function textSpeedRange(select) {
  const input = document.createElement('input');
  const options = [...select.options];
  input.type = 'range';
  input.min = 0;
  input.max = options.length - 1;
  input.setAttribute('aria-label', '文字速度');
  input.className = 'native-config-text-speed';
  select.hidden = true;
  select.after(input);
  const synchronize = () => {
    input.value = String(Math.max(0, select.selectedIndex));
    input.setAttribute('aria-valuetext', options[input.value].label);
  };
  input.addEventListener('input', () => {
    select.selectedIndex = Number(input.value);
    select.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return { input, synchronize };
}

function decorateGauges(surface, layout) {
  const gauges = [];
  for (const selector of ['#music-volume', '#effect-volume', '#text-speed']) {
    const control = surface.querySelector(selector);
    if (!control) continue;
    const { input = control, synchronize } = selector === '#text-speed' ? textSpeedRange(control) : {};
    const label = control.closest('.setting');
    label.classList.add('native-config-gauge');
    const [, top] = layout.controls[`.setting:has(${selector})`];
    const row = addImage(surface, {
      src: crop('0046'), bounds: [0, top - 16, layout.width, 104],
    }, layout, 'native-config-row-focus');
    row.dataset.gauge = selector.slice(1);
    surface.firstElementChild.after(row);
    // Paint above the native range, whose empty thumb still defines its pointer travel.
    const overlay = document.createElement('span');
    overlay.className = 'native-config-gauge-art';
    overlay.setAttribute('aria-hidden', 'true');
    label.append(overlay);
    for (const [kind, src] of [['base', '0056'], ['over', '0054']]) {
      const handle = document.createElement('img');
      handle.crossOrigin = 'anonymous';
      handle.className = `native-config-handle-${kind}`;
      handle.src = crop(src);
      handle.alt = '';
      overlay.append(handle);
    }
    const update = () => {
      synchronize?.();
      const progress = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
      label.style.setProperty('--gauge-progress', progress);
    };
    gauges.push(update);
  }
  if (!gauges.length) return;
  const update = () => gauges.forEach((refresh) => refresh());
  surface.addEventListener('input', update);
  const observer = new MutationObserver(update);
  observer.observe(surface.parentElement, { attributes: true, attributeFilter: ['open'] });
  update();
}

function addPageSelectors(surface, layout) {
  if (!layout.tabs?.length) return;
  const selectors = document.createElement('div');
  selectors.setAttribute('role', 'group');
  selectors.setAttribute('aria-label', '页面');
  const pages = layout.tabs.map((page) => {
    const { name, bounds, icon, focusIcon, layers, controls = [] } = page;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'native-config-page-selector';
    button.setAttribute('aria-label', name);
    if (icon) addButtonImage(button, icon, bounds, 'native-config-category-base');
    if (focusIcon) {
      const glow = addButtonImage(button, focusIcon, bounds, 'native-config-category-over');
      pressAnimation(button, glow, [{ opacity: 1, transform: 'scale(1.2)' }, { opacity: 0, transform: 'scale(1.2)' }], 15);
    }
    position(button, bounds, layout);
    selectors.append(button);
    const art = artworkGroup(layers, layout);
    const additions = pageAdditions(page, layout);
    surface.append(art, additions);
    return { button, art, additions, controls: controls.map((selector) => surface.querySelector(selector)).filter(Boolean) };
  });
  function showPage(active) {
    for (const [index, page] of pages.entries()) {
      const selected = active === index;
      page.button.setAttribute('aria-pressed', String(selected));
      page.art.hidden = !selected;
      page.additions.hidden = !selected;
      for (const control of page.controls) control.hidden = !selected;
    }
  }
  pages.forEach(({ button }, index) => button.addEventListener('click', () => showPage(index)));
  selectors.addEventListener('keydown', (event) => {
    const index = pages.findIndex(({ button }) => button === event.target);
    if (index < 0) return;
    const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    const order = layout.reset ? [0, 2, 1, 3] : [0, 1];
    const next = order[(order.indexOf(index) + direction + order.length) % order.length];
    pages[next].button.focus();
  });
  surface.append(selectors);
  showPage(0);
}

function mountPage(dialogId, layout) {
  const dialog = document.getElementById(dialogId);
  if (!dialog || !layout || dialog.classList.contains('native-config-page')) return;

  const surface = document.createElement('div');
  surface.className = 'native-config-surface';
  surface.append(artworkGroup(layout.layers, layout), ...dialog.children);
  dialog.append(surface);
  dialog.style.setProperty('--native-config-ratio', `${layout.width} / ${layout.height}`);
  dialog.style.setProperty('--native-config-width-per-svh', `${layout.width / layout.height * 100}svh`);

  for (const [selector, bounds] of Object.entries(layout.controls ?? {})) {
    const control = surface.querySelector(selector);
    if (control) position(control, bounds, layout);
  }
  for (const label of surface.querySelectorAll('.setting:has(#music-volume), .setting:has(#effect-volume), .setting:has(#text-speed)')) {
    const text = [...label.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    if (!text) continue;
    const accessibleLabel = document.createElement('span');
    accessibleLabel.className = 'native-config-accessible-label';
    text.replaceWith(accessibleLabel);
    accessibleLabel.append(text);
  }
  addPageSelectors(surface, layout);
  addReset(surface, layout);
  decorateGauges(surface, layout);
  dialog.classList.add('native-config-page');
}

export function initializeNativeConfigPages({ settings = settingsLayout, help = helpLayout } = {}) {
  mountPage('settings-dialog', settings);
  mountPage('help-dialog', help);
}
