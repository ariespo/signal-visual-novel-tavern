import { assetUrl } from './asset-url.mjs';
import { nativeArtwork } from './native-page-source.mjs';
import { artwork, place, surface } from './native-page-shell.mjs';
import { archivePages, slotsPerPage } from './save-slots.mjs';

const $ = id => document.getElementById(id);
const art = (pack, number, atlas = 0) => assetUrl('/assets/local/page-' + pack + '-' + atlas + '-' + String(number).padStart(4, '0') + '.png');

function element(tag, className, text = '') {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = text;
  return result;
}

function button(className, label) {
  const control = element('button', className);
  control.type = 'button';
  control.setAttribute('aria-label', label);
  return control;
}

function arrowFocus(event, controls, columns) {
  const index = controls.indexOf(event.target);
  const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
  if (index < 0 || !offset) return;
  event.preventDefault();
  for (let next = index + offset; next >= 0 && next < controls.length; next += offset) {
    if (!controls[next].disabled) {
      controls[next].focus();
      break;
    }
  }
}

function formatPlayTime(elapsed) {
  if (elapsed === null || elapsed === undefined) return '';
  const hours = Math.floor(elapsed / 3600);
  return [hours, Math.floor(elapsed / 60) % 60, elapsed % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

function mountSlots(onSlot, describe) {
  const panels = {};
  for (const kind of ['save', 'load', 'quick']) {
    const stage = surface($(kind + '-dialog'), nativeArtwork.archive[kind], 'native-archive');
    const pageNumeral = place(artwork(art('saveload', 39), 'native-static'), 109, 785, 211, 158);
    const pagePlate = place(artwork(art('saveload', 83), 'native-static'), 36, 974, 976, 65);
    const pageLabel = place(artwork(art('saveload', 77), 'native-static'), 192, 985, 73, 22);
    const grid = place(element('div', 'native-archive-grid'), 358, 44, 1498, 913);
    const panel = { page: 0, entries: [], refresh };
    const tabs = [];
    const slots = [];
    stage.append(pageNumeral, pagePlate, pageLabel, grid);

    for (let i = 0; i < slotsPerPage; i++) {
      const control = button('native-archive-slot', '存档槽位');
      const preview = artwork('', 'native-archive-preview');
      preview.removeAttribute('src');
      const empty = artwork(art('saveload', 76), 'native-archive-empty');
      const details = element('span', 'native-archive-details');
      const detail = element('strong', 'native-archive-description');
      const elapsed = element('span', 'native-archive-elapsed');
      const timestamp = element('span', 'native-archive-time');
      const ordinal = element('span', 'native-archive-ordinal');
      const cursor = artwork(art('saveload', 81), 'native-archive-cursor');
      details.append(detail, elapsed, timestamp);
      control.append(preview, empty, details, ordinal, cursor);
      control.addEventListener('click', () => onSlot(kind, panel.page * slotsPerPage + i));
      grid.append(control);
      slots.push({ control, preview, empty, detail, elapsed, timestamp, ordinal });
    }
    for (const [i, x] of [405, 515, 627, 738, 849, 959].entries()) {
      const tab = place(button('native-page-button native-page-selector', '第 ' + (i + 1) + ' 页'), x - 47, 976, 94, 45);
      tab.textContent = String(i + 1);
      tab.dataset.sourcePressSound = 'page';
      tab.append(artwork(art('saveload', 85), 'native-page-selector-cursor'));
      tab.addEventListener('click', () => {
        panel.page = i;
        refresh();
      });
      tabs.push(tab);
      stage.append(tab);
    }
    grid.addEventListener('keydown', event => arrowFocus(event, slots.map(({ control }) => control), 2));
    stage.addEventListener('keydown', event => arrowFocus(event, tabs, 6));
    function refresh() {
      pageNumeral.src = art('saveload', 39 + panel.page);
      pageNumeral.style.width = [188, 210, 211, 211, 211, 211][panel.page] / 19.2 + '%';
      for (const [i, tab] of tabs.entries()) tab.setAttribute('aria-current', String(i === panel.page));
      for (const [i, slot] of slots.entries()) {
        const index = panel.page * slotsPerPage + i;
        const saved = panel.entries[index];
        const description = saved && describe(saved.snapshot);
        const number = String(index + 1).padStart(2, '0');
        slot.control.disabled = kind !== 'save' && !saved;
        slot.control.setAttribute('aria-label', '存档 ' + number + '，' + (description?.label || '空存档'));
        slot.ordinal.textContent = number;
        slot.preview.hidden = !description?.image;
        if (description?.image) slot.preview.src = description.image;
        else slot.preview.removeAttribute('src');
        slot.empty.hidden = Boolean(saved);
        slot.detail.textContent = description?.label || '';
        slot.elapsed.textContent = formatPlayTime(saved?.playSeconds);
        slot.timestamp.textContent = saved?.savedAt ? new Date(saved.savedAt).toLocaleString('zh-CN') : '';
      }
    }
    panels[kind] = panel;
  }
  return (kind, entries) => {
    const panel = panels[kind];
    panel.entries = entries;
    panel.refresh();
  };
}

function mountGallery(stage, gallery, closePreview, pad = true) {
  const scenes = [...gallery.querySelectorAll('figure')].map(figure => ({
    figure, image: figure.querySelector('img'), label: figure.querySelector('figcaption').textContent,
  }));
  const viewer = element('section', 'archive-viewer');
  viewer.hidden = true;
  viewer.setAttribute('role', 'group');
  viewer.setAttribute('aria-label', '图片预览');
  const imageButton = button('archive-viewer-image-button', '下一张图片');
  const image = element('img', 'archive-viewer-image');
  image.crossOrigin = 'anonymous';
  imageButton.append(image);
  const caption = element('span', 'archive-viewer-caption');
  const controls = element('div', 'archive-viewer-controls');
  const previous = button('', '上一张');
  const next = button('', '下一张');
  const close = button('', '关闭预览');
  close.dataset.sourcePressSound = 'cancel';
  previous.textContent = '‹';
  next.textContent = '›';
  close.textContent = '×';
  controls.append(previous, caption, next, close);
  viewer.append(imageButton, controls);
  stage.append(viewer);

  let selected = 0;
  let opener;
  function show(index) {
    selected = (index + scenes.length) % scenes.length;
    image.src = scenes[selected].image.src;
    image.alt = scenes[selected].label;
    caption.textContent = scenes[selected].label;
  }
  function dismiss(restoreFocus = true) {
    if (viewer.hidden) return false;
    viewer.hidden = true;
    closePreview.hidden = false;
    if (restoreFocus) opener?.focus();
    return true;
  }
  stage.querySelector('.dialog-heading form').addEventListener('submit', event => {
    if (!dismiss()) return;
    event.preventDefault();
    event.stopPropagation();
  });

  previous.disabled = next.disabled = scenes.length < 2;
  imageButton.disabled = scenes.length < 2;
  previous.addEventListener('click', () => show(selected - 1));
  next.addEventListener('click', () => show(selected + 1));
  imageButton.addEventListener('click', () => show(selected + 1));
  close.addEventListener('click', () => dismiss());
  viewer.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    close.click();
  });
  viewer.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') close.click();
    else show(selected + (event.key === 'ArrowRight' ? 1 : -1));
  });
  const thumbnails = scenes.map((scene, i) => {
    const control = button('archive-scene', scene.label);
    scene.image.classList.add('archive-thumbnail', 'archive-thumbnail-dim');
    const colorImage = scene.image.cloneNode();
    colorImage.classList.replace('archive-thumbnail-dim', 'archive-thumbnail-color');
    colorImage.alt = '';
    control.append(scene.image, colorImage, artwork(art('cgmode', 61), 'archive-thumbnail-frame'),
      artwork(art('cgmode', 64), 'archive-thumbnail-cursor'), element('span', 'archive-scene-label', scene.label));
    scene.figure.replaceChildren(control);
    control.addEventListener('click', () => {
      show(i);
      opener = control;
      closePreview.hidden = true;
      viewer.hidden = false;
      close.focus();
    });
    return control;
  });
  gallery.addEventListener('keydown', event => {
    if (!event.key.startsWith('Arrow')) return;
    const columns = Number(getComputedStyle(gallery).getPropertyValue('--floor-gallery-columns')) || 4;
    arrowFocus(event, thumbnails, columns);
  });
  if (pad) {
    for (let i = scenes.length; i < 12; i++) gallery.append(emptyThumbnail(false));
  } else if (!scenes.length) {
    gallery.append(element('p', 'floor-gallery-empty', '暂无可预览的场景'));
  }
  return dismiss;
}

function emptyThumbnail(movie) {
  const empty = element('span', 'archive-scene-empty');
  empty.append(artwork(movie ? art('cgmode', 461, 1) : art('cgmode', 63), 'archive-thumbnail'),
    artwork(art('cgmode', movie ? 458 : 61), 'archive-thumbnail-frame'));
  empty.setAttribute('aria-hidden', 'true');
  return empty;
}

function mountMusic(stage, tracks, onPlayback) {
  const panel = element('section', 'native-media-panel native-music-panel');
  panel.hidden = true;
  const backing = place(artwork(art('cgmode', 244), 'native-static'), 0, 205, 1920, 638);
  const scroll = place(element('div', 'native-media-list'), 0, 263, 1920, 464);
  const player = document.createElement('audio');
  player.crossOrigin = 'anonymous';
  player.preload = 'none';
  const decoration = place(artwork(art('cgmode', 243), 'native-static native-music-layout-decoration'), 458, 211, 1358, 36);
  const titlePlate = place(artwork(art('cgmode', 256), 'native-static native-music-title-plate'), 205, 775, 1601, 199);
  const title = place(element('p', 'native-music-current'), 416, 797, 1008, 50);
  const controller = place(artwork(art('cgmode', 249), 'native-static'), 1233, 718, 630, 152);
  const modeLabel = place(element('p', 'native-music-mode-label'), 1554, 868, 226, 34);
  const disc = element('div', 'native-music-disc');
  disc.append(
    place(artwork(art('cgmode', 255, 1), 'native-static'), 1656, 651, 250, 250),
    place(artwork(art('cgmode', 253), 'native-static'), 1605, 600, 352, 352),
    place(artwork(art('cgmode', 254), 'native-static'), 1554, 550, 454, 453),
  );
  disc.hidden = true;
  const playing = element('div', 'native-music-playing');
  playing.append(
    place(artwork(art('cgmode', 252, 1), 'native-static'), 346, 741, 322, 53),
    place(artwork(art('cgmode', 251), 'native-static'), 321, 797, 66, 54),
  );
  playing.hidden = true;
  let selected = 0;
  let mode = 'normal';
  function play(index) {
    if (!tracks.length) return;
    selected = (index + tracks.length) % tracks.length;
    for (const [i, item] of controls.entries()) item.setAttribute('aria-pressed', String(i === selected));
    title.textContent = tracks[selected].label;
    const source = tracks[selected].src;
    if (player.getAttribute('src') !== source) player.src = source;
    player.volume = onPlayback();
    player.play().catch(() => {});
  }
  const controls = tracks.map(({ label }, i) => {
    const control = button('native-media-trigger', label);
    control.textContent = label;
    control.addEventListener('click', () => {
      if (selected === i && !player.paused) player.pause();
      else play(i);
    });
    scroll.append(control);
    return control;
  });
  if (!tracks.length) scroll.append(element('p', '', '暂无可播放的曲目'));
  scroll.addEventListener('keydown', event => arrowFocus(event, controls, 1));
  const modes = [
    ['普通播放', 260, 1414, 46, 48, 'normal'],
    ['单曲循环', 259, 1536, 76, 48, 'repeat'],
    ['列表循环', 258, 1661, 69, 55, 'loop'],
    ['随机播放', 257, 1786, 69, 57, 'shuffle'],
  ];
  const buttons = modes.map(([label, icon, x, width, height, value]) => {
    const control = place(button('native-page-button native-music-control', label), x - 59, 721, 118, 118);
    const iconImage = artwork(art('cgmode', icon));
    iconImage.style.width = width / 1.18 + '%';
    iconImage.style.height = height / 1.18 + '%';
    control.append(iconImage);
    control.disabled = !tracks.length;
    control.dataset.mode = value;
    control.setAttribute('aria-pressed', String(value === mode));
    control.addEventListener('click', () => {
      mode = value;
      modeLabel.textContent = label;
      player.loop = mode === 'repeat';
      for (const item of buttons) item.setAttribute('aria-pressed', String(item.dataset.mode === mode));
    });
    return control;
  });
  modeLabel.textContent = modes[0][0];
  const updatePlayback = () => {
    playing.hidden = disc.hidden = player.paused || player.ended;
  };
  for (const event of ['play', 'pause', 'ended']) player.addEventListener(event, updatePlayback);
  player.addEventListener('ended', () => {
    if (mode === 'loop') play(selected + 1);
    if (mode === 'shuffle') play(selected + 1 + Math.floor(Math.random() * Math.max(1, tracks.length - 1)));
  });
  panel.addEventListener('keydown', event => arrowFocus(event, buttons, buttons.length));
  panel.append(backing, scroll, disc, decoration, titlePlate, controller, title, playing, modeLabel, ...buttons, player);
  stage.append(panel);
  return { panel, stop: () => player.pause() };
}

function mountFilms(stage, films, onPlayback) {
  const panel = element('section', 'native-media-panel native-film-panel');
  const grid = place(element('div', 'native-film-grid'), 235, 213, 1598, 749);
  const pager = place(element('div', 'native-film-pager'), 835, 978, 250, 46);
  const previous = button('', '上一页');
  const next = button('', '下一页');
  previous.dataset.sourcePressSound = next.dataset.sourcePressSound = 'page';
  previous.textContent = '‹';
  next.textContent = '›';
  const pageNumber = element('span', 'native-film-page-number');
  pager.append(previous, pageNumber, next);
  const viewer = element('section', 'archive-viewer native-film-viewer');
  viewer.hidden = true;
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.controls = true;
  video.playsInline = true;
  video.preload = 'none';
  const exit = button('native-film-close', '关闭影片');
  exit.dataset.sourcePressSound = 'cancel';
  exit.textContent = '×';
  viewer.append(video, exit);
  const pages = Math.max(1, Math.ceil(films.length / 12));
  let page = 0;
  let opener;
  let posterRequest;
  let posterUrl;
  function clearPoster() {
    posterRequest?.abort();
    posterRequest = undefined;
    video.removeAttribute('poster');
    if (posterUrl) URL.revokeObjectURL(posterUrl);
    posterUrl = undefined;
  }
  function loadPoster(source) {
    clearPoster();
    if (!source) return;
    const request = new AbortController();
    posterRequest = request;
    // The video element requests its poster separately from the CORS media stream.
    fetch(source, { mode: 'cors', signal: request.signal })
      .then(response => response.ok ? response.blob() : null)
      .then(blob => {
        if (!blob || request.signal.aborted) return;
        posterUrl = URL.createObjectURL(blob);
        video.poster = posterUrl;
      })
      .catch(() => {});
  }
  window.addEventListener('pagehide', clearPoster, { once: true });
  function dismiss(restoreFocus = true) {
    if (viewer.hidden) return false;
    video.pause();
    clearPoster();
    viewer.hidden = true;
    stage.hidden = false;
    if (restoreFocus) opener?.focus();
    return true;
  }
  function render() {
    const entries = films.slice(page * 12, page * 12 + 12);
    grid.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
      const film = entries[i];
      if (!film) return emptyThumbnail(true);
      const control = button('native-media-trigger native-film-tile', film.label);
      const poster = film.poster || art('cgmode', 461, 1);
      control.append(
        artwork(poster, 'archive-thumbnail archive-thumbnail-dim'),
        artwork(poster, 'archive-thumbnail archive-thumbnail-color'),
        artwork(art('cgmode', 458), 'archive-thumbnail-frame'),
        artwork(art('cgmode', 64), 'archive-thumbnail-cursor'),
        element('span', 'archive-scene-label', film.label),
      );
      control.addEventListener('click', () => {
        opener = control;
        loadPoster(film.poster);
        video.src = film.src;
        stage.hidden = true;
        viewer.hidden = false;
        video.volume = onPlayback();
        video.play().catch(() => {});
        exit.focus();
      });
      return control;
    }));
    previous.disabled = page === 0;
    next.disabled = page === pages - 1;
    pager.hidden = pages < 2;
    pageNumber.textContent = (page + 1) + ' / ' + pages;
  }
  previous.addEventListener('click', () => { page--; render(); });
  next.addEventListener('click', () => { page++; render(); });
  grid.addEventListener('keydown', event => arrowFocus(event, [...grid.querySelectorAll('button')], 4));
  exit.addEventListener('click', () => dismiss());
  viewer.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    exit.click();
  });
  viewer.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    exit.click();
  });
  panel.append(grid, pager);
  stage.append(panel);
  stage.parentElement.append(viewer);
  render();
  return { panel, stop: () => dismiss(false) };
}
function mountLibrary(tracks, films, onPlayback, floorGallery) {
  const dialog = $('extra-dialog');
  const [background, titleArt, ...tabChrome] = nativeArtwork.extra.chrome;
  const stage = surface(dialog, floorGallery ? [background] : [background, titleArt], 'native-library');
  const gallery = $('gallery');
  if (floorGallery) {
    dialog.classList.add('native-floor-library');
    $('extra-heading').textContent = '鉴赏';
    dialog.querySelector('.dialog-heading button').setAttribute('aria-label', '关闭鉴赏');
    gallery.classList.add('floor-gallery');
  } else {
    place(gallery, 235, 213, 1598, 749);
  }
  const content = element('div', 'native-library-content');
  let headings;
  let pagePlate;
  let pageNumber;
  let catalogButton;
  if (!floorGallery) {
    for (const { src, rect, opacity } of tabChrome) {
      const layer = place(artwork(src, 'native-static native-library-tab-chrome'), ...rect);
      layer.style.opacity = opacity;
      content.append(layer);
    }
    headings = place(artwork(nativeArtwork.extra.cg, 'native-static'), 1330, 64, 528, 84);
    pagePlate = place(artwork(art('cgmode', 48), 'native-static'), 36, 974, 998, 65);
    pageNumber = place(artwork(art('cgmode', 60), 'native-static'), 260, 991, 44, 12);
    catalogButton = place(button('native-page-button native-catalog-button', '素材浏览'), 1450, 976, 344, 53);
    catalogButton.textContent = '素材浏览';
    catalogButton.setAttribute('aria-haspopup', 'dialog');
  }
  content.append(gallery);
  stage.append(content);
  const dismiss = mountGallery(stage, gallery, content, !floorGallery);
  const music = mountMusic(content, tracks, onPlayback);
  const movie = floorGallery ? null : mountFilms(content, films, onPlayback);
  const tabList = floorGallery ? [
    ['cg', '场景鉴赏'],
    ['music', '音乐鉴赏'],
  ] : [
    ['cg', '事件图鉴赏', 17, 530],
    ['music', '音乐鉴赏', 20, 660],
    ['movie', '影片鉴赏', 18, 788],
  ];
  const tabs = tabList.map(([kind, label, icon, y]) => {
    const tab = button('native-page-button native-library-tab', label);
    if (floorGallery) {
      tab.classList.add('floor-gallery-tab');
      tab.textContent = label;
    } else {
      place(tab, 78, y - 49, 124, 98);
      tab.append(artwork(art('cgmode', icon)));
    }
    tab.dataset.sourcePressSound = 'page';
    tab.addEventListener('click', () => select(kind));
    content.append(tab);
    return { tab, kind };
  });
  content.addEventListener('keydown', event => arrowFocus(event, tabs.map(({ tab }) => tab), 1));
  if (!floorGallery) content.append(headings, pagePlate, pageNumber, catalogButton);
  function stopPlayback() {
    music.stop();
    movie?.stop();
  }
  function select(kind) {
    content.dataset.pane = kind;
    stopPlayback();
    gallery.hidden = kind !== 'cg';
    music.panel.hidden = kind !== 'music';
    if (movie) {
      movie.panel.hidden = kind !== 'movie';
      pagePlate.hidden = pageNumber.hidden = kind !== 'cg';
      headings.src = nativeArtwork.extra[kind];
      headings.style.left = (kind === 'cg' ? 1330 : 1216) / 19.2 + '%';
      headings.style.width = (kind === 'cg' ? 528 : 642) / 19.2 + '%';
    }
    for (const item of tabs) item.tab.setAttribute('aria-pressed', String(item.kind === kind));
  }
  select('cg');
  dialog.addEventListener('close', () => {
    dismiss(false);
    stopPlayback();
  });
  return { catalogButton, stopPlayback };
}

export function initNativeArchivePages({ onSlot, describe, tracks, films, onPlayback, floorGallery = false }) {
  const render = mountSlots(onSlot, describe);
  const library = mountLibrary(tracks, films, onPlayback, floorGallery);
  return { render, ...library };
}
