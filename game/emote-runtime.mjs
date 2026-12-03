const renderSize = 1536;
const modelFile = /^[a-z0-9_][a-z0-9_.-]*\.emtbytes$/i;
const actorKey = ({ character, variant }) => JSON.stringify([character, variant]);
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;

function labels(value) {
  return new Map(Object.entries(value ?? {}).filter(([, label]) => typeof label === 'string' && label.trim()));
}

function readModel(entry) {
  if (typeof entry?.character !== 'string' || !entry.character ||
      typeof entry.variant !== 'string' || !entry.variant ||
      typeof entry.file !== 'string' || !modelFile.test(entry.file) ||
      typeof entry.idle !== 'string' || !entry.idle.trim()) return null;

  const { mouth, blink } = entry;
  return {
    file: entry.file, idle: entry.idle,
    expressions: labels(entry.expressions), actions: labels(entry.actions),
    scale: entry.scale > 0 ? finite(entry.scale, 1) : 1,
    x: finite(entry.x, 0), y: finite(entry.y, 0),
    mouth: typeof mouth?.name === 'string' && mouth.name &&
      Array.isArray(mouth.values) && mouth.values.length === 6 && mouth.values.every(Number.isFinite) ? mouth : null,
    blink: Array.isArray(blink?.names) && blink.names.length &&
      blink.names.every(name => typeof name === 'string' && name) &&
      Number.isFinite(blink.open) && Number.isFinite(blink.closed) ? blink : null,
  };
}

function untilAborted(promise, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

function loadScript(document, url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.crossOrigin = 'anonymous';
    script.src = url.href;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`E-mote script unavailable: ${url.pathname}`));
    document.head.append(script);
  });
}

async function loadEmotePlayer(document, base) {
  const window = document.defaultView;
  const driver = new URL('driver/', base);
  window.EmoteModule = { ...window.EmoteModule, memoryInitializerPrefixURL: driver.href };
  await loadScript(document, new URL('emotedriver.js', driver));
  await loadScript(document, new URL('emoteplayer.js', driver));
  // Some SDK versions declare EmotePlayer in the classic script's global lexical scope.
  const Player = window.EmotePlayer ??
    (window === globalThis && typeof EmotePlayer === 'function' ? EmotePlayer : null);
  if (typeof Player !== 'function' || typeof Player.setRenderCanvas !== 'function') {
    throw new Error('Unsupported E-mote WebGL driver');
  }
  const renderCanvas = document.createElement('canvas');
  renderCanvas.width = renderCanvas.height = renderSize;
  Player.setRenderCanvas(renderCanvas);
  Player.suspendWhenHide = true;
  return { Player, renderCanvas };
}

function releasePlayer(player) {
  if (typeof player.destroy === 'function') {
    try {
      player.destroy();
      return;
    } catch {
      // Older WebGL SDK builds can throw inside destroy before releasing the model.
    }
  }
  try {
    player.unloadData();
  } catch {
    // Context loss and older SDK versions can interrupt cleanup callbacks.
  }
  try {
    player.canvas = null;
  } catch {
    // The output can already have been detached by the SDK.
  }
}

function checkNames(player, model) {
  const { mainTimelineLabels, diffTimelineLabels, variableList } = player;
  const variables = [model.mouth?.name, ...(model.blink?.names ?? [])].filter(Boolean);
  if (player.initialized === false ||
      (Array.isArray(mainTimelineLabels) && !mainTimelineLabels.includes(model.idle)) ||
      (Array.isArray(diffTimelineLabels) && [...model.expressions.values(), ...model.actions.values()]
        .some(label => !diffTimelineLabels.includes(label))) ||
      (Array.isArray(variableList) && variables.some(name => !variableList.some(variable => variable.label === name)))) {
    throw new Error(`E-mote tracks or variables do not match ${model.file}`);
  }
}

export function createEmoteRuntime(manifest, base, { document = globalThis.document, loadPlayer = loadEmotePlayer } = {}) {
  if (!Array.isArray(manifest?.models)) return null;
  const models = new Map();
  for (const entry of manifest.models) {
    const model = readModel(entry);
    if (model) models.set(actorKey(entry), model);
  }
  if (!models.size) return null;

  let sdk;
  let contextLost = false;
  const outputs = new Set();
  const find = actor => models.get(actorKey(actor));
  function canRender(actor) {
    const model = find(actor);
    return Boolean(!contextLost && model && (!actor.expression || model.expressions.has(actor.expression)) &&
      (!actor.performanceActionId || model.actions.has(actor.performanceActionId)));
  }

  async function getPlayer() {
    const { Player, renderCanvas } = await loadPlayer(document, base);
    renderCanvas?.addEventListener('webglcontextlost', () => {
      contextLost = true;
      for (const canvas of outputs) canvas.dispatchEvent(new document.defaultView.Event('webglcontextlost'));
    }, { once: true });
    return Player;
  }

  async function create(canvas, actor, { signal } = {}) {
    if (!canRender(actor)) throw new Error('No matching E-mote model or cue');
    const model = find(actor);
    const timeout = AbortSignal.timeout(10000);
    const startup = signal ? AbortSignal.any([signal, timeout]) : timeout;
    startup.throwIfAborted();
    const Player = await untilAborted(sdk ??= getPlayer(), startup);
    startup.throwIfAborted();
    if (contextLost) throw new Error('E-mote WebGL context lost');
    canvas.width = canvas.height = renderSize;
    const player = new Player(canvas);
    player.hide = true;
    outputs.add(canvas);
    const loading = (async () => player.promiseLoadDataFromURL(new URL('models/' + model.file, base).href))();
    let disposed = false;
    let expression = '', actionKey = '', mouth, eyes;
    let playing = true, onScreen = true;

    function selectExpression(next) {
      const label = model.expressions.get(next) ?? '';
      if (label === expression) return false;
      player.diffTimelineSlot1 = expression = label;
      return true;
    }

    function selectAction(next, expressionChanged) {
      const label = model.actions.get(next.performanceActionId);
      const key = label ? JSON.stringify([next.performanceKey, label]) : '';
      if (actionKey && (expressionChanged || next.stopAction || (key && key !== actionKey))) {
        player.diffTimelineSlot2 = actionKey = '';
      }
      if (label && key !== actionKey && !next.stopAction) {
        player.diffTimelineSlot2 = label;
        actionKey = key;
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      outputs.delete(canvas);
      releasePlayer(player);
    }

    try {
      await untilAborted(loading, startup);
      startup.throwIfAborted();
      checkNames(player, model);
      player.scale = model.scale;
      player.setCoord(model.x, model.y);
      player.mainTimelineLabel = model.idle;
      selectExpression(actor.expression);
      player.hide = false;
      const window = document.defaultView;
      await untilAborted(new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))), startup);
      startup.throwIfAborted();
    } catch (error) {
      // The SDK can finish a download after the stage has replaced its actor.
      outputs.delete(canvas);
      void loading.then(dispose, dispose).catch(() => {});
      throw error;
    }

    return {
      hasBlink: Boolean(model.blink),
      update(next, face) {
        if (disposed) return;
        const shown = face.onScreen !== false;
        if (onScreen !== shown) {
          onScreen = shown;
          player.hide = !shown;
        }
        if (playing !== face.visible) {
          playing = face.visible;
          player.speed = playing ? 1 : 0;
        }
        if (face.visible) selectAction(next, selectExpression(next.expression));
        const nextMouth = face.visible ? (model.mouth?.values[face.mouth] ?? model.mouth?.values[0]) : model.mouth?.values[0];
        if (model.mouth && mouth !== nextMouth) player.setVariable(model.mouth.name, mouth = nextMouth);
        const nextEyes = face.visible && face.eyes === 'closed' ? model.blink?.closed : model.blink?.open;
        if (model.blink && eyes !== nextEyes) {
          eyes = nextEyes;
          for (const name of model.blink.names) player.setVariable(name, eyes);
        }
      },
      dispose,
    };
  }

  return { canRender, create };
}
