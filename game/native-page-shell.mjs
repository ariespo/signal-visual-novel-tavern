import { focusSourceGroup, mountWipeButton } from './title-ui.mjs';
import { nativeArtwork } from './native-page-source.mjs';

export function place(element, left, top, width, height) {
  Object.assign(element.style, {
    left: left / 19.2 + '%',
    top: top / 10.8 + '%',
    width: width / 19.2 + '%',
    height: height / 10.8 + '%',
  });
  return element;
}

export function artwork(source, className = '') {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.loading = 'lazy';
  image.src = source;
  image.alt = '';
  image.draggable = false;
  image.className = className;
  return image;
}

export function surface(dialog, layers, variant = '') {
  dialog.classList.add('native-page');
  if (variant) dialog.classList.add(variant);
  if (variant !== 'native-title-submenu' && variant !== 'native-confirm') dialog.dataset.coverStage = '';
  const stage = document.createElement('div');
  stage.className = 'native-page-surface';
  const base = document.createElement('div');
  base.className = 'native-page-artwork';
  base.setAttribute('aria-hidden', 'true');
  for (const layer of layers) {
    const image = place(artwork(layer.src), ...layer.rect);
    image.style.opacity = layer.opacity;
    base.append(image);
  }
  stage.append(base, ...dialog.children);
  dialog.append(stage);
  return stage;
}

function nativeButton(button, x, y, settings) {
  button.setAttribute('aria-label', button.textContent.trim());
  button.classList.add('native-page-button', 'native-image-button');
  const { width, height, originX, originY } = mountWipeButton(button, settings);
  place(button, x - originX, y - originY, width, height);
}
export function mountNativeTitlePages() {
  const menu = nativeArtwork.submenu;
  for (const [id, divider, actions] of [
    ['continue-dialog', menu.continueLine, [
      ['continue-load', 660], ['continue-quick', 964],
    ]],
    ['extra-menu-dialog', menu.extraLine, [
      ['extra-observer', 412], ['extra-clearlist', 768],
      ['extra-library', 1112], ['extra-tips', 1420],
    ]],
  ]) {
    const dialog = document.getElementById(id);
    surface(dialog, [divider], 'native-title-submenu');
    for (const [buttonId, x] of actions) nativeButton(document.getElementById(buttonId), x, 888);
    focusSourceGroup(dialog, { selector: '.native-image-button' });
    dialog.addEventListener('click', event => {
      if (!event.target.closest('button, form')) dialog.requestClose();
    });
  }
  const dialog = document.getElementById('confirm-dialog');
  surface(dialog, nativeArtwork.confirm, 'native-confirm');
  nativeButton(document.getElementById('confirm-yes'), 803, 660, { confirmation: true, textImage: nativeArtwork.yes });
  nativeButton(document.getElementById('confirm-no'), 1107, 660, { confirmation: true, textImage: nativeArtwork.no });
  focusSourceGroup(dialog, { selector: '.native-image-button' });
}
