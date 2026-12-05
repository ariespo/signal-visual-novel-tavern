import { portraitMotionDetails, resolveStageFrame, selectPortraitMotion } from './stage-model.mjs';
import { timelineCanvas } from './atlas-timeline.mjs';
import { blinkDurations, createBlinkClock, faceFrameSource, mouthAtTime } from './portrait-performance.mjs';
import { loadPortraitAtlasSource } from './portrait-atlas-source.mjs';
import { mountPortraitStill } from './portrait-still.mjs';
import { loadMediaElement, releaseMediaElement } from './media-access.mjs';
import {
  advancePortraitPlayback, nextPortraitFrame, paintPortrait, portraitMouth, portraitPageWindow, updatePortraitFace, voiceAperture,
} from './portrait-composition.mjs';

function clip(item) {
  const node = document.createElement(item.video ? 'video' : 'img');
  node.crossOrigin = 'anonymous';
  if (item.video) {
    node.playsInline = true;
    node.preload = 'auto';
    node.loop = item.loop;
  } else {
    node.alt = '';
  }
  loadMediaElement(node, item.src);
  return node;
}

function removeClip(node) {
  if (node.tagName === 'VIDEO') {
    node.pause();
    node.removeAttribute('src');
    node.load();
  }
  releaseMediaElement(node);
  node.remove();
}

function fitComposition(canvas, entry) {
  const crop = entry.crop;
  canvas.style.top = crop ? (100 * crop.top / crop.size) + '%' : '';
  canvas.style.left = crop ? '50%' : '';
  canvas.style.right = crop ? 'auto' : '';
  canvas.style.bottom = crop ? 'auto' : '';
  canvas.style.width = crop ? 'auto' : '';
  canvas.style.height = crop ? (100 * entry.height / crop.size) + '%' : '';
  canvas.style.transform = crop ? 'translateX(-50%) scaleX(var(--actor-facing))' : '';
}

function play(node) {
  if (node.tagName === 'VIDEO') node.play().catch(() => {});
}

export function createStage(root, catalog, { emote } = {}) {
  const sprites = new Map();
  const effects = root.querySelector('.stage-effects');
  let effectKey = '';
  let enabled = true;
  let blinkVisible = true;
  let onScreen = true;
  let voice = null;
  let textSpeech = null;
  let textActive = false;
  let animationFrame = 0;
  const loadedFaces = new Set();
  const pendingFaces = new Set();
  const atlases = new Map();
  const atlasPixelBudget = 48 * 1024 * 1024;
  const activeMotionBudget = 32 * 1024 * 1024;
  let cachedAtlasPixels = 0;
  const observedRequests = new WeakSet();
  const onStageRequests = new Set();
  const preparedRequests = new Set();
  const stillRetries = new Map();
  let latestRender;

  function readyStill(sprite) {
    return sprite.stillAtlas?.ready ? { entry: sprite.performanceStill, atlas: sprite.stillAtlas } : sprite.stillFallback;
  }

  function canBlink(sprite) {
    if (!blinkVisible || !sprite.blink?.clock) return false;
    if (sprite.live?.player) return sprite.live.player.hasBlink;
    if (sprite.layer.classList.contains('has-motion')) return false;
    if (sprite.playback?.index != null) return sprite.performanceAction.hasBlink;
    return Boolean(readyStill(sprite)?.entry.hasBlink ||
      loadedFaces.has(sprite.face?.get('closed-0')));
  }

  function trimAtlasCache() {
    if (atlases.size <= 12 && cachedAtlasPixels <= atlasPixelBudget) return;
    const retained = new Set();
    for (const sprite of sprites.values()) {
      retained.add(sprite.stillAtlas);
      retained.add(sprite.stillFallback?.atlas);
      retained.add(sprite.painted?.atlas);
      for (const atlas of sprite.actionPages?.values() ?? []) retained.add(atlas);
    }
    for (const [source, atlas] of atlases) {
      if (atlases.size <= 12 && cachedAtlasPixels <= atlasPixelBudget) break;
      if (retained.has(atlas)) continue;
      atlases.delete(source);
      cachedAtlasPixels -= atlas.pixels;
      atlas.cancel();
    }
  }

  function retryStill(key, delay, visible) {
    const retry = stillRetries.get(key) ?? { attempts: 0, timer: null };
    if (retry.timer || retry.attempts >= 2) return;
    retry.timer = setTimeout(() => {
      retry.timer = null;
      if (!latestRender || !visible()) return;
      retry.attempts++;
      render(...latestRender);
    }, delay);
    stillRetries.set(key, retry);
  }

  function portraitAtlas(entry, retry = false, preferBitmap = false) {
    if (!entry) return null;
    if (atlases.has(entry.src)) {
      const atlas = atlases.get(entry.src);
      atlases.delete(entry.src);
      if (!retry || !atlas.failed || performance.now() - atlas.failedAt < 1000) {
        atlases.set(entry.src, atlas);
        return atlas;
      }
    }
    const { atlasWidth, atlasHeight } = entry.pages?.[0] ?? entry;
    const pixels = atlasWidth * atlasHeight;
    const atlas = { image: null, ready: false, failed: false, pixels, cancel };
    const controller = new AbortController();
    let settled = false;
    const timeout = setTimeout(() => {
      finish(null);
      controller.abort();
    }, 5000);
    function finish(image) {
      if (settled) {
        image?.close?.();
        return;
      }
      settled = true;
      clearTimeout(timeout);
      atlas.image = image;
      atlas.ready = Boolean(image);
      atlas.failed = !image;
      if (!image) {
        atlas.failedAt = performance.now();
        cachedAtlasPixels -= atlas.pixels;
        atlas.pixels = 0;
        if (entry.durationMs === 0) {
          retryStill(entry.src, 1100, () => [...sprites.values()].some(sprite => sprite.stillAtlas === atlas));
        }
      }
      queueFaces();
    }
    function cancel() {
      settled = true;
      clearTimeout(timeout);
      controller.abort();
      atlas.image?.close?.();
      atlas.image = null;
    }
    atlases.set(entry.src, atlas);
    cachedAtlasPixels += pixels;
    loadPortraitAtlasSource(entry.src, controller.signal, preferBitmap).then(finish, () => finish(null));
    return atlas;
  }

  function primePerformance(entry, action) {
    if (!entry) return;
    if (!action) {
      portraitAtlas(entry, true);
      return;
    }
    for (const index of portraitPageWindow(entry, 0, activeMotionBudget, 2)) {
      portraitAtlas(entry.pages[index], true, entry.frameRate === 30);
    }
  }

  function prepareComposition(character, variant, expression, action, detail = '', preparing = false, motionQualities) {
    const route = [character, variant, expression, action];
    const key = JSON.stringify([...route, detail, motionQualities]);
    (preparing ? preparedRequests : onStageRequests).add(key);
    const qualities = action ? (motionQualities ?? portraitMotionDetails(catalog, detail))
      : detail === 'tight' ? ['tight', 'close', ''] : detail ? ['close', ''] : [''];
    for (const quality of qualities) {
      const entry = catalog.findPerformance(...route, quality);
      if (entry) {
        // Active motions maintain their own page window. Reopening the first pages
        // on each dialogue step would compete with the pages they are about to paint.
        if (!action || preparing) primePerformance(entry, action);
        return;
      }
      if (!catalog.awaitingPerformance(...route, quality)) {
        const retryIn = !action && !preparing && catalog.performanceRetryIn(...route, quality);
        if (retryIn) retryStill(JSON.stringify([...route, quality]), retryIn + 20, () => onStageRequests.has(key));
        continue;
      }
      const pending = catalog.requestPerformance(...route, quality);
      if (!pending || observedRequests.has(pending)) return;
      observedRequests.add(pending);
      pending.then(performance => {
        if (performance === undefined) return;
        const onStage = onStageRequests.has(key);
        if (!onStage && !preparedRequests.has(key)) return;
        if (!performance) prepareComposition(...route, detail, !onStage, motionQualities);
        else if (!action || !onStage) primePerformance(performance, action);
        if (onStage && latestRender) render(...latestRender);
        else trimAtlasCache();
      });
      return;
    }
  }

  function stageFrame(directions, motion) {
    const view = root.ownerDocument.defaultView;
    const stagePixelHeight = directions.actors?.some(actor => actor?.halfBody)
      ? root.getBoundingClientRect().height * (view?.devicePixelRatio || 1) : 0;
    return resolveStageFrame(directions, catalog, { motion, stagePixelHeight });
  }

  function prepare(directions, { motion = true } = {}) {
    preparedRequests.clear();
    const { actors } = stageFrame(directions, motion);
    for (const actor of actors) {
      prepareComposition(actor.character, actor.variant, actor.expression, '', actor.detail, true);
    }
    for (const actor of actors) {
      if (motion && actor.performanceActionId && !livePortraitAvailable(actor)) {
        prepareComposition(actor.character, actor.variant, actor.expression, actor.performanceActionId,
          actor.motionDetail, true, actor.motionQualities);
      }
    }
    trimAtlasCache();
  }

  function clearPerformance(sprite) {
    sprite.playback = null;
    sprite.actionPages = null;
    sprite.pageWindowStart = null;
    sprite.pageWindowBudget = null;
  }

  function motionPagePlan() {
    const stills = new Set();
    let motions = 0;
    for (const sprite of sprites.values()) {
      if (sprite.stillAtlas) stills.add(sprite.stillAtlas);
      if (sprite.stillFallback) stills.add(sprite.stillFallback.atlas);
      if (sprite.performanceAction && !sprite.performanceStopped) motions++;
    }
    let available = atlasPixelBudget;
    for (const atlas of stills) available -= atlas.pixels;
    return {
      budget: Math.max(0, Math.min(available, activeMotionBudget)) / Math.max(1, motions),
      concurrent: motions > 1,
    };
  }

  function actionFrame(sprite, entry, now, { budget, concurrent }) {
    const playback = sprite.playback ??= { index: null, due: null, stalledAt: null };
    const next = nextPortraitFrame(entry, playback.index);
    let readiness = 'ready';
    if (next !== null) {
      if (sprite.pageWindowStart !== next || sprite.pageWindowBudget !== budget) {
        const previous = sprite.actionPages;
        const pages = sprite.actionPages = new Map();
        for (const page of portraitPageWindow(entry, next, budget)) {
          pages.set(page, previous?.get(page) ?? portraitAtlas(entry.pages[page], playback.index === null, entry.frameRate === 30));
        }
        sprite.pageWindowStart = next;
        sprite.pageWindowBudget = budget;
      }
      const atlas = sprite.actionPages.get(entry.frames[next].page ?? 0);
      const openingPage = playback.index === null && [...sprite.actionPages.values()][1];
      const holdingOpening = openingPage && !openingPage.ready && !openingPage.failed &&
        (playback.stalledAt === null || now - playback.stalledAt < 450);
      readiness = atlas.failed ? 'failed' : atlas.ready && !holdingOpening ? 'ready' : 'waiting';
    }
    const readyFrame = concurrent
      ? index => sprite.actionPages?.get(entry.frames[index].page ?? 0)?.ready
      : undefined;
    const step = advancePortraitPlayback(entry, playback, now, readiness, readyFrame);
    if (step === 'finished') {
      sprite.performanceStopped = true;
      clearPerformance(sprite);
      return null;
    }
    if (playback.index === null) return null;
    const frame = entry.frames[playback.index];
    // Retain the drawn page until a later frame is ready. The future window can move past it.
    const atlas = sprite.actionPages.get(frame.page ?? 0) ?? sprite.painted?.atlas;
    return { index: playback.index, atlas };
  }

  function composePortrait(sprite, now, pagePlan, mouth, eyes, legacyBlink, speaksText) {
    const action = enabled && !sprite.performanceStopped && sprite.performanceAction;
    const sample = action && actionFrame(sprite, action, now, pagePlan);
    if (sprite.stillAtlas?.ready) sprite.stillFallback = null;
    const still = readyStill(sprite);
    const entry = sample ? action : still?.entry;
    const atlas = sample?.atlas ?? still?.atlas;

    if (!atlas?.ready || (!sample && (sprite.layer.classList.contains('has-motion') || legacyBlink))) {
      sprite.layer.classList.remove('has-composition');
      return null;
    }

    if (!sprite.canvas) {
      const canvas = document.createElement('canvas');
      canvas.className = 'stage-actor-composition';
      canvas.setAttribute('aria-hidden', 'true');
      sprite.context = canvas.getContext('2d');
      if (!sprite.context) return null;
      sprite.canvas = canvas;
      sprite.layer.append(canvas);
    }

    if (sample && sprite.motion) stopAction(sprite);
    const index = sample?.index ?? 0;
    const frame = entry.frames[index];
    // Sample the first mouth shape as soon as an atlas is drawable, even if the next tick is late.
    if (speaksText && (frame.mouth[1] || frame.mouth[2]) && textSpeech.start?.()) {
      mouth = textSpeech.shape();
    }
    const appliedMouth = portraitMouth(frame, mouth, eyes);
    const appliedEyes = eyes === 'closed' && (frame.blink?.[appliedMouth] || frame.blink?.[0]) ? 'closed' : 'open';
    const painted = sprite.painted ??= {};
    const sameBody = painted.entry === entry && painted.frame === frame && painted.atlas === atlas;
    if (!sameBody) {
      const { canvas } = sprite;
      if (canvas.width !== entry.width) canvas.width = entry.width;
      if (canvas.height !== entry.height) canvas.height = entry.height;
      if (painted.entry !== entry) fitComposition(canvas, entry);
      paintPortrait(sprite.context, atlas.image, frame, appliedMouth, appliedEyes, painted);
      painted.entry = entry;
      painted.frame = frame;
      painted.atlas = atlas;
    } else if (painted.mouth !== appliedMouth || painted.eyes !== appliedEyes) {
      updatePortraitFace(sprite.context, atlas.image, frame, painted.mouth, painted.eyes, appliedMouth, appliedEyes);
    }
    painted.mouth = appliedMouth;
    painted.eyes = appliedEyes;
    sprite.layer.classList.add('has-composition');
    return appliedMouth;
  }

  function preloadFace(file) {
    if (pendingFaces.has(file) || loadedFaces.has(file)) return;
    pendingFaces.add(file);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.fetchPriority = 'high';
    image.addEventListener('load', () => {
      releaseMediaElement(image);
      pendingFaces.delete(file);
      loadedFaces.add(file);
      queueFaces();
    }, { once: true });
    image.addEventListener('error', () => {
      releaseMediaElement(image);
      pendingFaces.delete(file);
    }, { once: true });
    loadMediaElement(image, file);
  }

  function refreshFaces(now) {
    const pagePlan = motionPagePlan();
    const voiceMouth = enabled && voice ? mouthAtTime(voice, voice.clock()) : 0;
    const canSpeak = enabled && blinkVisible && onScreen;
    for (const [id, sprite] of sprites) {
      const { face, blink, layer, base } = sprite;
      const eyes = blink?.clock?.(now, enabled && canBlink(sprite)) ?? 'open';
      const speaksVoice = id === voice?.actor;
      const speaksText = canSpeak && !speaksVoice && id === textSpeech?.actor;
      const live = sprite.live;
      const legacyMouthReady = face && !layer.classList.contains('has-motion') &&
        (loadedFaces.has(face.get('open-2')) || loadedFaces.has(face.get('open-5')));
      if (speaksText && (live?.player || legacyMouthReady)) textSpeech.start?.();
      const mouth = speaksVoice ? voiceMouth : speaksText ? textSpeech.shape() : 0;
      const legacyMouth = speaksVoice ? mouth : [0, 2, 5][mouth];
      if (live?.player) {
        try {
          const visible = enabled && blinkVisible;
          if (live.appliedActor !== live.actor || live.mouth !== legacyMouth || live.eyes !== eyes ||
              live.visible !== visible || live.onScreen !== onScreen) {
            live.player.update(live.actor, { mouth: legacyMouth, eyes, visible, onScreen });
            live.appliedActor = live.actor;
            live.mouth = legacyMouth;
            live.eyes = eyes;
            live.visible = visible;
            live.onScreen = onScreen;
          }
          if (enabled) {
            if (!layer.classList.contains('has-live-portrait')) layer.classList.add('has-live-portrait');
            if (layer.dataset.eyes !== eyes) layer.dataset.eyes = eyes;
            if (layer.dataset.mouth !== String(mouth)) layer.dataset.mouth = String(mouth);
            continue;
          }
          layer.classList.remove('has-live-portrait');
        } catch {
          fallBackFromLive(sprite, live);
        }
      }
      const selected = face && (!sprite.detailedStill || eyes !== 'open' || legacyMouth !== 0)
        ? faceFrameSource(face, eyes, legacyMouth) : null;
      const file = loadedFaces.has(selected) ? selected : base;
      sprite.showStill(file, sprite.expressionStill, sprite.neutralStill);
      if (layer.dataset.eyes !== eyes) layer.dataset.eyes = eyes;
      const atlasMouth = speaksVoice ? voiceAperture(mouth) : mouth;
      const composedMouth = composePortrait(
        sprite, now, pagePlan, atlasMouth, eyes, eyes !== 'open' && loadedFaces.has(selected), speaksText,
      );
      const showsLegacy = !layer.classList.contains('has-motion') && loadedFaces.has(selected);
      const shownMouth = composedMouth ?? (showsLegacy ? mouth : 0);
      if (layer.dataset.mouth !== String(shownMouth)) layer.dataset.mouth = String(shownMouth);
    }
    textActive = canSpeak && Boolean(textSpeech) && textSpeech.active?.() !== false;
    trimAtlasCache();
  }

  function updateFaces(now) {
    animationFrame = 0;
    refreshFaces(now);
    scheduleFaces();
  }

  function queueFaces() {
    if (!animationFrame) animationFrame = requestAnimationFrame(updateFaces);
  }

  function scheduleFaces() {
    const speaking = voice?.actor ?? (textActive ? textSpeech.actor : null);
    if (!enabled || ![...sprites].some(([id, sprite]) =>
      canBlink(sprite) ||
      (id === speaking && (sprite.live?.player || sprite.face || sprite.performanceStill || sprite.performanceAction)) ||
      (!sprite.performanceStopped && sprite.performanceAction))) {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      return;
    }
    queueFaces();
  }

  function stopAction(sprite) {
    clearTimeout(sprite.timer);
    if (sprite.motion) removeClip(sprite.motion);
    sprite.motion = null;
    sprite.layer.classList.remove('has-motion');
  }

  function closeLivePortrait(sprite) {
    const live = sprite.live;
    if (!live) return;
    sprite.live = null;
    live.controller.abort();
    sprite.layer.classList.remove('has-live-portrait');
    live.canvas.remove();
    disposeLivePlayer(live.player);
  }

  function disposeLivePlayer(player) {
    try {
      player?.dispose();
    } catch {
      // The fallback remains usable even if the renderer has already lost its context.
    }
  }

  function fallBackFromLive(sprite, live) {
    if (sprite.live !== live) return;
    sprite.liveFailed = true;
    closeLivePortrait(sprite);
    queueMicrotask(() => {
      if (latestRender && sprites.get(live.actor.id) === sprite) render(...latestRender);
    });
  }

  function livePortraitAvailable(actor) {
    if (!emote) return false;
    const current = sprites.get(actor.id);
    if (current?.liveFailed && current.character === actor.character && current.variant === actor.variant) return false;
    return emote.canRender(actor);
  }

  function useLivePortrait(sprite, actor, performanceKey) {
    if (!enabled || !livePortraitAvailable(actor)) {
      closeLivePortrait(sprite);
      return false;
    }

    const liveActor = { ...actor, performanceKey };
    if (sprite.live) {
      sprite.live.actor = liveActor;
      return true;
    }
    if (!onScreen) return false;

    const canvas = document.createElement('canvas');
    canvas.className = 'stage-actor-live';
    canvas.setAttribute('aria-hidden', 'true');
    sprite.layer.append(canvas);
    const controller = new AbortController();
    const live = { canvas, controller, actor: liveActor, player: null };
    sprite.live = live;
    const onContextLost = () => fallBackFromLive(sprite, live);
    canvas.addEventListener('webglcontextlost', onContextLost, { signal: controller.signal });
    canvas.addEventListener('contextlost', onContextLost, { signal: controller.signal });
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) return emote.create(canvas, live.actor, { signal: controller.signal });
    }).then(player => {
      if (sprite.live !== live) {
        disposeLivePlayer(player);
        return;
      }
      if (!player) {
        fallBackFromLive(sprite, live);
        return;
      }
      live.player = player;
      queueFaces();
    }).catch(() => fallBackFromLive(sprite, live));
    return true;
  }

  function render(directions, options = {}) {
    const { cue, animate = true, audio = false, volume = .55, voice: speech = null, textSpeech: text = null } = options;
    if (latestRender?.[1].cue !== cue) {
      preparedRequests.clear();
      for (const retry of stillRetries.values()) clearTimeout(retry.timer);
      stillRetries.clear();
    }
    latestRender = [directions, options];
    onStageRequests.clear();
    enabled = animate;
    voice = speech;
    textSpeech = text;
    const frame = stageFrame(directions, animate);
    const present = new Set(frame.actors.map(({ id }) => id));

    for (const [id, sprite] of sprites) {
      if (present.has(id)) continue;
      stopAction(sprite);
      closeLivePortrait(sprite);
      releaseMediaElement(sprite.still);
      sprite.layer.remove();
      sprites.delete(id);
    }

    for (const actor of frame.actors) {
      prepareComposition(actor.character, actor.variant, actor.expression, '', actor.detail);
    }
    for (const actor of frame.actors) {
      let sprite = sprites.get(actor.id);
      if (!sprite) {
        const layer = document.createElement('div');
        layer.className = 'stage-actor';
        layer.dataset.actor = actor.id;
        const still = document.createElement('img');
        still.className = 'stage-actor-still';
        still.alt = '';
        layer.append(still);
        root.append(layer);
        sprites.set(actor.id, sprite = { layer, still, showStill: mountPortraitStill(still) });
      }
      const { layer } = sprite;
      layer.style.setProperty('--actor-x', actor.x + '%');
      layer.style.setProperty('--actor-y', actor.y + '%');
      layer.style.setProperty('--actor-scale', actor.scale);
      layer.style.setProperty('--actor-anchor-offset', actor.anchorOffset + '%');
      layer.style.setProperty('--actor-facing', actor.flip ? -1 : 1);
      layer.style.zIndex = String(200 + actor.z);
      layer.dataset.speaking = String(Boolean(directions.focus && actor.focused));
      sprite.base = actor.still;
      sprite.expressionStill = actor.expressionStill;
      sprite.neutralStill = actor.neutralStill;
      sprite.detailedStill = actor.detailedStill;
      if (sprite.character !== actor.character || sprite.variant !== actor.variant) {
        stopAction(sprite);
        closeLivePortrait(sprite);
        sprite.liveFailed = false;
        sprite.character = actor.character;
        sprite.variant = actor.variant;
        sprite.stillFallback = null;
        sprite.stillAtlas = null;
        sprite.performanceStill = null;
        sprite.key = '';
        sprite.performanceKey = null;
        sprite.performanceAction = null;
        clearPerformance(sprite);
        sprite.performanceActionId = null;
        sprite.blink = null;
      }
      if (sprite.detail !== actor.detail) {
        sprite.detail = actor.detail;
        sprite.key = '';
        stopAction(sprite);
      }
      if (sprite.playback?.index != null && (sprite.performanceAction?.crop && actor.motionDetail !== 'tight' ||
          actor.motionQualities && !actor.motionQualities.includes(sprite.performanceAction.detail))) {
        sprite.performanceStopped = true;
        clearPerformance(sprite);
      }
      if (!sprite.blink || sprite.blink.index !== actor.blink || sprite.blink.cue !== cue) {
        const duration = blinkDurations[actor.blink];
        sprite.blink = { index: actor.blink, cue, clock: duration ? createBlinkClock(duration) : null };
      }
      if (sprite.face !== actor.face) {
        sprite.face = actor.face;
        if (sprite.face) {
          for (const eyes of ['open', 'closed']) preloadFace(faceFrameSource(actor.face, eyes, 0));
        }
      }
      if (enabled && sprite.face && (voice?.actor === actor.id || textSpeech?.actor === actor.id)) {
        for (const file of sprite.face.values()) preloadFace(file);
      }
      const performanceKey = actor.performanceKey ?? (actor.performanceActionId
        ? (actor.actionCue ?? cue) + ':' + actor.performanceActionId
        : null);
      if (performanceKey != null && sprite.performanceKey !== performanceKey) {
        sprite.performanceKey = performanceKey;
        sprite.performanceStopped = false;
        sprite.pendingPerformanceCue = cue;
        clearPerformance(sprite);
        stopAction(sprite);
      }
      if (sprite.performanceStill !== actor.performanceStill || sprite.stillAtlas?.failed) {
        const previous = sprite.expression === actor.expression && readyStill(sprite);
        sprite.stillFallback = previous && (!previous.entry.crop || actor.detail === 'tight') ? previous : null;
        sprite.performanceStill = actor.performanceStill;
        sprite.stillAtlas = portraitAtlas(actor.performanceStill, true);
      }

      if (useLivePortrait(sprite, actor, performanceKey)) {
        sprite.expression = actor.expression;
        sprite.performanceActionId = actor.performanceActionId ?? sprite.performanceActionId;
        sprite.performanceAction = null;
        clearPerformance(sprite);
        if (sprite.motion) {
          stopAction(sprite);
          sprite.key = '';
        }
        continue;
      }
      if (enabled && actor.performanceActionId) {
        prepareComposition(actor.character, actor.variant, actor.expression, actor.performanceActionId,
          actor.motionDetail, false, actor.motionQualities);
      }
      let performanceAction = actor.performanceAction;
      if (performanceKey != null) {
        sprite.performanceActionId = actor.performanceActionId;
      } else if (enabled && !actor.stopAction && !sprite.performanceStopped) {
        if (sprite.expression !== actor.expression || (sprite.pendingPerformanceCue != null && sprite.pendingPerformanceCue !== cue &&
            sprite.playback?.index == null && !layer.classList.contains('has-motion'))) {
          sprite.performanceStopped = true;
          clearPerformance(sprite);
        } else if (sprite.performanceActionId) {
          prepareComposition(actor.character, actor.variant, actor.expression, sprite.performanceActionId,
            actor.motionDetail, false, actor.motionQualities);
          performanceAction = selectPortraitMotion(
            catalog, actor.character, actor.variant, actor.expression, sprite.performanceActionId,
            actor.motionDetail, actor.motionQualities,
          );
        }
      }
      sprite.expression = actor.expression;
      if (sprite.performanceAction !== performanceAction && sprite.playback?.index == null) {
        clearPerformance(sprite);
        sprite.performanceAction = performanceAction;
      }
      if (!enabled || actor.stopAction) {
        sprite.performanceStopped = true;
        clearPerformance(sprite);
        stopAction(sprite);
        continue;
      }
      if (actor.performanceAction) {
        if (sprite.motion) stopAction(sprite);
        continue;
      }
      if (!actor.action || (performanceKey != null && sprite.performanceStopped)) continue;
      const key = (actor.actionCue ?? cue) + ':' + actor.action.src;
      if (sprite.key === key) continue;
      sprite.key = key;
      stopAction(sprite);
      const motion = clip(actor.action);
      motion.className = 'stage-actor-motion';
      if (actor.action.nativeCrop) motion.classList.add('uses-native-crop');
      if (actor.action.video) motion.muted = true;
      sprite.motion = motion;
      layer.append(motion);
      const finish = () => {
        if (sprite.motion !== motion) return;
        stopAction(sprite);
        refreshFaces(performance.now());
        scheduleFaces();
      };
      const ready = () => {
        if (sprite.motion !== motion) return;
        layer.classList.remove('has-composition');
        layer.classList.add('has-motion');
        play(motion);
        if (!actor.action.loop && actor.action.durationMs) {
          sprite.timer = setTimeout(finish, actor.action.durationMs);
        }
      };
      motion.addEventListener(actor.action.video ? 'loadeddata' : 'load', ready, { once: true });
      motion.addEventListener('error', finish, { once: true });
      motion.addEventListener('ended', finish, { once: true });
    }

    refreshFaces(performance.now());
    scheduleFaces();

    const nextEffectKey = JSON.stringify([cue, frame.effects.map((effect) => [effect.id, effect.src, Boolean(effect.timeline)])]);
    if (effectKey !== nextEffectKey) {
      for (const old of [...effects.children]) removeClip(old);
      for (const effect of frame.effects) {
        const node = effect.timeline
          ? timelineCanvas(effect.timeline, {
            loop: effect.loop, onEnd: effect.kind === 'particle' ? removeClip : undefined,
          })
          : clip(effect);
        node.className = 'stage-effect';
        node.style.zIndex = effect.front ? '2000' : '5';
        node.style.opacity = effect.opacity;
        node.style.mixBlendMode = effect.blend;
        if (effect.video) {
          node.muted = !effect.playAudio || !audio || !volume;
          node.volume = volume;
          node.dataset.sound = String(effect.playAudio);
          node.addEventListener('loadeddata', () => {
            if (node.parentNode === effects) play(node);
          }, { once: true });
          if (!effect.loop) node.addEventListener('ended', () => removeClip(node), { once: true });
        }
        effects.append(node);
      }
      effectKey = nextEffectKey;
    }
    for (const video of effects.querySelectorAll('video')) {
      video.volume = volume;
      video.muted = video.dataset.sound !== 'true' || !audio || !volume;
    }
  }

  function setBlinkVisible(visible, { onScreen: shown = onScreen } = {}) {
    if (blinkVisible === visible && onScreen === shown) return;
    blinkVisible = visible;
    onScreen = shown;
    refreshFaces(performance.now());
    scheduleFaces();
  }

  if (emote) {
    root.ownerDocument.defaultView?.addEventListener('pagehide', event => {
      if (!event.persisted) for (const sprite of sprites.values()) closeLivePortrait(sprite);
    });
  }

  return { render, prepare, setBlinkVisible };
}
