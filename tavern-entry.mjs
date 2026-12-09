import { assetUrl, hasMediaBase, loadHostedMediaMap, setMediaBase, usesHostedMedia } from './game/asset-url.mjs';
import { styleMedia, styleSheets } from './game/style-resources.mjs';
import { fetchMedia, resolveCachedMedia } from './game/media-access.mjs';
import { resolveTavernMediaBase } from './tavern/media-base.mjs';

function releaseOnExit(window, signal, cleanup) {
  const release = event => {
    if (event.persisted) return;
    window.removeEventListener('pagehide', release);
    signal.removeEventListener('abort', release);
    cleanup();
  };
  window.addEventListener('pagehide', release);
  signal.addEventListener('abort', release);
}

function loadStyleMedia(document, signal) {
  const urls = [];
  const lifetime = new AbortController();
  releaseOnExit(document.defaultView, signal, () => {
    lifetime.abort();
    for (const url of urls) URL.revokeObjectURL(url);
  });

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

async function prepareMedia(mount, signal) {
  const { vnMode, vnMediaBase } = mount.dataset;
  const base = vnMode === 'fullscreen' ? vnMediaBase : await resolveTavernMediaBase(vnMediaBase);
  signal.throwIfAborted();
  setMediaBase(base);
  await loadHostedMediaMap();
  if (!hasMediaBase() || signal.aborted) return;

  const document = mount.ownerDocument;
  loadStyleMedia(document, signal);
  const fontUrl = assetUrl('/assets/local/hud-source-font.otf');
  const local = await resolveCachedMedia(fontUrl);
  if (signal.aborted) {
    local?.release();
    return;
  }
  if (local) releaseOnExit(document.defaultView, signal, local.release);
  if (document.fonts && document.defaultView.FontFace) {
    document.fonts.add(new document.defaultView.FontFace('Original Dialogue SC',
      'url(' + JSON.stringify(local?.url ?? fontUrl) + ')'));
  }
}

function waitForOptionalMedia(mount, signal) {
  return new Promise(resolve => {
    const timeout = setTimeout(finish, 16000);
    function finish() {
      clearTimeout(timeout);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    signal.addEventListener('abort', finish, { once: true });
    void prepareMedia(mount, signal).then(finish, finish);
  });
}

async function launch(mount, loadMain, signal, links) {
  const document = mount.ownerDocument;
  const window = document.defaultView;
  const media = waitForOptionalMedia(mount, signal);
  const css = styleSheets.map(file => new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL(file, import.meta.url).href;
    link.addEventListener('load', resolve, { once: true, signal });
    link.addEventListener('error', () => reject(new Error('样式加载失败。')), { once: true, signal });
    links.push(link);
    document.head.append(link);
  }));
  const shell = window.fetch(new URL('game/shell.html', import.meta.url), { signal }).then(response => {
    if (!response.ok) throw new Error('界面加载失败。');
    return response.text();
  }).catch(error => {
    throw new Error('界面加载失败。', { cause: error });
  });
  const [markup] = await Promise.all([shell, media, ...css]);
  signal.throwIfAborted();
  const template = document.createElement('template');
  template.innerHTML = markup;
  const loading = mount.querySelector(':scope > [role="status"]');
  mount.dataset.vnLoading = '';
  mount.append(template.content);
  try {
    await loadMain();
  } catch (error) {
    throw new Error('游戏模块加载失败。', { cause: error });
  }
  signal.throwIfAborted();
  const title = mount.querySelector('#title');
  if (title.hidden) loading?.remove();
  await waitForTitleArt(title);
  signal.throwIfAborted();
  loading?.remove();
  delete mount.dataset.vnLoading;
  window.dispatchEvent(new window.Event('signal-vn-ready'));
}

function showStartupFailure(mount, message) {
  const document = mount.ownerDocument;
  const window = document.defaultView;
  const status = document.createElement('p');
  status.setAttribute('role', 'alert');
  status.textContent = '游戏未能启动。' + message;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = '重试启动';
  retry.addEventListener('click', () => {
    retry.disabled = true;
    try {
      if (typeof window.retrySignalVnStartup === 'function') {
        window.retrySignalVnStartup();
        return;
      }
      const frame = window.frameElement;
      const markup = frame?.getAttribute('srcdoc');
      if (markup) {
        frame.srcdoc = markup;
        return;
      }
      if (window.location.protocol !== 'about:') {
        window.location.reload();
        return;
      }
    } catch {
      // A host can prevent its sandboxed frame from being refreshed directly.
    }
    status.textContent = '请刷新酒馆页面再试。';
    retry.hidden = true;
  });
  mount.replaceChildren(status, retry);
  window.dispatchEvent(new window.CustomEvent('signal-vn-startup-failed', { detail: { message } }));
}

export async function startTavernEntry(mount, { loadMain = () => import('./game/main.mjs'), timeoutMs = 45000 } = {}) {
  if (mount.dataset.vnStarted) return;
  mount.dataset.vnStarted = '1';
  const window = mount.ownerDocument.defaultView;
  const controller = new AbortController();
  const { signal } = controller;
  const links = [];
  let leaving = false;
  const armDeadline = () => setTimeout(() => controller.abort(new Error('启动超时，请重试。')), timeoutMs);
  let timeout = armDeadline();
  const leave = event => {
    clearTimeout(timeout);
    timeout = undefined;
    if (event.persisted) return;
    leaving = true;
    controller.abort();
  };
  const restore = event => {
    if (event.persisted && timeout === undefined) timeout = armDeadline();
  };
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', restore);
  const interrupted = new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  try {
    await Promise.race([launch(mount, loadMain, signal, links), interrupted]);
  } catch (error) {
    controller.abort();
    for (const link of links) link.remove();
    delete mount.dataset.vnLoading;
    if (!leaving) showStartupFailure(mount, error?.message || '请重试。');
  } finally {
    clearTimeout(timeout);
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', restore);
  }
}

const mount = globalThis.document?.querySelector('[data-signal-vn]');
if (mount) void startTavernEntry(mount);
