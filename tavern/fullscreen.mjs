import { findPlayableTavernFloor } from '../game/tavern-floor.mjs';

const PANEL_ID = 'signal-vn-fullscreen';
const OPEN_ID = 'signal-vn-open';
const CHAT_MASK = 'data-signal-vn-muted';
const disposeKey = Symbol.for('signal-vn.fullscreen.dispose');
const mediaBase = 'http://127.0.0.1:47842/';
const entry = new URL('../tavern-entry.mjs', import.meta.url).href;

const css = `
  #chat[${CHAT_MASK}] {
    visibility: hidden !important;
    pointer-events: none !important;
  }
  #${PANEL_ID} {
    position: fixed;
    inset: var(--signal-vn-top, 0px) 0 var(--signal-vn-bottom, 0px);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    z-index: 60;
    background: #101820;
    color: #f0f3f5;
  }
  #${PANEL_ID}[hidden], #${OPEN_ID}[hidden] { display: none !important; }
  #${PANEL_ID} .signal-vn-controls {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding: .25rem .65rem;
    border-bottom: 1px solid #45515b;
  }
  #${PANEL_ID} iframe {
    display: block;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    border: 0;
  }
  #${OPEN_ID} {
    position: fixed;
    top: var(--signal-vn-open-top, .4rem);
    right: .65rem;
    z-index: 60;
  }
  #${PANEL_ID} button, #${OPEN_ID} {
    padding: .32rem .65rem;
    border: 1px solid #57616b;
    border-radius: .3rem;
    background: #1e2b35;
    color: #f0f3f5;
    font: 500 .9rem/1.25 system-ui, sans-serif;
    cursor: pointer;
  }
  #${PANEL_ID} button:hover, #${OPEN_ID}:hover { background: #2d3d4b; }
`;

function escapeHtmlAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const gameDocument = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>回声调度室</title>
  <script>
    (() => {
      const bridge = window.frameElement.signalVnReader;
      window.getCurrentMessageId = bridge.getCurrentMessageId;
      window.getChatMessages = bridge.getChatMessages;
      window.getSignalVnChatId = bridge.getChatId;
      window.Mvu = { getMvuData: bridge.getMvuData };
    })();
  <\/script>
</head>
<body>
  <div data-signal-vn data-vn-mode="fullscreen" data-vn-media-base="${escapeHtmlAttribute(mediaBase)}">
    <p role="status">正在载入回声调度室…</p>
  </div>
  <script type="module" src="${escapeHtmlAttribute(entry)}"><\/script>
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

function latestFloor() {
  try {
    const last = getLastMessageId();
    if (!Number.isSafeInteger(last) || last < 0) return null;
    for (let end = last; end >= 0; end -= 50) {
      const start = Math.max(0, end - 49);
      const range = start === end ? end : `${start}-${end}`;
      const messages = getChatMessages(range, { role: 'assistant', hide_state: 'unhidden' });
      const floor = findPlayableTavernFloor(messages);
      if (floor) return floor;
    }
  } catch {
    // The host may swap or clear the message list while a chat is loading.
  }
  return null;
}

function mountGame() {
  const ownerWindow = window;
  const host = window.parent;
  if (host === ownerWindow || typeof getChatMessages !== 'function' || typeof getLastMessageId !== 'function') return;
  const doc = host.document;
  const ownerFrame = ownerWindow.frameElement;
  const earlier = doc.getElementById(PANEL_ID);
  if (earlier && typeof earlier[disposeKey] !== 'function') return;
  earlier?.[disposeKey]();

  const panel = doc.createElement('section');
  panel.id = PANEL_ID;
  panel.setAttribute('aria-label', '回声调度室');
  panel.hidden = true;
  const controls = doc.createElement('div');
  controls.className = 'signal-vn-controls';
  const close = doc.createElement('button');
  close.type = 'button';
  close.textContent = '返回聊天';
  const open = doc.createElement('button');
  open.type = 'button';
  open.id = OPEN_ID;
  open.textContent = '打开游戏';
  open.setAttribute('aria-controls', PANEL_ID);
  const frame = doc.createElement('iframe');
  frame.title = '回声调度室';
  const style = doc.createElement('style');
  style.textContent = css;

  controls.append(close);
  panel.append(controls, frame);
  doc.head.append(style);
  doc.body.append(panel, open);

  const layoutEvents = new AbortController();
  const stopEvents = [];
  const characterId = getCharacterId();
  let activeChatId = getChatId();
  let snapshot = latestFloor();
  let chat;
  let composer;
  let nav;
  let restoreMask;
  let disposed = false;
  let opened = true;
  let dirtyLayout = 0;
  let dirtyFloor = 0;
  let pendingReset = false;
  let mvuReadTimeout = 0;

  const resizeObserver = new host.ResizeObserver(scheduleLayout);
  const hostObserver = new host.MutationObserver(() => {
    if (ownerFrame && !ownerFrame.isConnected) {
      dispose();
    } else if (!chat?.isConnected || !composer?.isConnected || !nav?.isConnected) {
      scheduleLayout();
    }
  });
  panel[disposeKey] = dispose;

  frame.signalVnReader = Object.freeze({
    getCurrentMessageId: () => snapshot?.messageId ?? -1,
    getChatMessages: id => snapshot && id === snapshot.messageId ? [{ message: snapshot.text }] : [],
    getChatId: () => activeChatId,
    getMvuData: ({ type, message_id } = {}) => {
      if (type !== 'message' || !snapshot || message_id !== snapshot.messageId) return null;
      try {
        return globalThis.Mvu?.getMvuData?.({ type, message_id }) ?? null;
      } catch {
        return null;
      }
    },
  });
  frame.srcdoc = gameDocument;

  function tellGame(name, detail) {
    const child = frame.contentWindow;
    if (child && typeof child.CustomEvent === 'function') {
      child.dispatchEvent(new child.CustomEvent(name, { detail }));
    }
  }

  function maskChat() {
    if (!chat || restoreMask || !opened || panel.hidden) return;
    const keepInert = chat.inert;
    const keepAria = chat.getAttribute('aria-hidden');
    const keepMask = chat.getAttribute(CHAT_MASK);
    const node = chat;
    node.setAttribute(CHAT_MASK, '');
    node.setAttribute('aria-hidden', 'true');
    node.inert = true;
    restoreMask = () => {
      node.inert = keepInert;
      for (const [name, value] of [[CHAT_MASK, keepMask], ['aria-hidden', keepAria]]) {
        if (value === null) node.removeAttribute(name);
        else node.setAttribute(name, value);
      }
      restoreMask = null;
    };
  }

  function syncLayout() {
    dirtyLayout = 0;
    const nextChat = doc.querySelector('#chat');
    const forms = [...doc.querySelectorAll('#form_sheld, #send_form')];
    const nextComposer = forms.find(node => node.getBoundingClientRect().height) ?? forms[0];
    const headers = [...doc.querySelectorAll('#top-bar, #top-settings-holder')];
    const nextNav = headers.reduce((lowest, node) =>
      node.getBoundingClientRect().bottom > (lowest?.getBoundingClientRect().bottom ?? 0) ? node : lowest, headers[0]);
    if (nextChat !== chat) {
      restoreMask?.();
      chat = nextChat;
    }
    if (nextComposer !== composer || nextNav !== nav) {
      resizeObserver.disconnect();
      composer = nextComposer;
      nav = nextNav;
      if (composer) resizeObserver.observe(composer);
      if (nav) resizeObserver.observe(nav);
    }

    // End the overlay above the native composer, including when it grows to multiple lines.
    const navRect = nav?.getBoundingClientRect();
    const composerRect = composer?.getBoundingClientRect();
    const viewportTop = host.visualViewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (host.visualViewport?.height ?? host.innerHeight);
    const top = Math.max(viewportTop, navRect?.height ? navRect.bottom : chat?.getBoundingClientRect().top ?? 0);
    const panelBottom = Math.min(viewportBottom, composerRect?.top ?? viewportBottom);
    const bottom = Math.max(0, host.innerHeight - panelBottom);
    const room = Boolean(chat && composerRect?.height && composerRect.top < viewportBottom && panelBottom - top >= 72);
    const wasVisible = !panel.hidden;
    panel.style.setProperty('--signal-vn-top', `${top}px`);
    panel.style.setProperty('--signal-vn-bottom', `${bottom}px`);
    open.style.setProperty('--signal-vn-open-top', `${top + 6}px`);
    panel.hidden = !opened || !room;
    open.hidden = opened || !room;
    if (panel.hidden) restoreMask?.();
    else maskChat();
    if (wasVisible !== !panel.hidden) tellGame('signal-vn-visibility', { visible: !panel.hidden });
  }

  function scheduleLayout() {
    if (!disposed && !dirtyLayout) dirtyLayout = host.requestAnimationFrame(syncLayout);
  }

  function setOpened(value) {
    opened = value;
    if (dirtyLayout) host.cancelAnimationFrame(dirtyLayout);
    syncLayout();
    const button = value ? close : open;
    if (!button.closest('[hidden]')) button.focus({ preventScroll: true });
  }

  function syncFloor() {
    dirtyFloor = 0;
    const id = getChatId();
    const reset = pendingReset || (id !== null && id !== activeChatId);
    pendingReset = false;
    if (id !== null) activeChatId = id;
    snapshot = latestFloor();
    tellGame('signal-vn-floor-change', { reset });
  }

  function scheduleFloor() {
    if (!disposed && !dirtyFloor) dirtyFloor = host.requestAnimationFrame(syncFloor);
  }

  function chatChanged(id) {
    const current = getCharacterId();
    if (characterId !== null && current !== null && characterId !== current) {
      dispose();
      return;
    }
    if (typeof id === 'string' && id) activeChatId = id;
    pendingReset = true;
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
    if (dirtyLayout) host.cancelAnimationFrame(dirtyLayout);
    if (dirtyFloor) host.cancelAnimationFrame(dirtyFloor);
    hostObserver.disconnect();
    resizeObserver.disconnect();
    tellGame('signal-vn-visibility', { visible: false });
    restoreMask?.();
    panel.remove();
    open.remove();
    style.remove();
    for (const stop of stopEvents) stop();
  }

  const { signal } = layoutEvents;
  close.addEventListener('click', () => setOpened(false), { signal });
  open.addEventListener('click', () => setOpened(true), { signal });
  frame.addEventListener('load', () => {
    scheduleFloor();
    tellGame('signal-vn-visibility', { visible: !panel.hidden });
  }, { signal });
  doc.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !panel.hidden &&
        !doc.querySelector('dialog[open]')) {
      setOpened(false);
    }
  }, { signal });
  host.addEventListener('resize', scheduleLayout, { signal });
  host.visualViewport?.addEventListener('resize', scheduleLayout, { signal });
  host.visualViewport?.addEventListener('scroll', scheduleLayout, { signal });
  ownerWindow.addEventListener('pagehide', dispose, { signal });
  hostObserver.observe(doc.body, { childList: true, subtree: true });
  const events = globalThis.tavern_events ?? {};
  for (const name of [events.MESSAGE_RECEIVED, events.CHARACTER_MESSAGE_RENDERED, events.MESSAGE_SWIPED,
    events.MESSAGE_UPDATED, events.MESSAGE_EDITED, events.MESSAGE_DELETED, events.GENERATION_ENDED,
    events.CHARACTER_FIRST_MESSAGE_SELECTED]) {
    subscribe(name, scheduleFloor);
  }
  subscribe(events.CHAT_CHANGED, chatChanged);
  if (globalThis.Mvu) attachMvu();
  else if (typeof waitGlobalInitialized === 'function') {
    Promise.resolve(waitGlobalInitialized('Mvu')).then(attachMvu, () => {});
  }
  syncLayout();
}

if (typeof window !== 'undefined' && typeof window.$ === 'function') window.$(mountGame);
