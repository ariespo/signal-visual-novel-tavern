import { assetUrl, hasMediaBase, loadHostedMediaMap, setMediaBase, usesHostedMedia } from './game/asset-url.mjs';
import { styleMedia, styleSheets } from './game/style-resources.mjs';
import { fetchMedia, resolveCachedMedia } from './game/media-access.mjs';
import { resolveTavernMediaBase } from './tavern/media-base.mjs';

const mount = document.querySelector('[data-signal-vn]');

function loadStyleMedia() {
  const urls = [];
  const lifetime = new AbortController();
  addEventListener('pagehide', () => {
    lifetime.abort();
    for (const url of urls) URL.revokeObjectURL(url);
  }, { once: true });

  for (const name of styleMedia) {
    // A cross-origin stylesheet uses its own origin as the referrer for CSS images.
    fetchMedia(assetUrl('/assets/local/' + name), { signal: lifetime.signal, mode: 'cors' })
      .then(response => response.ok ? response.blob() : null)
      .then(blob => {
        if (!blob || lifetime.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        document.documentElement.style.setProperty('--vn-' + name.replaceAll('.', '-'),
          'url(' + JSON.stringify(url) + ')');
      })
      .catch(() => {});
  }
}

async function decodeTitleImage(image) {
  if (image.hidden) return false;

  let timeout;
  const decoded = await Promise.race([
    image.decode().then(() => true, () => false),
    new Promise(resolve => { timeout = setTimeout(() => resolve(false), usesHostedMedia() ? 10000 : 2500); }),
  ]);
  clearTimeout(timeout);
  if (!decoded) {
    image.hidden = true;
    image.removeAttribute('src');
  }
  return decoded;
}

async function waitForTitleArt(title) {
  const cast = title.querySelector('#title-cast');
  const wordmark = title.querySelector('.title-wordmark-art');
  const [, english, chinese, ...portraits] = await Promise.all([
    decodeTitleImage(title.querySelector('#title-art')),
    decodeTitleImage(wordmark.querySelector('#title-wordmark-en')),
    decodeTitleImage(wordmark.querySelector('#title-subtitle-zh')),
    ...Array.from(cast.querySelectorAll('img'), decodeTitleImage),
  ]);
  cast.hidden = !portraits.some(Boolean);
  if (english && chinese) {
    title.querySelector('.title-wordmark-text').classList.add('visually-hidden');
    wordmark.hidden = false;
  }
}

async function launch() {
  const { vnMode, vnMediaBase } = mount.dataset;
  const media = (async () => {
    setMediaBase(vnMode === 'fullscreen' ? vnMediaBase : await resolveTavernMediaBase(vnMediaBase));
    await loadHostedMediaMap();
    if (hasMediaBase()) {
      loadStyleMedia();
      const fontUrl = assetUrl('/assets/local/hud-source-font.otf');
      const local = await resolveCachedMedia(fontUrl);
      if (local) addEventListener('pagehide', local.release, { once: true });
      document.fonts.add(new FontFace('Original Dialogue SC', 'url(' + JSON.stringify(local?.url ?? fontUrl) + ')'));
    }
  })();
  const css = styleSheets.map(file => new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL(file, import.meta.url).href;
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', () => reject(new Error('样式加载失败')), { once: true });
    document.head.append(link);
  }));
  const shell = fetch(new URL('game/shell.html', import.meta.url)).then(response => {
    if (!response.ok) throw new Error('界面加载失败');
    return response.text();
  });
  const [markup] = await Promise.all([shell, media, ...css]);
  const template = document.createElement('template');
  template.innerHTML = markup;
  const loading = mount.querySelector(':scope > [role="status"]');
  mount.dataset.vnLoading = '';
  mount.append(template.content);
  await import('./game/main.mjs');
  const title = mount.querySelector('#title');
  if (title.hidden) loading?.remove();
  await waitForTitleArt(title);
  loading?.remove();
  delete mount.dataset.vnLoading;
  dispatchEvent(new Event('signal-vn-ready'));
}

if (mount && !mount.dataset.vnStarted) {
  mount.dataset.vnStarted = '1';
  launch().catch(error => {
    const status = document.createElement('p');
    status.setAttribute('role', 'alert');
    status.textContent = '游戏未能启动。' + error.message;
    mount.replaceChildren(status);
  });
}
