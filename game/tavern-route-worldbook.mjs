const ROUTE_SPECS = [
  ['kurisu', ['红莉栖线', '牧濑红莉栖线'], /^剧情线[:：]\s*(?:牧濑)?红莉栖线(?:\s|[（(].*)?$/u],
  ['mayuri', ['真由理线', '椎名真由理线'], /^剧情线[:：]\s*(?:椎名)?真由理线(?:\s|[（(].*)?$/u],
  ['moeka', ['萌郁线', '桐生萌郁线'], /^剧情线[:：]\s*(?:桐生)?萌郁线(?:\s|[（(].*)?$/u],
  ['ruka', ['琉华线', '漆原琉华线'], /^剧情线[:：]\s*(?:漆原)?琉华线(?:\s|[（(].*)?$/u],
  ['faris', ['菲莉丝线', '菲莉丝·喵喵线', '秋叶留未穗线'], /^剧情线[:：]\s*(?:菲莉丝(?:·喵喵)?|秋叶留未穗)线(?:\s|[（(].*)?$/u],
  ['suzuha', ['铃羽线', '阿万音铃羽线'], /^剧情线[:：]\s*(?:阿万音)?铃羽线(?:\s|[（(].*)?$/u],
];

const ROUTE_BY_LABEL = new Map(
  ROUTE_SPECS.flatMap(([id, labels]) => labels.map(label => [label, id])),
);

const ROUTE_DEPTH = 4;
const UPDATE_VARIABLE_TAG = /<UpdateVariable(?=[\s/>])/i;

function populatedObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length ? value : null;
}

export function matchRouteEntryId(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  for (const [id, , pattern] of ROUTE_SPECS) {
    if (pattern.test(trimmed)) return id;
  }
  return null;
}

export function resolveRouteSelection(statData) {
  const raw = statData?.全局?.路线;
  if (typeof raw !== 'string') return null;
  const route = raw.trim();
  if (!route) return null;
  if (route === '共通' || route === '共通线') {
    return { mode: 'common', routeId: null, routeName: route };
  }
  const routeId = ROUTE_BY_LABEL.get(route);
  return routeId ? { mode: 'selected', routeId, routeName: route } : null;
}

export function syncRouteEntries(entries, selection) {
  if (!Array.isArray(entries) || !selection) {
    return { entries: Array.isArray(entries) ? entries : [], matched: false, changed: false };
  }

  let matched = false;
  let changed = false;
  const next = entries.map(entry => {
    const entryRoute = matchRouteEntryId(entry?.name);
    if (!entryRoute) return entry;
    matched = true;

    if (selection.mode === 'common') {
      const alreadyCommon = entry.enabled === true && entry.strategy?.type === 'selective';
      if (alreadyCommon) return entry;
      changed = true;
      return {
        ...entry,
        enabled: true,
        strategy: { ...entry.strategy, type: 'selective' },
      };
    }

    if (entryRoute === selection.routeId) {
      const role = entry.position?.role ?? 'system';
      const alreadySelected = entry.enabled === true &&
        entry.strategy?.type === 'constant' &&
        entry.position?.type === 'at_depth' &&
        entry.position?.role === role &&
        entry.position?.depth === ROUTE_DEPTH;
      if (alreadySelected) return entry;
      changed = true;
      return {
        ...entry,
        enabled: true,
        strategy: { ...entry.strategy, type: 'constant' },
        position: {
          ...entry.position,
          type: 'at_depth',
          role,
          depth: ROUTE_DEPTH,
        },
      };
    }

    if (entry.enabled === false) return entry;
    changed = true;
    return { ...entry, enabled: false };
  });

  return { entries: next, matched, changed };
}

export function listActiveWorldbookNames({
  getCharWorldbookNames = globalThis.getCharWorldbookNames,
  getChatWorldbookName = globalThis.getChatWorldbookName,
  getGlobalWorldbookNames = globalThis.getGlobalWorldbookNames,
} = {}) {
  const names = [];
  const push = value => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed && !names.includes(trimmed)) names.push(trimmed);
    }
  };

  if (typeof getCharWorldbookNames === 'function') {
    try {
      const charBooks = getCharWorldbookNames('current');
      push(charBooks?.primary);
      if (Array.isArray(charBooks?.additional)) charBooks.additional.forEach(push);
    } catch {
      // No active character card or worldbook binding is currently open.
    }
  }
  if (typeof getChatWorldbookName === 'function') {
    try {
      push(getChatWorldbookName('current'));
    } catch {
      // Chat worldbook binding is optional.
    }
  }
  if (typeof getGlobalWorldbookNames === 'function') {
    try {
      const globals = getGlobalWorldbookNames();
      if (Array.isArray(globals)) globals.forEach(push);
    } catch {
      // Global worldbook query can fail while host settings initialize.
    }
  }
  return names;
}

export function readFloorStatData(floor, {
  getChatMessages = globalThis.getChatMessages,
  getMvuData = options => globalThis.Mvu?.getMvuData?.(options),
  allowFallback = false,
} = {}) {
  const messageId = floor?.messageId;
  if (!Number.isSafeInteger(messageId) || messageId < 0) return null;

  const readScopedMvu = options => {
    try {
      return populatedObject(getMvuData?.(options)?.stat_data);
    } catch {
      return null;
    }
  };

  const directMvu = readScopedMvu({ type: 'message', message_id: messageId });
  if (directMvu) return directMvu;

  if (typeof getChatMessages === 'function') {
    try {
      const directRow = getChatMessages(messageId)?.[0];
      const rowState = populatedObject(directRow?.data?.stat_data);
      if (rowState) return rowState;
    } catch {
      // Host message store may be mid-transition.
    }
  }

  const awaitingVariableCommit = typeof floor?.message === 'string' && UPDATE_VARIABLE_TAG.test(floor.message);
  if (awaitingVariableCommit && !allowFallback) return null;

  if (typeof getChatMessages === 'function') {
    try {
      for (let end = messageId; end >= 0; end -= 50) {
        const start = Math.max(0, end - 49);
        const range = start === end ? end : `${start}-${end}`;
        const rows = getChatMessages(range)
          .filter(row => !row?.is_hidden && (row?.role === 'assistant' || row?.role === 'user') &&
            Number.isSafeInteger(row.message_id) && row.message_id >= start && row.message_id <= end)
          .sort((a, b) => b.message_id - a.message_id);
        for (const row of rows) {
          const state = populatedObject(row.data?.stat_data) ??
            readScopedMvu({ type: 'message', message_id: row.message_id });
          if (state) return state;
        }
      }
    } catch {
      // Ignore transient chat read errors during session switches.
    }
  }

  return readScopedMvu({ type: 'chat' });
}

export function createRouteWorldbookSync({
  getWorldbook = globalThis.getWorldbook,
  replaceWorldbook = globalThis.replaceWorldbook,
  updateWorldbookWith = globalThis.updateWorldbookWith,
  getCharWorldbookNames = globalThis.getCharWorldbookNames,
  getChatWorldbookName = globalThis.getChatWorldbookName,
  getGlobalWorldbookNames = globalThis.getGlobalWorldbookNames,
  getChatMessages = globalThis.getChatMessages,
  getMvuData = options => globalThis.Mvu?.getMvuData?.(options),
  getChatId = () => globalThis.SillyTavern?.getCurrentChatId?.() ?? globalThis.SillyTavern?.chatId ?? null,
  isBusy = () => false,
  scheduleFallback = (fn, ms) => setTimeout(fn, ms),
  cancelFallback = id => clearTimeout(id),
  fallbackDelayMs = 350,
} = {}) {
  let disposed = false;
  let running = false;
  let queued = null;
  let fallbackTimer = null;
  const isCurrent = request => !disposed && request.chatId === getChatId();

  function clearTimer() {
    if (fallbackTimer !== null) {
      cancelFallback(fallbackTimer);
      fallbackTimer = null;
    }
  }

  async function applySelection(selection, request) {
    if (typeof getWorldbook !== 'function') return false;
    const canReplace = typeof replaceWorldbook === 'function';
    const canUpdate = typeof updateWorldbookWith === 'function';
    if (!canReplace && !canUpdate) return false;

    const books = listActiveWorldbookNames({
      getCharWorldbookNames, getChatWorldbookName, getGlobalWorldbookNames,
    });
    let anyUpdated = false;
    for (const bookName of books) {
      if (!isCurrent(request) || isBusy()) return anyUpdated;
      let entries;
      try {
        entries = await getWorldbook(bookName);
      } catch {
        continue;
      }
      const { entries: nextEntries, matched, changed } = syncRouteEntries(entries, selection);
      if (!matched || !changed || !isCurrent(request) || isBusy()) continue;
      try {
        if (canUpdate) {
          await updateWorldbookWith(bookName, current => isCurrent(request) && !isBusy()
            ? syncRouteEntries(current, selection).entries : current);
        } else {
          await replaceWorldbook(bookName, nextEntries);
        }
        anyUpdated = true;
      } catch {
        // Keep playback uninterrupted if the host rejects a concurrent worldbook edit.
      }
    }
    return anyUpdated;
  }

  async function drain() {
    if (running || disposed) return;
    running = true;
    try {
      while (queued && !disposed) {
        const request = queued;
        queued = null;
        if (!isCurrent(request) || isBusy()) continue;
        const statData = readFloorStatData(request.floor, {
          getChatMessages, getMvuData, allowFallback: request.allowFallback,
        });
        if (!statData) {
          if (!request.allowFallback && typeof request.floor?.message === 'string' &&
              UPDATE_VARIABLE_TAG.test(request.floor.message)) {
            clearTimer();
            fallbackTimer = scheduleFallback(() => {
              fallbackTimer = null;
              if (isCurrent(request)) void sync(request.floor, { allowFallback: true });
            }, fallbackDelayMs);
          }
          continue;
        }
        clearTimer();
        const selection = resolveRouteSelection(statData);
        if (selection) await applySelection(selection, request);
      }
    } finally {
      running = false;
    }
  }

  function sync(floor, { allowFallback = false } = {}) {
    if (disposed || !floor || !Number.isSafeInteger(floor.messageId) || floor.messageId < 0) {
      return Promise.resolve();
    }
    const chatId = getChatId();
    clearTimer();
    const sameFloor = queued?.chatId === chatId && queued?.floor.messageId === floor.messageId;
    queued = { floor, chatId, allowFallback: allowFallback || Boolean(sameFloor && queued.allowFallback) };
    return drain();
  }

  function dispose() {
    disposed = true;
    queued = null;
    clearTimer();
  }

  return { sync, dispose };
}
