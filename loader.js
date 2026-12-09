const release = 'v0.7.38';
const revision = '223d9e004982b358503ccde75739728dfba7eefc';
const releaseHosts = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net'];

function waitForImport(pending, signal, timeoutMs) {
  let timer;
  let abort;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('游戏入口加载超时')), timeoutMs);
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  return Promise.race([pending, deadline]).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  });
}

export function createReleaseLoader({
  mode, importModule = url => import(url.href), timeoutMs = 10_000, report = () => {},
} = {}) {
  const entry = mode === 'floor' ? 'tavern-entry.mjs' : 'tavern/fullscreen.mjs';
  let current;
  let ready = false;
  let runs = 0;
  let lifetime = 0;

  async function load(session) {
    const { signal } = session.controller;
    const epoch = lifetime;
    const run = ++runs;
    // A new path gives previously failed relative imports a fresh browser module graph.
    const version = run === 1 ? release : revision;
    let failure;
    report('loading');
    for (const host of releaseHosts) {
      const url = new URL(`https://${host}/gh/ariespo/signal-visual-novel-tavern@${version}/${entry}`);
      if (run > 1) url.searchParams.set('signal-vn-retry', `${Date.now()}-${run}`);
      try {
        const pending = Promise.resolve(importModule(url)).then(() => {
          if (!ready && epoch === lifetime) {
            ready = true;
            report('ready');
          }
        });
        await waitForImport(pending, signal, timeoutMs);
      } catch (error) {
        failure = error;
      }
      if (signal.aborted) return false;
      if (ready) return true;
    }
    report('failed', failure);
    return false;
  }

  return {
    run() {
      if (ready) return Promise.resolve(true);
      if (current) return current.promise;
      const session = { controller: new AbortController() };
      current = session;
      session.promise = load(session).finally(() => { if (current === session) current = null; });
      return session.promise;
    },
    stop() {
      ++lifetime;
      current?.controller.abort();
      current = null;
      report('idle');
    },
  };
}

function installReleaseLoader(owner, mode) {
  let doc = owner.document;
  if (mode !== 'floor') {
    try { doc = owner.parent.document; } catch { /* The page may isolate the script frame. */ }
  }
  const mount = mode === 'floor' ? doc.querySelector('[data-signal-vn]') : doc.body ?? doc.documentElement;
  if (!mount) return;

  const status = doc.createElement('div');
  status.id = 'signal-vn-release-status';
  const message = doc.createElement('span');
  const retry = doc.createElement('button');
  retry.type = 'button';
  retry.textContent = '重新加载游戏';
  const refresh = doc.createElement('button');
  refresh.type = 'button';
  refresh.textContent = mode === 'floor' ? '重新打开本楼层' : '刷新酒馆';
  status.append(message, retry, refresh);
  if (mode !== 'floor') {
    status.style.cssText = 'position:fixed;inset:3.5rem .6rem auto auto;z-index:9999;max-width:calc(100% - 1.2rem);' +
      'padding:.55rem .75rem;border:1px solid #65737d;border-radius:.35rem;background:#17222a;color:#fff;' +
      'font:500 .9rem/1.5 system-ui,sans-serif';
  }
  retry.style.marginInlineStart = refresh.style.marginInlineStart = '.6em';

  const loader = createReleaseLoader({
    mode,
    report(state, error) {
      if (state === 'idle' || state === 'ready') {
        status.remove();
        return;
      }
      const failed = state === 'failed';
      status.setAttribute('role', failed ? 'alert' : 'status');
      message.textContent = failed ? '游戏入口加载失败。' : '正在加载游戏入口…';
      retry.hidden = refresh.hidden = !failed;
      if (!status.isConnected) mount.append(status);
      if (failed) console.warn('[Signal VN] 游戏入口加载失败', error);
    },
  });
  retry.addEventListener('click', () => { void loader.run(); });
  refresh.addEventListener('click', () => {
    const frame = mode === 'floor' ? owner.frameElement : null;
    if (frame?.hasAttribute('srcdoc')) frame.srcdoc = frame.getAttribute('srcdoc');
    else doc.defaultView?.location.reload();
  });
  owner.addEventListener('pagehide', () => loader.stop());
  owner.addEventListener('pageshow', event => { if (event.persisted) void loader.run(); });
  void loader.run();
}

if (typeof window !== 'undefined') {
  const key = Symbol.for('signal-vn.release-loader');
  if (!window[key]) {
    window[key] = true;
    installReleaseLoader(window, new URL(import.meta.url).searchParams.get('mode'));
  }
}
