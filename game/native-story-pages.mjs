import { assetUrl, hasMediaBase } from './asset-url.mjs';
// Coordinates use the original 1920 × 1080 motion surface.
// Sprites follow the source's normal pose and atlas origin.
const base = {"backlog":[["menu-000-0026",240,146,473,87,240,42,255,0],["menu-000-0039",485,126,70,68,35,34,255,0]],
  "save":[["menu-000-0034",240,322,473,89,240,43,255,0],["menu-000-0055",485,304,70,68,35,34,255,0]],
  "load":[["menu-000-0032",240,390,473,130,240,63,255,0],["menu-000-0051",485,393,70,68,35,34,255,0]],
  "config":[["menu-000-0028",252,513,500,188,252,95,255,0],["menu-000-0043",511,542,70,68,35,34,255,0]],
  "fullscreen":[["menu-000-0030",252,587,500,215,252,105,255,0],["menu-000-0047",511,625,70,68,35,34,255,0]],
  "help":[["menu-000-0031",252,658,500,248,252,127,255,0],["menu-000-0049",511,708,70,68,35,34,255,0]],
  "title":[["menu-000-0036",252,790,500,144,252,72,255,0],["menu-001-0059",511,792,70,68,35,34,255,0]],
  "close":[["menu-000-0027",240,870,473,138,240,69,255,0],["menu-000-0041",485,875,70,68,35,34,255,0]]};
const buttons = {"history":{"row":"backlog","rect":[152.89639282226562,131.23199844360352,328.20721435546875,65.53600311279297],"normal":["menu-002-0013",287,160,244,40,122,20,255,0],"active":["menu-001-0000",317,164,317,55,159,28,255,0]},
  "quick-save":{"row":"save","rect":[103.41593933105469,278.06894874572754,239.16812133789062,39.86210250854492],"normal":["menu-000-0022",222,298,225,30,113,15,255,0],"active":["menu-001-0009",223,302,264,46,132,23,255,0]},
  "save":{"row":"save","rect":[279.6728973388672,308.2319984436035,196.65420532226562,65.53600311279297],"normal":["menu-000-0023",361,337,138,40,69,20,255,0],"active":["menu-000-0010",379,341,188,55,94,28,255,0]},
  "quick-load":{"row":"load","rect":[103.41593933105469,367.06894874572754,239.16812133789062,39.86210250854492],"normal":["menu-000-0021",222,387,225,30,113,15,255,0],"active":["menu-001-0008",223,391,264,46,132,23,255,0]},
  "load":{"row":"load","rect":[279.6728973388672,397.2319984436035,196.65420532226562,65.53600311279297],"normal":["menu-000-0019",361,426,140,40,70,20,255,0],"active":["menu-000-0006",379,430,188,55,94,28,255,0]},
  "story-settings":{"row":"config","rect":[228.1641082763672,547.2319984436035,275.6717834472656,65.53600311279297],"normal":["menu-000-0015",338,576,194,40,97,20,255,0],"active":["menu-001-0002",367,580,266,55,133,28,255,0]},
  "story-fullscreen":{"row":"fullscreen","rect":[101.13151550292969,631.2319984436035,403.7369689941406,65.53600311279297],"normal":["menu-000-0017",292,659,350,40,175,20,255,0],"active":["menu-000-0004",305,663,390,55,195,28,255,0]},
  "story-help":{"row":"help","rect":[284.29842376708984,713.2319984436035,223.4031524658203,65.53600311279297],"normal":["menu-000-0018",368,742,140,40,70,20,255,0],"active":["menu-000-0005",396,746,209,55,105,28,255,0]},
  "back-title":{"row":"title","rect":[83.58493041992188,796.2319984436035,420.83013916015625,65.53600311279297],"normal":["menu-000-0025",281,825,372,40,186,20,255,0],"active":["menu-000-0012",294,829,412,55,206,28,255,0]},
  "system-close":{"row":"close","rect":[82.87490844726562,879.2319984436035,396.25018310546875,65.53600311279297],"normal":["menu-001-0014",257,908,324,40,162,20,255,0],"active":["menu-001-0001",281,912,385,55,193,28,255,0]}};
const history = [["backlog-000-0000",960,540,1920,1080,960,540,255,0],
  ["backlog-000-0019",289,540,377,1080,190,540,255,0],
  ["backlog-000-0020",176,272,350,542,176,272,255,0],
  ["backlog-000-0022",176,280,340,547,176,280,255,0],
  ["backlog-000-0014",1896,540,41,1080,17,540,255,0],
  ["backlog-000-0006",102,540,468,468,235,233,255,0],
  ["backlog-000-0007",102,540,364,364,183,181,255,0],
  ["backlog-000-0004",102,540,346,310,174,194,255,90],
  ["backlog-000-0005",102,540,171,171,87,85,255,0],
  ["backlog-000-0002",102,540,128,129,65,64,255,0],
  ["backlog-000-0003",102,540,46,46,24,20,255,0]];
const phone = [["textviewer-000-0007",960,540,1920,1080,960,540,255,0],
  ["textviewer-002-0005",994,516,1028,1655,514,828,128,0],
  ["textviewer-001-0004",959,477,1028,1655,514,828,255,0],
  ["textviewer-000-0003",960,550,780,1069,390,535,255,0],
  ["textviewer-000-0001",960,550,781,1069,391,535,128,0]];
const phoneButtons = {"ScrollUp":["textviewer-000-0006",961,121,780,38,390,19,255,0],"ScrollDown":["textviewer-000-0000",960,1065,780,38,390,19,255,0]};

function place(element, left, top, width, height) {
  Object.assign(element.style, {
    left: left + 'px',
    top: top + 'px',
    width: width + 'px',
    height: height + 'px',
  });
}

function sprite([key, x, y, width, height, originX, originY, alpha, angle], left = 0, top = 0) {
  const image = document.createElement('img');
  image.crossOrigin = 'anonymous';
  image.loading = 'lazy';
  image.className = 'native-story-sprite';
  image.alt = '';
  image.draggable = false;
  image.src = assetUrl('/assets/local/page-story-' + key + '.png');
  place(image, x - originX - left, y - originY - top, width, height);
  image.style.opacity = alpha / 255;
  if (angle) {
    image.style.transformOrigin = originX + 'px ' + originY + 'px';
    image.style.transform = 'rotate(' + angle + 'deg)';
  }
  return image;
}

function installMenu(dialog, surface) {
  const close = dialog.querySelector('button[type=submit]');
  close.id ||= 'system-close';
  const installed = [];
  for (const [id, definition] of Object.entries(buttons)) {
    const button = dialog.querySelector('#' + id);
    if (button) installed.push([button, definition]);
  }
  for (const row of new Set(installed.map(([, definition]) => definition.row))) {
    surface.prepend(...base[row].map(image => sprite(image)));
  }
  for (const [button, { rect, normal, active }] of installed) {
    const artwork = sprite(normal, rect[0], rect[1]);
    const selected = sprite(active, rect[0], rect[1]);
    artwork.loading = selected.loading = 'eager';
    artwork.classList.add('native-story-normal');
    selected.classList.add('native-story-active');
    button.classList.add('native-story-action');
    place(button, ...rect);
    const label = document.createElement('span');
    label.className = 'native-story-visually-hidden';
    while (button.firstChild) label.append(button.firstChild);
    button.append(label, artwork, selected);
    if (button === close) {
      const form = close.form;
      form.classList.add('native-story-menu-form');
      surface.append(form);
    } else {
      surface.append(button);
    }
  }
  dialog.append(dialog.querySelector('#story-reader'), dialog.querySelector('#story-opening-media'));
  dialog.querySelector('.dialog-actions').hidden = true;
}

function installHistory(dialog, surface) {
  surface.prepend(...history.map(image => sprite(image)));
  const list = dialog.querySelector('#history-list');
  list.tabIndex = 0;
  list.setAttribute('aria-label', '对话历史');
  surface.append(list, dialog.querySelector('.dialog-heading'));
  const scroll = document.createElement('input');
  scroll.type = 'range';
  scroll.className = 'native-story-history-scroll';
  scroll.setAttribute('aria-label', '滚动对话历史');
  scroll.setAttribute('aria-controls', list.id);
  scroll.min = '0';
  const thumb = document.createElement('span');
  thumb.className = 'native-story-history-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  surface.append(scroll, thumb);

  let pointer = null;
  const overThumb = ({ clientX, clientY }) => {
    const { left, top, right, bottom } = thumb.getBoundingClientRect();
    return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
  };
  const updateHover = () => {
    thumb.toggleAttribute('data-hover', Boolean(pointer && !scroll.disabled && overThumb(pointer)));
  };
  const refresh = () => {
    const maximum = Math.max(0, list.scrollHeight - list.clientHeight);
    scroll.max = String(maximum);
    scroll.value = String(list.scrollTop);
    scroll.disabled = maximum === 0;
    thumb.style.setProperty('--history-position', maximum ? list.scrollTop / maximum : 0);
    updateHover();
  };
  scroll.addEventListener('pointermove', event => {
    const { clientX, clientY } = event;
    pointer = { clientX, clientY };
    updateHover();
  });
  scroll.addEventListener('pointerleave', () => {
    pointer = null;
    updateHover();
  });
  scroll.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !overThumb(event)) return;
    if (thumb.hasAttribute('data-press')) {
      thumb.removeAttribute('data-press');
      void thumb.offsetWidth;
    }
    thumb.setAttribute('data-press', '');
  });
  thumb.addEventListener('animationend', () => thumb.removeAttribute('data-press'));
  scroll.addEventListener('input', () => {
    list.scrollTop = scroll.valueAsNumber;
    refresh();
  });
  list.addEventListener('scroll', refresh);
  new ResizeObserver(refresh).observe(list);
  new MutationObserver(refresh).observe(list, { childList: true });
}

export function addHistoryReplay(item, replay) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'native-story-history-replay';
  button.setAttribute('aria-label', '重播这句语音');
  let activation = 0;
  button.addEventListener('click', async () => {
    const attempt = ++activation;
    button.setAttribute('data-playing', '');
    try {
      await replay();
    } catch {
      // An unavailable recording returns the control to its normal state.
    } finally {
      if (attempt === activation) button.removeAttribute('data-playing');
    }
  });
  item.prepend(button);
  return button;
}

function installPhone(dialog, surface) {
  const heading = dialog.querySelector('.dialog-heading');
  const list = dialog.querySelector('#phone-list');
  const empty = dialog.querySelector('#phone-empty');
  const frame = phone.map(image => sprite(image));
  surface.append(...frame.slice(0, 3), heading, list, empty, ...frame.slice(3));
  list.tabIndex = 0;
  list.setAttribute('aria-label', '频道记录');
  const controls = Object.entries(phoneButtons).map(([action, image]) => {
    const direction = action === 'ScrollUp' ? -1 : 1;
    const button = document.createElement('button');
    const [, x, y] = image;
    const width = 784;
    const height = 48;
    const left = x - width / 2;
    const top = y - height / 2;
    button.className = 'native-story-action native-story-phone-scroll';
    button.type = 'button';
    button.hidden = true;
    button.setAttribute('aria-label', direction < 0 ? '向上滚动' : '向下滚动');
    button.setAttribute('aria-controls', list.id);
    place(button, left, top, width, height);
    button.append(sprite(image, left, top));
    button.addEventListener('click', () => list.scrollBy(0, direction * list.clientHeight * 0.8));
    surface.append(button);
    return button;
  });
  watchPhoneScroll(list, controls);
}

function watchPhoneScroll(list, controls) {
  const refresh = () => {
    const focused = controls.find(button => document.activeElement === button);
    controls[0].hidden = list.scrollTop < 1;
    controls[1].hidden = list.scrollHeight <= list.clientHeight + list.scrollTop + 1;
    if (focused?.hidden) {
      const next = controls.find(button => !button.hidden) ?? list;
      next.focus({ preventScroll: true });
    }
  };
  list.addEventListener('scroll', refresh);
  new ResizeObserver(refresh).observe(list);
  new MutationObserver(refresh).observe(list, { childList: true });
}

export function mountPhoneStatusArtwork(dialog, list) {
  const art = document.createElement('div');
  art.className = 'phone-status-art';
  art.setAttribute('aria-hidden', 'true');
  dialog.prepend(art);

  if (hasMediaBase()) {
    const [, shadow, handset, lcd, reflection] = phone;
    // Crop the side margins while keeping the handset's complete status strip.
    const left = 463;
    const top = -30;
    const width = 994;
    const height = 1110;
    for (const layer of [shadow, handset, lcd, reflection]) {
      const [, x, y, w, h, ox, oy] = layer;
      const image = sprite(layer);
      image.loading = 'eager';
      Object.assign(image.style, {
        left: (x - ox - left) / width * 100 + '%',
        top: (y - oy - top) / height * 100 + '%',
        width: w / width * 100 + '%',
        height: h / height * 100 + '%',
      });
      image.addEventListener('error', () => image.remove(), { once: true });
      const ready = layer === handset ? 'data-phone-case' : layer === lcd ? 'data-phone-lcd' : '';
      if (ready) image.decode().then(() => dialog.setAttribute(ready, ''), () => {});
      art.append(image);
    }
  }

  const controls = [-1, 1].map(direction => {
    const isUp = direction < 0;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'phone-status-scroll';
    button.dataset.direction = isUp ? 'up' : 'down';
    button.hidden = true;
    button.setAttribute('aria-label', isUp ? '向上滚动' : '向下滚动');
    button.setAttribute('aria-controls', list.id);
    if (hasMediaBase()) {
      const [key] = isUp ? phoneButtons.ScrollUp : phoneButtons.ScrollDown;
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.alt = '';
      image.draggable = false;
      image.addEventListener('load', () => button.setAttribute('data-arrow-art', ''), { once: true });
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = assetUrl('/assets/local/page-story-' + key + '.png');
      button.append(image);
    }
    button.addEventListener('click', () => list.scrollBy(0, direction * list.clientHeight * .8));
    dialog.append(button);
    return button;
  });
  watchPhoneScroll(list, controls);
}

export function mountStoryPages({ channelPhone = true } = {}) {
  const stage = document.querySelector('.story-stage');
  const pages = [['system', installMenu], ['history', installHistory]];
  if (channelPhone) pages.push(['phone', installPhone]);
  for (const [page, install] of pages) {
    const dialog = document.getElementById(page + '-dialog');
    if (!dialog || dialog.classList.contains('native-story-dialog')) continue;
    dialog.classList.add('native-story-dialog');
    const surface = document.createElement('div');
    surface.className = 'native-story-surface';
    dialog.append(surface);
    install(dialog, surface);
    const fit = () => {
      if (!dialog.open) return;
      const stageRect = stage?.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;
      const width = Math.min(stageRect?.width || viewportWidth, viewportHeight * 16 / 9);
      const height = width * 9 / 16;
      const left = stageRect?.width ? stageRect.left + (stageRect.width - width) / 2 : (viewportWidth - width) / 2;
      const stageTop = stageRect?.height ? stageRect.top : (viewportHeight - height) / 2;
      Object.assign(dialog.style, {
        left: Math.max(0, left) + 'px',
        top: Math.max(0, Math.min(stageTop, viewportHeight - height)) + 'px',
        width: width + 'px',
        height: height + 'px',
      });
      surface.style.transform = 'scale(' + width / 1920 + ')';
    };
    new MutationObserver(fit).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    if (stage) new ResizeObserver(fit).observe(stage);
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', fit, { passive: true });
    fit();
  }
}
