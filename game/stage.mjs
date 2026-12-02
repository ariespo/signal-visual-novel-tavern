import { lowerPortraitDetail, resolveStageFrame, selectPortraitPerformance } from './stage-model.mjs';
import { timelineCanvas } from './atlas-timeline.mjs';
import { blinkDurations, createBlinkClock, faceFrameSource, mouthAtTime } from './portrait-performance.mjs';
import { paintPortrait, portraitFrameIndex, portraitMouth, voiceAperture } from './portrait-composition.mjs';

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
  node.src = item.src;
  return node;
}

function removeClip(node) {
  if (node.tagName === 'VIDEO') {
    node.pause();
    node.removeAttribute('src');
    node.load();
  }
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

export function createStage(root, catalog) {
  const sprites = new Map();
  const effects = root.querySelector('.stage-effects');
  let effectKey = '';
  let enabled = true;
  let blinkVisible = true;
  let voice = null;
  let textSpeech = null;
  let textActive = false;
  let animationFrame = 0;
  const loadedFaces = new Set();
  const pendingFaces = new Set();
  const atlases = new Map();
  const atlasPixelBudget = 32 * 1024 * 1024;
  let cachedAtlasPixels = 0;
  const observedRequests = new WeakSet();
  let latestRender;

  function canBlink(sprite) {
    if (!blinkVisible || !sprite.blink?.clock || sprite.layer.classList.contains('has-motion')) return false;
    if (!sprite.performanceStopped && sprite.actionAtlas?.ready) return sprite.performanceAction.hasBlink;
    return Boolean((sprite.stillAtlas?.ready && sprite.performanceStill.hasBlink) ||
      loadedFaces.has(sprite.face?.get('closed-0')));
  }

  function portraitAtlas(entry) {
    if (!entry) return null;
    if (atlases.has(entry.src)) {
      const atlas = atlases.get(entry.src);
      atlases.delete(entry.src);
      atlases.set(entry.src, atlas);
      return atlas;
    }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const { atlasWidth, atlasHeight } = entry.pages?.[0] ?? entry;
    const pixels = atlasWidth * atlasHeight;
    const atlas = { image, ready: false, pixels };
    atlases.set(entry.src, atlas);
    cachedAtlasPixels += pixels;
    while (atlases.size > 8 || cachedAtlasPixels > atlasPixelBudget) {
      const [oldest, prior] = atlases.entries().next().value;
      atlases.delete(oldest);
      cachedAtlasPixels -= prior.pixels;
    }
    image.addEventListener('load', () => {
      atlas.ready = true;
      refreshFaces(performance.now());
      scheduleFaces();
    }, { once: true });
    image.src = entry.src;
    return atlas;
  }

  function prepareComposition(character, variant, expression, action, detail = '') {
    const route = [character, variant, expression, action];
    const entry = catalog.findPerformance(...route, detail);
    if (entry) return portraitAtlas(entry);
    const fallbackDetail = lowerPortraitDetail(detail);
    if (detail && !catalog.awaitingPerformance(...route, detail)) return prepareComposition(...route, fallbackDetail);
    if (detail) portraitAtlas(selectPortraitPerformance(catalog, ...route, fallbackDetail));
    const pending = catalog.requestPerformance(...route, detail);
    if (!pending || observedRequests.has(pending)) return;
    observedRequests.add(pending);
    pending.then(performance => {
      if (performance === undefined) return;
      if (performance) portraitAtlas(performance);
      else if (detail) prepareComposition(...route, fallbackDetail);
      if (latestRender) render(...latestRender);
    });
  }

  function prepare(directions, { motion = true } = {}) {
    for (const actor of resolveStageFrame(directions, catalog, { motion }).actors) {
      prepareComposition(actor.character, actor.variant, actor.expression, '', actor.detail);
      if (motion && actor.performanceActionId) {
        prepareComposition(actor.character, actor.variant, actor.expression, actor.performanceActionId, actor.detail);
      }
    }
  }

  function composePortrait(sprite, now, mouth, eyes, legacyBlink) {
    const action = enabled && !sprite.performanceStopped && sprite.performanceAction;
    const expired = action && action.loopEndFrame == null && sprite.performanceSince != null &&
      now - sprite.performanceSince >= action.durationMs;
    if (expired) sprite.performanceStopped = true;
    const actionReady = action && !expired && sprite.actionAtlas.ready;
    const entry = actionReady ? action : sprite.performanceStill;
    let atlas = actionReady ? sprite.actionAtlas : sprite.stillAtlas;

    if (!atlas?.ready || (!actionReady && (sprite.layer.classList.contains('has-motion') || legacyBlink))) {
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

    if (actionReady) {
      sprite.performanceSince ??= now;
      if (sprite.motion) stopAction(sprite);
    }
    let index = portraitFrameIndex(entry, actionReady ? now - sprite.performanceSince : 0);
    if (actionReady && entry.pages.length > 1) {
      const page = entry.frames[index].page ?? 0;
      if (page) atlas = portraitAtlas(entry.pages[page]);
      const upcoming = entry.frames[portraitFrameIndex(entry, now - sprite.performanceSince + 200)];
      if (upcoming.page && upcoming.page !== page) portraitAtlas(entry.pages[upcoming.page]);
      if (!atlas.ready) {
        const painted = sprite.paintedEntry === entry;
        index = painted ? sprite.paintedIndex : 0;
        atlas = painted ? sprite.paintedAtlas : sprite.actionAtlas;
      }
    }
    const frame = entry.frames[index];
    const appliedMouth = portraitMouth(frame, mouth, eyes);
    const appliedEyes = eyes === 'closed' && (frame.blink?.[appliedMouth] || frame.blink?.[0]) ? 'closed' : 'open';
    if (sprite.paintedEntry !== entry || sprite.paintedIndex !== index || sprite.paintedMouth !== appliedMouth ||
        sprite.paintedEyes !== appliedEyes || sprite.paintedAtlas !== atlas) {
      const { canvas } = sprite;
      if (canvas.width !== entry.width) canvas.width = entry.width;
      if (canvas.height !== entry.height) canvas.height = entry.height;
      if (sprite.paintedEntry !== entry) fitComposition(canvas, entry);
      paintPortrait(sprite.context, atlas.image, frame, appliedMouth, appliedEyes);
      sprite.paintedEntry = entry;
      sprite.paintedIndex = index;
      sprite.paintedMouth = appliedMouth;
      sprite.paintedEyes = appliedEyes;
      sprite.paintedAtlas = atlas;
    }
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
      pendingFaces.delete(file);
      loadedFaces.add(file);
      refreshFaces(performance.now());
      scheduleFaces();
    }, { once: true });
    image.src = file;
  }

  function refreshFaces(now) {
    const voiceMouth = enabled && voice ? mouthAtTime(voice, voice.clock()) : 0;
    textActive = enabled && Boolean(textSpeech) && textSpeech.active?.() !== false;
    const textMouth = textActive ? textSpeech.shape() : 0;
    for (const [id, sprite] of sprites) {
      const { face, blink, still, layer, base } = sprite;
      const eyes = blink?.clock?.(now, enabled && canBlink(sprite)) ?? 'open';
      const mouth = id === voice?.actor ? voiceMouth : id === textSpeech?.actor ? textMouth : 0;
      const legacyMouth = id === voice?.actor ? mouth : [0, 2, 5][mouth];
      const selected = face && (!sprite.detailedStill || eyes !== 'open' || legacyMouth !== 0)
        ? faceFrameSource(face, eyes, legacyMouth) : null;
      const file = loadedFaces.has(selected) ? selected : base;
      if (still.getAttribute('src') !== file) still.src = file;
      if (layer.dataset.eyes !== eyes) layer.dataset.eyes = eyes;
      const atlasMouth = id === voice?.actor ? voiceAperture(mouth) : mouth;
      const composedMouth = composePortrait(sprite, now, atlasMouth, eyes, eyes !== 'open' && loadedFaces.has(selected));
      const shownMouth = composedMouth ?? mouth;
      if (layer.dataset.mouth !== String(shownMouth)) layer.dataset.mouth = String(shownMouth);
    }
  }

  function updateFaces(now) {
    animationFrame = 0;
    refreshFaces(now);
    scheduleFaces(now);
  }

  function scheduleFaces(now = performance.now()) {
    const speaking = voice?.actor ?? (textActive ? textSpeech.actor : null);
    if (!enabled || ![...sprites].some(([id, sprite]) =>
      canBlink(sprite) ||
      (id === speaking && (sprite.face || sprite.performanceStill || sprite.performanceAction)) ||
      (!sprite.performanceStopped && sprite.performanceAction && sprite.actionAtlas.ready &&
        (sprite.performanceAction.loopEndFrame != null || now - sprite.performanceSince < sprite.performanceAction.durationMs)))) {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      return;
    }
    if (!animationFrame) animationFrame = requestAnimationFrame(updateFaces);
  }

  function stopAction(sprite) {
    clearTimeout(sprite.timer);
    if (sprite.motion) removeClip(sprite.motion);
    sprite.motion = null;
    sprite.layer.classList.remove('has-motion');
  }

  function render(directions, options = {}) {
    const { cue, animate = true, audio = false, volume = .55, voice: speech = null, textSpeech: text = null } = options;
    latestRender = [directions, options];
    enabled = animate;
    voice = speech;
    textSpeech = text;
    const frame = resolveStageFrame(directions, catalog, { motion: animate });
    const present = new Set(frame.actors.map(({ id }) => id));

    for (const [id, sprite] of sprites) {
      if (present.has(id)) continue;
      stopAction(sprite);
      sprite.layer.remove();
      sprites.delete(id);
    }

    for (const actor of frame.actors) {
      prepareComposition(actor.character, actor.variant, actor.expression, '', actor.detail);
      if (enabled && actor.performanceActionId) {
        prepareComposition(actor.character, actor.variant, actor.expression, actor.performanceActionId, actor.detail);
      }
      let sprite = sprites.get(actor.id);
      if (!sprite) {
        const layer = document.createElement('div');
        layer.className = 'stage-actor';
        layer.dataset.actor = actor.id;
        const still = document.createElement('img');
        still.crossOrigin = 'anonymous';
        still.className = 'stage-actor-still';
        still.alt = '';
        layer.append(still);
        root.append(layer);
        sprites.set(actor.id, sprite = { layer, still });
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
      sprite.detailedStill = actor.detailedStill;
      if (sprite.variant !== actor.variant) {
        stopAction(sprite);
        sprite.variant = actor.variant;
        sprite.key = '';
        sprite.performanceKey = null;
        sprite.performanceAction = null;
        sprite.actionAtlas = null;
        sprite.performanceActionId = null;
        sprite.blink = null;
      }
      if (sprite.detail !== actor.detail) {
        sprite.detail = actor.detail;
        sprite.key = '';
        stopAction(sprite);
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
        sprite.performanceSince = null;
        sprite.performanceStopped = false;
        sprite.pendingPerformanceCue = actor.pendingPerformanceAction ? cue : null;
        stopAction(sprite);
      }
      if (sprite.performanceStill !== actor.performanceStill) {
        sprite.performanceStill = actor.performanceStill;
        sprite.stillAtlas = portraitAtlas(actor.performanceStill);
      }

      let performanceAction = actor.performanceAction;
      if (performanceKey != null) {
        sprite.performanceActionId = actor.performanceActionId;
      } else if (enabled && !actor.stopAction && !sprite.performanceStopped) {
        if (sprite.pendingPerformanceCue != null && sprite.pendingPerformanceCue !== cue && sprite.performanceSince == null) {
          sprite.performanceStopped = true;
        } else if (sprite.performanceActionId) {
          prepareComposition(actor.character, actor.variant, actor.expression, sprite.performanceActionId, actor.detail);
          performanceAction = selectPortraitPerformance(
            catalog, actor.character, actor.variant, actor.expression, sprite.performanceActionId,
            actor.detail, actor.performanceStill?.detail,
          );
          if (sprite.expression !== actor.expression) stopAction(sprite);
        }
      }
      sprite.expression = actor.expression;
      if (sprite.performanceAction !== performanceAction) {
        sprite.performanceAction = performanceAction;
        sprite.actionAtlas = portraitAtlas(performanceAction);
      }
      if (!enabled || actor.stopAction) {
        sprite.performanceStopped = true;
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

  function setBlinkVisible(visible) {
    if (blinkVisible === visible) return;
    blinkVisible = visible;
    refreshFaces(performance.now());
    scheduleFaces();
  }

  return { render, prepare, setBlinkVisible };
}
