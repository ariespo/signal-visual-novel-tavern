import { findPlayableTavernFloor, readLatestTavernStatData } from '../game/tavern-floor.mjs';
import { createRouteWorldbookSync } from '../game/tavern-route-worldbook.mjs';
import { createHostArchive } from './host-archive.mjs';
import { createHostInput } from './host-input.mjs';
import { updateOpeningPlayerName } from './host-opening.mjs';
import { defaultTavernMediaBase, resolveTavernMediaBase } from './media-base.mjs';
import { createStageStartup } from './stage-startup.mjs';

const PANEL_ID = 'signal-vn-fullscreen';
const LAUNCHER_ID = 'signal-vn-launcher';
const OPEN_ID = 'signal-vn-open';
const HIDE_LAUNCHER_ID = 'signal-vn-hide-launcher';
const REVEAL_LAUNCHER_ID = 'signal-vn-reveal-launcher';
const CHAT_MASK = 'data-signal-vn-muted';
const COMPOSER_MASK = 'data-signal-vn-composer-hidden';
const disposeKey = Symbol.for('signal-vn.fullscreen.dispose');
const startupKey = Symbol.for('signal-vn.fullscreen.startup');
const mediaBase = await resolveTavernMediaBase(defaultTavernMediaBase);
const gameTitle = '命运石之门：非决定论的恋爱函数';
const launcherTitle = '开启非决定论的恋爱函数世界线';
const entry = new URL('../tavern-entry.mjs', import.meta.url).href;

const css = `
  #chat[${CHAT_MASK}] {
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  [${COMPOSER_MASK}] { display: none !important; }
  #${PANEL_ID} {
    position: fixed;
    inset: var(--signal-vn-top, 0px) 0 var(--signal-vn-bottom, 0px);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    z-index: 60;
    background: #101820;
    color: #f0f3f5;
  }
  #${PANEL_ID}[hidden], #${LAUNCHER_ID}[hidden], #${REVEAL_LAUNCHER_ID}[hidden],
  #${OPEN_ID} img[hidden] { display: none !important; }
  #${PANEL_ID} .signal-vn-controls {
    display: flex;
    flex-wrap: wrap;
    gap: .35rem;
    align-items: center;
    justify-content: flex-end;
    padding: .25rem .65rem;
    border-bottom: 1px solid #45515b;
  }
  #${PANEL_ID} .signal-vn-startup-status {
    margin-inline-end: auto;
    font: .85rem/1.35 system-ui, sans-serif;
  }
  #${PANEL_ID} iframe {
    display: block;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    border: 0;
  }
  #${LAUNCHER_ID} {
    position: fixed;
    inset: var(--signal-vn-top, 0px) 0 var(--signal-vn-bottom, 0px);
    display: grid;
    place-items: center;
    padding: .8rem;
    z-index: 60;
    pointer-events: none;
  }
  #${LAUNCHER_ID} .signal-vn-launch-card {
    display: grid;
    justify-items: center;
    gap: .5rem;
    width: min(100%, 54rem, var(--signal-vn-launch-width, 54rem));
  }
  #${OPEN_ID} {
    position: relative;
    isolation: isolate;
    display: grid;
    align-items: end;
    width: 100%;
    aspect-ratio: 16 / 9;
    padding: 0;
    overflow: hidden;
    border: 1px solid #f3d0dd;
    border-radius: .55rem;
    background: radial-gradient(ellipse at 50% 20%, #f4bccb 0%, #6a455f 58%, #23131e 100%);
    box-shadow: 0 1rem 3rem #150a16a0;
    color: #fff7f4;
    text-align: center;
    cursor: pointer;
    pointer-events: auto;
  }
  #${OPEN_ID} img, #${OPEN_ID}::after {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  #${OPEN_ID} img { z-index: 0; display: block; object-fit: cover; }
  #${OPEN_ID}::after {
    z-index: 1;
    content: '';
    background: linear-gradient(to bottom, transparent 53%, #1e0a16a0 82%, #1e0a16ed);
  }
  #${OPEN_ID} span {
    position: relative;
    z-index: 2;
    padding: .55em .3em .65em;
    font: 700 clamp(1.25rem, 3.7vw, 3.25rem)/1.25 'Noto Serif CJK SC', 'Songti SC', SimSun, serif;
    letter-spacing: .08em;
    text-shadow: 0 2px 7px #210c1b;
    text-wrap: balance;
  }
  #${OPEN_ID}:hover, #${OPEN_ID}:focus-visible {
    border-color: #fff2f6;
    box-shadow: 0 1rem 3rem #150a16d0;
  }
  #${OPEN_ID}:focus-visible, #${LAUNCHER_ID} button:focus-visible, #${REVEAL_LAUNCHER_ID}:focus-visible {
    outline: 3px solid #ffd7e8;
    outline-offset: 3px;
  }
  #${LAUNCHER_ID}[data-compact="true"] .signal-vn-launch-card { width: min(100%, 26rem); }
  #${LAUNCHER_ID}[data-compact="true"] #${OPEN_ID} { aspect-ratio: auto; }
  #${LAUNCHER_ID}[data-compact="true"] #${OPEN_ID} span { font-size: 1.2rem; }
  #${REVEAL_LAUNCHER_ID} {
    position: fixed;
    top: var(--signal-vn-reveal-top, .4rem);
    left: 50%;
    transform: translateX(-50%);
    z-index: 60;
  }
  #${PANEL_ID} button, #${HIDE_LAUNCHER_ID}, #${REVEAL_LAUNCHER_ID} {
    padding: .32rem .65rem;
    border: 1px solid #57616b;
    border-radius: .3rem;
    background: #1e2b35;
    color: #f0f3f5;
    font: 500 .9rem/1.25 system-ui, sans-serif;
    cursor: pointer;
    pointer-events: auto;
  }
  #${PANEL_ID} button:hover, #${HIDE_LAUNCHER_ID}:hover, #${REVEAL_LAUNCHER_ID}:hover { background: #2d3d4b; }
`;

function escapeHtmlAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const gameDocument = (entryUrl) => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${gameTitle}</title>
  <script>
    (() => {
      const bridge = window.frameElement.signalVnReader;
      window.getCurrentMessageId = bridge.getCurrentMessageId;
      window.getChatMessages = bridge.getChatMessages;
      window.getSignalVnChatId = bridge.getChatId;
      window.getSignalVnPlayerName = bridge.getPlayerName;
      window.getSignalVnLatestMessageId = bridge.getLatestMessageId;
      window.getSignalVnLatestStatData = bridge.getLatestStatData;
      window.getSignalVnArchive = bridge.getArchive;
      window.refreshSignalVnFloor = bridge.refreshFloor;
      window.branchSignalVnChat = bridge.branchChat;
      window.sendSignalVnMessage = bridge.sendUserMessage;
      window.recoverSignalVnMessage = bridge.recoverUserMessage;
      window.isSignalVnMessageBusy = bridge.isMessageBusy;
      window.retrySignalVnStartup = bridge.retryStartup;
      window.addEventListener('signal-vn-ready', bridge.ready, { once: true });
      window.addEventListener('signal-vn-startup-failed', event => bridge.fail(event.detail?.message), { once: true });
      document.addEventListener('error', event => {
        if (event.target?.id === 'signal-vn-runtime') bridge.fail('游戏脚本加载失败。');
      }, true);
      window.Mvu = { getMvuData: bridge.getMvuData };
    })();
  <\/script>
</head>
<body>
  <div data-signal-vn data-vn-mode="fullscreen" data-vn-media-base="${escapeHtmlAttribute(mediaBase)}">
    <p role="status">${launcherTitle}</p>
  </div>
  <script id="signal-vn-runtime" type="module" src="${escapeHtmlAttribute(entryUrl)}"><\/script>
</body>
</html>`;

function getChatId() {
  const context = globalThis.SillyTavern;
  const id = context?.getCurrentChatId?.() ?? context?.chatId;
  return typeof id === 'string' && id ? id : null;
}

function getCharacterId() {
  const id = globalThis.SillyTavern?.characterId;
  return id != null ? String(id) : null;
}

function getPlayerName() {
  try {
    const name = typeof substitudeMacros === 'function' ? substitudeMacros('{{user}}') : '';
    if (name && name !== '{{user}}') return name;
  } catch {
    // The host can still be initializing its macro registry.
  }
  return globalThis.SillyTavern?.name1;
}

function getGenerate() {
  const context = globalThis.SillyTavern;
  if (context?.onlineStatus === 'no_connection') throw new Error('请先在酒馆连接生成服务。');
  if (typeof context?.generate === 'function') return () => context.generate('normal', { automatic_trigger: true });
  if (typeof triggerSlash === 'function') return () => triggerSlash('/trigger await=true');
}

async function runNativeSlash(command) {
  if (typeof triggerSlash === 'function') return triggerSlash(command);
  const context = globalThis.SillyTavern;
  if (typeof context?.executeSlashCommandsWithOptions === 'function') {
    return (await context.executeSlashCommandsWithOptions(command))?.pipe;
  }
  throw new Error('酒馆未提供原生聊天分支命令。');
}

function maskElement(node, attribute) {
  const inert = node.inert;
  const attributes = [[attribute, node.getAttribute(attribute)], ['aria-hidden', node.getAttribute('aria-hidden')]];
  node.setAttribute(attribute, '');
  node.setAttribute('aria-hidden', 'true');
  node.inert = true;
  return () => {
    node.inert = inert;
    for (const [name, value] of attributes) {
      if (value === null) node.removeAttribute(name);
      else node.setAttribute(name, value);
    }
  };
}

function latestFloor(after = -1) {
  try {
    const last = getLastMessageId();
    if (!Number.isSafeInteger(last) || last < 0) return null;
    for (let end = last; end > after; end -= 50) {
      const start = Math.max(after + 1, end - 49);
      const range = start === end ? end : `${start}-${end}`;
      // TavernHelper's visibility filter drops replies with an omitted is_system flag.
      const messages = getChatMessages(range, { role: 'assistant' });
      const floor = findPlayableTavernFloor(messages);
      if (floor?.messageId > after) return floor;
    }
  } catch {
    // The host may swap or clear the message list while a chat is loading.
  }
  return null;
}

function mountGame(host, doc, ownerFrame, onInvalidated, onCardLeft) {
  const earlier = doc.getElementById(PANEL_ID);
  if (earlier && typeof earlier[disposeKey] !== 'function') throw new Error('酒馆中已有另一个舞台入口。');
  earlier?.[disposeKey]();

  const panel = doc.createElement('section');
  panel.id = PANEL_ID;
  panel.setAttribute('aria-label', gameTitle);
  panel.hidden = true;
  const controls = doc.createElement('div');
  controls.className = 'signal-vn-controls';
  const startupStatus = doc.createElement('span');
  startupStatus.className = 'signal-vn-startup-status';
  startupStatus.setAttribute('role', 'status');
  startupStatus.hidden = true;
  const retryFrame = doc.createElement('button');
  retryFrame.type = 'button';
  retryFrame.textContent = '重试加载';
  retryFrame.hidden = true;
  const close = doc.createElement('button');
  close.type = 'button';
  close.textContent = '返回聊天';
  const launcher = doc.createElement('div');
  launcher.id = LAUNCHER_ID;
  launcher.hidden = true;
  const card = doc.createElement('div');
  card.className = 'signal-vn-launch-card';
  const open = doc.createElement('button');
  open.type = 'button';
  open.id = OPEN_ID;
  open.setAttribute('aria-controls', PANEL_ID);
  const cover = doc.createElement('img');
  cover.alt = '';
  cover.hidden = true;
  cover.draggable = false;
  cover.crossOrigin = 'anonymous';
  const title = doc.createElement('span');
  title.textContent = launcherTitle;
  open.append(cover, title);
  const hideLauncher = doc.createElement('button');
  hideLauncher.type = 'button';
  hideLauncher.id = HIDE_LAUNCHER_ID;
  hideLauncher.textContent = '隐藏入口';
  hideLauncher.setAttribute('aria-controls', LAUNCHER_ID);
  const revealLauncher = doc.createElement('button');
  revealLauncher.type = 'button';
  revealLauncher.id = REVEAL_LAUNCHER_ID;
  revealLauncher.textContent = '显示游戏入口';
  revealLauncher.setAttribute('aria-controls', LAUNCHER_ID);
  revealLauncher.hidden = true;
  const frame = doc.createElement('iframe');
  frame.title = gameTitle;
  const style = doc.createElement('style');
  style.textContent = css;

  controls.append(startupStatus, retryFrame, close);
  panel.append(controls, frame);
  card.append(open, hideLauncher);
  launcher.append(card);
  const layoutEvents = new AbortController();
  const stopEvents = [];
  let characterId = getCharacterId();
  let activeChatId = getChatId();
  let nativeGenerating = doc.body.dataset.generating === 'true';
  let generationActive = false;
  let snapshot = nativeGenerating ? null : latestFloor();
  let chat;
  let composer;
  let nav;
  let restoreMask;
  let restoreComposerMask;
  let nativeFocus;
  let disposed = false;
  let view = 'launcher';
  let dirtyLayout = 0;
  let dirtyFloor = 0;
  let pendingReset = false;
  let mvuReadTimeout = 0;
  let frameStartup = 'idle';
  let frameAttempt = 0;
  let frameTimeout = 0;
  let frameFailure;

  const isHostGenerating = () => generationActive || doc.body.dataset.generating === 'true';
  const hostInput = createHostInput({
    getChatId,
    getTextarea: () => doc.querySelector('#send_textarea'),
    isHostBusy: isHostGenerating,
    onBusy: busy => {
      if (!busy) syncFloorNow();
      tellGame('signal-vn-submit-state', { busy });
    },
    append: typeof createChatMessages === 'function'
      ? (message, submissionId) => createChatMessages([{
        role: 'user', message, extra: { signal_vn_submission: submissionId },
      }]) : null,
    getChatMessages,
    remove: typeof deleteChatMessages === 'function'
      ? ids => deleteChatMessages(ids, { refresh: 'affected' }) : null,
    getGenerate,
    getLastMessageId,
    waitForReply,
  });
  const hostArchive = createHostArchive({
    getChatId, getLastMessageId, getChatMessages, isBusy: hostInput.isBusy, runSlash: runNativeSlash,
  });
  const routeWorldbook = createRouteWorldbookSync({
    getChatId,
    isBusy: isHostGenerating,
    scheduleFallback: (fn, ms) => host.setTimeout(fn, ms),
    cancelFallback: id => host.clearTimeout(id),
  });

  const resizeObserver = typeof host.ResizeObserver === 'function' ? new host.ResizeObserver(scheduleLayout) : null;
  const hostObserver = new host.MutationObserver(() => {
    if (ownerFrame && !ownerFrame.isConnected) {
      onInvalidated();
    } else if (!chat?.isConnected || !composer?.isConnected || !nav?.isConnected) {
      scheduleLayout();
    }
    const generating = doc.body.dataset.generating === 'true';
    if (nativeGenerating && !generating) generationActive = false;
    nativeGenerating = generating;
    hostInput.refreshBusy();
  });
  panel[disposeKey] = onInvalidated;

  const reader = {
    getCurrentMessageId: () => snapshot?.messageId ?? -1,
    getChatMessages: id => snapshot && id === snapshot.messageId ? [{ message: snapshot.message }] : [],
    getChatId: () => activeChatId,
    getPlayerName,
    getLatestMessageId: hostArchive.getLatestMessageId,
    getLatestStatData: () => !disposed && !pendingReset && activeChatId && getChatId() === activeChatId
      ? readLatestTavernStatData() : null,
    getArchive: hostArchive.getArchive,
    refreshFloor: syncFloorNow,
    branchChat: async (expectedChatId, messageId, expectedText) => {
      if (disposed || panel.hidden || pendingReset || getChatId() !== activeChatId) {
        throw new Error('当前游戏会话不可用。');
      }
      const branch = await hostArchive.branch(expectedChatId, messageId, expectedText);
      syncFloorNow();
      return branch;
    },
    isMessageBusy: () => hostInput.isBusy() || hostArchive.isBranching(),
    sendUserMessage: async text => {
      if (panel.hidden || pendingReset || getChatId() !== activeChatId) throw new Error('当前游戏会话不可用。');
      if (hostArchive.isBranching()) throw new Error('正在创建时间线分支。');
      return hostInput.send(text);
    },
    recoverUserMessage: async (failureId, action) => {
      if (panel.hidden || pendingReset || getChatId() !== activeChatId) throw new Error('当前游戏会话不可用。');
      if (hostArchive.isBranching()) throw new Error('正在创建时间线分支。');
      return hostInput.recover(failureId, action);
    },
    getMvuData: ({ type, message_id } = {}) => {
      if (type !== 'message' || !snapshot || message_id !== snapshot.messageId) return null;
      try {
        return globalThis.Mvu?.getMvuData?.({ type, message_id }) ?? null;
      } catch {
        return null;
      }
    },
  };

  function startGameFrame() {
    if (disposed || frameStartup === 'loading' || frameStartup === 'ready') return;
    const attempt = ++frameAttempt;
    const current = () => !disposed && attempt === frameAttempt;
    frameStartup = 'loading';
    startupStatus.textContent = '世界线加载中…';
    startupStatus.hidden = false;
    retryFrame.hidden = true;
    const fail = message => {
      if (!current() || frameStartup !== 'loading') return;
      host.clearTimeout(frameTimeout);
      frameStartup = 'failed';
      startupStatus.textContent = typeof message === 'string' && message ? message : '游戏加载失败。';
      retryFrame.hidden = false;
    };
    frame.signalVnReader = Object.freeze({
      ...reader,
      retryStartup: () => { if (current()) startGameFrame(); },
      ready: () => {
        if (!current()) return;
        host.clearTimeout(frameTimeout);
        frameStartup = 'ready';
        startupStatus.hidden = retryFrame.hidden = true;
        scheduleFloor();
        tellGame('signal-vn-visibility', { visible: !panel.hidden });
      },
      fail,
    });
    const url = new URL(entry);
    if (attempt > 1) url.searchParams.set('signal-vn-retry', `${Date.now()}-${attempt}`);
    frameFailure = fail;
    watchFrameStartup();
    frame.srcdoc = gameDocument(url.href);
  }

  function watchFrameStartup() {
    host.clearTimeout(frameTimeout);
    frameTimeout = host.setTimeout(() => frameFailure('游戏加载超时。'), 50000);
  }

  function tellGame(name, detail) {
    const child = frame.contentWindow;
    if (child && typeof child.CustomEvent === 'function') {
      child.dispatchEvent(new child.CustomEvent(name, { detail }));
    }
  }

  function syncLayout() {
    dirtyLayout = 0;
    const nextChat = doc.querySelector('#chat');
    const textarea = doc.querySelector('#send_textarea');
    const nextComposer = textarea?.closest('#form_sheld') ?? textarea?.closest('#send_form')
      ?? doc.querySelector('#form_sheld, #send_form');
    const headers = [...doc.querySelectorAll('#top-bar, #top-settings-holder')];
    const nextNav = headers.reduce((lowest, node) =>
      node.getBoundingClientRect().bottom > (lowest?.getBoundingClientRect().bottom ?? 0) ? node : lowest, headers[0]);
    if (nextChat !== chat) {
      restoreMask?.();
      restoreMask = null;
      chat = nextChat;
    }
    if (nextComposer !== composer) {
      restoreComposerMask?.();
      restoreComposerMask = null;
      nativeFocus = null;
    }
    if (nextComposer !== composer || nextNav !== nav) {
      resizeObserver?.disconnect();
      composer = nextComposer;
      nav = nextNav;
      if (composer) resizeObserver?.observe(composer);
      if (nav) resizeObserver?.observe(nav);
    }

    const navRect = nav?.getBoundingClientRect();
    const viewportTop = host.visualViewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (host.visualViewport?.height ?? host.innerHeight);
    const top = Math.max(viewportTop, navRect?.height ? navRect.bottom : chat?.getBoundingClientRect().top ?? 0);
    const bottom = Math.max(0, host.innerHeight - viewportBottom);
    const availableHeight = viewportBottom - top;
    const room = availableHeight >= 104;
    const wasVisible = !panel.hidden;
    panel.style.setProperty('--signal-vn-top', `${top}px`);
    panel.style.setProperty('--signal-vn-bottom', `${bottom}px`);
    launcher.style.setProperty('--signal-vn-top', `${top}px`);
    launcher.style.setProperty('--signal-vn-bottom', `${bottom}px`);
    launcher.style.setProperty('--signal-vn-launch-width', `${Math.max(0, availableHeight - 64) * 16 / 9}px`);
    launcher.dataset.compact = String(availableHeight < 230);
    revealLauncher.style.setProperty('--signal-vn-reveal-top', `${room ? top + 6 : viewportTop + 6}px`);
    panel.hidden = view !== 'game' || !room;
    launcher.hidden = view !== 'launcher' || !room;
    revealLauncher.hidden = !panel.hidden || !launcher.hidden;
    if (panel.hidden && launcher.hidden) {
      restoreMask?.();
      restoreComposerMask?.();
      restoreMask = restoreComposerMask = null;
    } else {
      if (chat) restoreMask ??= maskElement(chat, CHAT_MASK);
      if (composer && !restoreComposerMask) {
        if (composer.contains(doc.activeElement)) nativeFocus = doc.activeElement;
        restoreComposerMask = maskElement(composer, COMPOSER_MASK);
      }
    }
    if (wasVisible !== !panel.hidden) tellGame('signal-vn-visibility', { visible: !panel.hidden });
  }

  function scheduleLayout() {
    if (!disposed && !dirtyLayout) dirtyLayout = host.requestAnimationFrame(syncLayout);
  }

  function setView(nextView) {
    view = nextView;
    if (dirtyLayout) host.cancelAnimationFrame(dirtyLayout);
    syncLayout();
    const focus = view === 'game' ? close : view === 'launcher' ? open
      : nativeFocus?.isConnected && !nativeFocus.closest('[inert], [hidden]') ? nativeFocus : revealLauncher;
    if (!focus.closest('[hidden]')) focus.focus({ preventScroll: true });
    if (view === 'chat') nativeFocus = null;
  }

  function syncFloor() {
    dirtyFloor = 0;
    const id = getChatId();
    const reset = pendingReset || (id !== null && id !== activeChatId);
    pendingReset = false;
    if (id !== null) activeChatId = id;
    if (reset) {
      generationActive = false;
      snapshot = isHostGenerating() ? null : latestFloor();
    } else if (!hostInput.isBusy()) {
      snapshot = latestFloor();
    }
    if (snapshot && !isHostGenerating()) void routeWorldbook.sync(snapshot);
    tellGame('signal-vn-floor-change', { reset });
  }

  async function waitForReply({ readReplies, active }) {
    // Some hosts finish generation before their final message is visible to TavernHelper.
    let idleUntil;
    while (active()) {
      if (isHostGenerating()) {
        idleUntil = undefined;
      } else {
        const reply = findPlayableTavernFloor(readReplies());
        if (reply) {
          snapshot = reply;
          void routeWorldbook.sync(snapshot);
          tellGame('signal-vn-floor-change', { reset: false });
          return true;
        }
        const now = performance.now();
        idleUntil ??= now + 1500;
        if (now >= idleUntil) return false;
      }
      await new Promise(resolve => host.setTimeout(resolve, 50));
    }
    return false;
  }

  function scheduleFloor() {
    if (!disposed && !dirtyFloor) dirtyFloor = host.requestAnimationFrame(syncFloor);
  }

  function syncFloorNow() {
    if (disposed) return;
    if (dirtyFloor) host.cancelAnimationFrame(dirtyFloor);
    syncFloor();
  }

  function chatChanged(id) {
    if (disposed) return;
    const current = getCharacterId();
    if (characterId !== null && current !== null && characterId !== current) {
      onCardLeft();
      return;
    }
    characterId ??= current;
    const nextId = typeof id === 'string' && id ? id : getChatId();
    if (nextId !== activeChatId) {
      pendingReset = true;
      if (nextId !== null) activeChatId = nextId;
      generationActive = false;
      hostInput.chatChanged();
    } else if (!hostInput.isBusy()) {
      pendingReset = true;
    }
    scheduleFloor();
    scheduleLayout();
  }

  function mvuUpdated() {
    scheduleFloor();
    // The update event may run before the snapshot is committed to the message store.
    clearTimeout(mvuReadTimeout);
    mvuReadTimeout = setTimeout(scheduleFloor, 150);
  }

  function subscribe(name, callback) {
    if (!name || typeof eventOn !== 'function') return;
    const subscription = eventOn(name, callback);
    if (typeof subscription?.stop === 'function') stopEvents.push(() => subscription.stop());
  }

  function attachMvu() {
    if (disposed || !globalThis.Mvu) return;
    subscribe(Mvu.events?.VARIABLE_INITIALIZED, mvuUpdated);
    subscribe(Mvu.events?.VARIABLE_UPDATE_ENDED, mvuUpdated);
    mvuUpdated();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    layoutEvents.abort();
    clearTimeout(mvuReadTimeout);
    host.clearTimeout(frameTimeout);
    if (dirtyLayout) host.cancelAnimationFrame(dirtyLayout);
    if (dirtyFloor) host.cancelAnimationFrame(dirtyFloor);
    hostObserver.disconnect();
    resizeObserver?.disconnect();
    hostInput.dispose();
    routeWorldbook.dispose();
    tellGame('signal-vn-visibility', { visible: false });
    restoreMask?.();
    restoreComposerMask?.();
    panel.remove();
    launcher.remove();
    revealLauncher.remove();
    style.remove();
    for (const stop of stopEvents) stop();
  }

  const { signal } = layoutEvents;
  close.addEventListener('click', () => setView('chat'), { signal });
  retryFrame.addEventListener('click', startGameFrame, { signal });
  open.addEventListener('click', () => {
    if (frameStartup === 'idle') startGameFrame();
    else if (frameStartup === 'ready') tellGame('signal-vn-open-title');
    setView('game');
  }, { signal });
  hideLauncher.addEventListener('click', () => setView('chat'), { signal });
  revealLauncher.addEventListener('click', () => setView(view === 'game' ? 'game' : 'launcher'), { signal });
  cover.addEventListener('load', () => { cover.hidden = false; }, { signal });
  cover.src = new URL('launcher-art.png', mediaBase).href;
  frame.addEventListener('load', () => {
    scheduleFloor();
    tellGame('signal-vn-visibility', { visible: !panel.hidden });
    hostInput.refreshBusy(true);
  }, { signal });
  doc.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing &&
       (panel.contains(doc.activeElement) || launcher.contains(doc.activeElement))
      && !doc.querySelector('dialog[open]')) {
      setView('chat');
    }
  }, { signal });
  host.addEventListener('resize', scheduleLayout, { signal });
  host.visualViewport?.addEventListener('resize', scheduleLayout, { signal });
  host.visualViewport?.addEventListener('scroll', scheduleLayout, { signal });
  hostObserver.observe(doc.body, { childList: true, subtree: true, attributeFilter: ['data-generating'] });
  const events = globalThis.tavern_events ?? {};
  for (const name of [events.MESSAGE_RECEIVED, events.MESSAGE_SENT, events.USER_MESSAGE_RENDERED,
    events.CHARACTER_MESSAGE_RENDERED, events.MESSAGE_SWIPED,
    events.MESSAGE_UPDATED, events.MESSAGE_EDITED, events.MESSAGE_DELETED,
    events.CHARACTER_FIRST_MESSAGE_SELECTED]) {
    subscribe(name, scheduleFloor);
  }
  subscribe(events.CHAT_CHANGED, chatChanged);
  subscribe(events.GENERATION_AFTER_COMMANDS || events.GENERATION_STARTED, (type, _params, dryRun) => {
    if (dryRun || type === 'quiet') return;
    generationActive = true;
    hostInput.refreshBusy();
  });
  for (const name of [events.GENERATION_STOPPED, events.GENERATION_ENDED]) {
    subscribe(name, () => {
      generationActive = false;
      scheduleFloor();
      hostInput.refreshBusy();
    });
  }
  if (globalThis.Mvu) attachMvu();
  else if (typeof waitGlobalInitialized === 'function') {
    Promise.resolve(waitGlobalInitialized('Mvu')).then(attachMvu, () => {});
  }
  if (typeof setChatMessages === 'function' && activeChatId !== null) {
    const initialChat = activeChatId;
    const isCurrent = () => !disposed && initialChat === getChatId() && characterId === getCharacterId() && !isHostGenerating();
    void updateOpeningPlayerName({ getLastMessageId, getChatMessages, setChatMessages, isCurrent })
      .then(changed => { if (changed && isCurrent()) syncFloorNow(); })
      .catch(error => console.warn('开场白称呼更新失败', error));
  }
  doc.head.append(style);
  doc.body.append(panel, launcher, revealLauncher);
  try {
    syncLayout();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    dispose,
    pause() {
      host.clearTimeout(frameTimeout);
    },
    resume() {
      if (frameStartup === 'loading') watchFrameStartup();
      scheduleLayout();
      scheduleFloor();
    },
  };
}

function runStageOwner() {
  const host = window.parent;
  if (host === window || window[startupKey]) return;
  const doc = host.document;
  const ownerFrame = window.frameElement;
  let boundCharacter = getCharacterId();
  if (!ownerFrame) return;

  const lifetime = new AbortController();
  const { signal } = lifetime;
  let notice;
  let noticeText;
  let noticeRetry;
  let stopWatchingCard;
  function onBoundCard() {
    const current = getCharacterId();
    boundCharacter ??= current;
    return boundCharacter === null || current === null || boundCharacter === current;
  }
  function clearReport() {
    notice?.remove();
    notice = null;
  }
  function showNotice(message, canRetry) {
    if (!doc.body || !ownerFrame.isConnected || !onBoundCard()) return;
    if (!notice) {
      notice = doc.createElement('aside');
      Object.assign(notice.style, {
        position: 'fixed', inset: 'auto .75rem 4rem auto', zIndex: '70', maxWidth: 'min(22rem, 90vw)',
        padding: '.65rem', borderRadius: '.3rem', background: '#1e2b35', color: '#f0f3f5',
      });
      noticeText = doc.createElement('span');
      noticeRetry = doc.createElement('button');
      noticeRetry.type = 'button';
      noticeRetry.textContent = '重试游戏入口';
      noticeRetry.addEventListener('click', () => startup.retry(), { signal });
      notice.append(noticeText, ' ', noticeRetry);
      doc.body.append(notice);
    }
    notice.setAttribute('role', canRetry ? 'alert' : 'status');
    noticeText.textContent = message;
    noticeRetry.hidden = !canRetry;
  }
  function stop() {
    lifetime.abort();
    stopWatchingCard?.();
    stopWatchingCard = null;
    startup.stop();
  }
  function watchCard() {
    const event = globalThis.tavern_events?.CHAT_CHANGED;
    if (stopWatchingCard || !event || typeof eventOn !== 'function') return;
    const subscription = eventOn(event, () => {
      if (signal.aborted) return;
      if (!ownerFrame.isConnected) stop();
      else if (onBoundCard()) startup.retry();
      else startup.unmount();
    });
    stopWatchingCard = () => subscription?.stop?.();
  }
  const startup = createStageStartup({
    available: () => {
      if (!ownerFrame.isConnected) {
        stop();
        return false;
      }
      watchCard();
      return onBoundCard() && doc.head && doc.body &&
        typeof getChatMessages === 'function' && typeof getLastMessageId === 'function';
    },
    mount: () => mountGame(host, doc, ownerFrame, stop, startup.unmount),
    schedule: fn => window.setTimeout(fn, 250),
    cancel: timer => window.clearTimeout(timer),
    waiting: () => showNotice('正在等待酒馆助手…', false),
    report: error => {
      if (error) console.warn('游戏入口未能启动。', error);
      showNotice(error ? '游戏入口未能启动。' : '酒馆助手尚未就绪。', true);
    },
    clearReport,
  });
  window[startupKey] = startup;
  window.addEventListener('pagehide', event => event.persisted ? startup.pageHide(true) : stop(), { signal });
  host.addEventListener('pagehide', event => { if (event.persisted) startup.pageHide(true); }, { signal });
  window.addEventListener('pageshow', event => { if (event.persisted) startup.pageShow(); }, { signal });
  host.addEventListener('pageshow', event => { if (event.persisted) startup.pageShow(); }, { signal });
  host.addEventListener('online', startup.retry, { signal });
  startup.retry();
}

if (typeof window !== 'undefined') runStageOwner();
