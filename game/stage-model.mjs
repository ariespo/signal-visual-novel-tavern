import { createNativeFaceCatalog } from './portrait-performance.mjs';
import { assetUrl } from './asset-url.mjs';
import { coversCloseViewport, frameCloseActors } from './close-framing.mjs';

const playable = /\.(?:png|webp|avif|gif|jpe?g|webm|mp4)$/i;
const movie = /\.(?:webm|mp4)$/i;
const safePart = /^[\p{L}\p{M}\p{N}_ .()-]+$/u;

function importedUrl(group, file) {
  if (typeof file !== 'string' || !playable.test(file)) return '';
  const parts = file.split('/');
  if (parts.some((part) => !safePart.test(part) || part === '.' || part === '..')) return '';
  return assetUrl('/assets/imported/' + group + '/' + parts.map(encodeURIComponent).join('/'));
}

function normalizedAction(entry) {
  const src = importedUrl('characters', entry?.src);
  if (!src || !entry.id) return null;
  return {
    id: entry.id, label: entry.label ?? entry.id, src, video: movie.test(src),
    durationMs: Number.isFinite(entry.durationMs) && entry.durationMs > 0 ? entry.durationMs : null,
    loop: Boolean(entry.loop), staticState: entry.durationMs === 0 && !movie.test(src),
    preview: /(?:^|\/)(?:timeline|selector)-\d/.test(entry.src),
    armVisibility: entry.armVisibility,
    nativeCrop: entry.src === 'kurisu/c-lab-coat/nod.webp',
  };
}

function localVariant(id, label, still, actions = []) {
  return { id, label, still, actions: new Map(actions.map((action) => [action.id, action])) };
}

function normalizeTimeline(source, resolveAsset) {
  if (!source || !Array.isArray(source.layers) || !Array.isArray(source.curves) ||
      !(source.width > 0 && source.width <= 4096 && source.height > 0 && source.height <= 4096) ||
      !(source.fps > 0 && source.duration > 0)) return null;
  const sprites = {};
  for (const [id, data] of Object.entries(source.sprites ?? {})) {
    const src = resolveAsset(data.file);
    if (!src || !Array.isArray(data.origin) || data.origin.length !== 2) return null;
    sprites[id] = { src, origin: data.origin };
  }
  return Object.keys(sprites).length ? { ...source, sprites } : null;
}

function performanceKey(character, variant, expression, action, detail = '') {
  return JSON.stringify([character, variant, expression, action, detail]);
}

const performanceFile = /^performance-[a-z0-9-]+\.webp$/;
const importedPerformance = /^\/assets\/imported\/characters\/performances\/performance-[a-z0-9-]+\.webp$/;
const detailPerformance = /^\/assets\/portrait-detail\/performance-[a-z0-9-]+\.webp$/;
const dimension = (value) => Number.isInteger(value) && value > 0 && value <= 4096;
const tightSize = 7168;
const maxTightStillHeight = 2688;
const tightMotionCoverage = 2560 / tightSize;
const sharpMotionSize = 5376;

function normalizePerformance(entry, assetUrl) {
  if (!entry) return null;
  const { character, variant, expression, action, detail = '', width, height, durationMs, frames, loopStartFrame, loopEndFrame, crop, frameRate = 15 } = entry;
  const compactMotion = ['motion', 'tight-motion', 'sharp-motion'].includes(detail);
  if (![character, variant, expression, action].every(value => typeof value === 'string') ||
      !character || !variant || !Number.isInteger(durationMs) || (action ? durationMs <= 0 : durationMs !== 0) ||
      !dimension(width) || !dimension(height) || !Array.isArray(frames) || !frames.length ||
      (!action && (frames.length !== 1 || compactMotion)) ||
      (!compactMotion && !['', 'close', 'tight'].includes(detail)) ||
      frameRate !== (compactMotion ? 30 : 15)) return null;
  const cropSize = detail === 'tight' ? tightSize : detail === 'tight-motion' ? tightSize / 2
    : detail === 'sharp-motion' ? sharpMotionSize : 0;
  if (detail === 'sharp-motion' && (width !== 3072 || height !== 1920)) return null;
  if (cropSize
    ? crop?.size !== cropSize || crop.top !== 0 || !Number.isInteger(crop.left) || crop.left * 2 + width !== crop.size
    : Boolean(crop)) return null;
  const looping = loopStartFrame != null || loopEndFrame != null;
  if (looping && (!action || !Number.isInteger(loopStartFrame) || !Number.isInteger(loopEndFrame) ||
      loopStartFrame < 0 || loopStartFrame >= loopEndFrame || loopEndFrame > frames.length)) return null;
  const pages = entry.pages ?? [{ src: entry.src, atlasWidth: entry.atlasWidth ?? 4096, atlasHeight: entry.atlasHeight ?? 4096 }];
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !page || !assetUrl(page.src) ||
      !dimension(page.atlasWidth) || !dimension(page.atlasHeight))) return null;
  const validTile = (tile, { atlasWidth, atlasHeight }) => {
    if (!Array.isArray(tile) || tile.length !== 6 || !tile.every(value => Number.isInteger(value) && value >= 0)) return false;
    const [sx, sy, w, h, dx, dy] = tile;
    return w > 0 && h > 0 && sx + w <= atlasWidth && sy + h <= atlasHeight && dx + w <= width && dy + h <= height;
  };
  if (!frames.every(frame => {
    const page = frame && Number.isInteger(frame.page ?? 0) && pages[frame.page ?? 0];
    return page && validTile(frame.body, page) && Array.isArray(frame.mouth) && frame.mouth.length === 3 &&
      frame.mouth[0] === null && frame.mouth.every(tile => tile === null || validTile(tile, page)) &&
      (frame.blink === undefined || (Array.isArray(frame.blink) && frame.blink.length === 3 &&
        frame.blink.every(tile => tile === null || validTile(tile, page))));
  })) return null;
  return {
    src: assetUrl(pages[0].src), pages: pages.map(page => ({ ...page, src: assetUrl(page.src) })),
    detail, width, height, durationMs, frames, loopStartFrame, loopEndFrame, crop, frameRate,
    hasBlink: frames.some(frame => frame.blink?.some(Boolean)),
  };
}

export function createStageCatalog({
  local = [], characters = [], effects = [], bundledEffects = [], performances = [], loadPerformance,
  detailAvailable = false, tightDetailAvailable = false, motionDetailAvailable = false, sharpMotionAvailable = false,
} = {}) {
  const getLocal = (name) => local.includes(name) ? assetUrl('/assets/local/' + name) : '';
  const detailPortrait = (character, variant, state) => getLocal(`close-${character}-${variant}-${state}.webp`);
  const recorded = new Map();
  for (const entry of performances) {
    const performance = normalizePerformance(entry, src => performanceFile.test(src) ? getLocal(src) : '');
    if (performance) recorded.set(performanceKey(entry.character, entry.variant, entry.expression, entry.action, performance.detail), performance);
  }
  const findPerformance = (character, variant, expression = '', action = '', detail = '') =>
    recorded.get(performanceKey(character, variant, expression, action, detail)) ?? null;
  const groups = new Map();
  const requests = new Map();
  const retryAfter = new Map();
  const coolingDown = key => (retryAfter.get(key) ?? 0) > Date.now();
  function canLoadPerformance(character, variant, expression, action, detail = '') {
    const model = groups.get(character)?.variants.get(variant);
    return Boolean((!detail || (detail === 'close' && detailAvailable) || (detail === 'tight' && tightDetailAvailable) ||
      (action && motionDetailAvailable && (detail === 'motion' || detail === 'tight-motion')) ||
      (action && sharpMotionAvailable && detail === 'sharp-motion')) &&
      loadPerformance && model?.installed &&
      (!expression || model.actions.get(expression)?.staticState) &&
      (!action || (model.actions.has(action) && !model.actions.get(action).staticState)));
  }
  function requestPerformance(character, variant, expression = '', action = '', detail = '') {
    const key = performanceKey(character, variant, expression, action, detail);
    if (!canLoadPerformance(character, variant, expression, action, detail) || recorded.has(key) || coolingDown(key)) return null;
    if (requests.has(key)) return requests.get(key);
    retryAfter.delete(key);
    const path = detail ? detailPerformance : importedPerformance;
    const pending = Promise.resolve().then(() => loadPerformance(character, variant, expression, action, detail)).then(entry => {
      if (!entry || performanceKey(entry.character, entry.variant, entry.expression, entry.action, entry.detail) !== key) return null;
      const performance = normalizePerformance(entry, src => path.test(src) ? assetUrl(src) : '');
      if (performance) recorded.set(key, performance);
      return performance;
    }).then(performance => {
      requests.set(key, null);
      return performance;
    }, () => {
      requests.delete(key);
      if (detail) {
        retryAfter.set(key, Date.now() + 3000);
        return null;
      }
      return undefined;
    });
    requests.set(key, pending);
    return pending;
  }
  const addGroup = (id, label) => {
    if (!groups.has(id)) groups.set(id, { id, label, variants: new Map() });
    return groups.get(id);
  };
  const currentlyLocal = [
    ['kurisu', '牧濑红莉栖', 'c-lab-coat', '白衣', 'character-kurisu.png', 'character-kurisu-nod.webp',
      ['timeline-001', '表情_照れる', 'portrait-kurisu-coat-shy.webp']],
    ['kurisu', '牧濑红莉栖', 'c', '常服', 'character-kurisu-c.webp', '',
      ['timeline-002', '表情_笑', 'portrait-kurisu-casual-smile.webp']],
    ['mayuri', '椎名真由理', 'b', '常服', 'character-mayuri.webp', 'character-mayuri-action.webp',
      ['timeline-001', '表情_驚き', 'portrait-mayuri-surprise.webp']],
  ];
  for (const [id, label, variant, pose, still, anim, [expression, expressionLabel, portrait]] of currentlyLocal) {
    if (!getLocal(still)) continue;
    const src = getLocal(anim);
    const actions = src
      ? [{ id: 'nod', label: '点头', src, durationMs: id === 'kurisu' ? 1017 : 1200, video: false, loop: false }]
      : [];
    if (getLocal(portrait)) {
      actions.push({ id: expression, label: expressionLabel, src: getLocal(portrait), staticState: true });
    }
    addGroup(id, label).variants.set(variant, localVariant(variant, pose, getLocal(still), actions));
  }
  for (const entry of characters) {
    if (!entry?.id) continue;
    for (const variant of entry.variants ?? []) {
      const still = importedUrl('characters', variant.still);
      if (!still || !variant.id || movie.test(still)) continue;
      const group = addGroup(entry.id, entry.label ?? entry.id);
      const prior = group.variants.get(variant.id);
      const actions = new Map(prior?.actions);
      for (const action of variant.actions ?? []) {
        const ready = normalizedAction(action);
        if (ready && (ready.id !== 'nod' || !prior?.actions.has('nod'))) actions.set(ready.id, ready);
      }
      group.variants.set(variant.id, {
        id: variant.id, label: variant.label ?? variant.id, still, actions,
        armVisibility: variant.armVisibility, installed: true,
      });
    }
  }

  const registeredEffects = new Map();
  const registerEffect = (entry, resolveAsset) => {
    const src = resolveAsset(entry?.src);
    const poster = resolveAsset(entry?.poster);
    const timeline = normalizeTimeline(entry?.timeline, resolveAsset);
    if ((!src && !poster && !timeline) || !entry.id || !['cg', 'particle'].includes(entry.kind)) return;
    registeredEffects.set(entry.id, {
      id: entry.id, label: entry.label ?? entry.id, kind: entry.kind, src, poster, timeline,
      video: movie.test(src), loop: Boolean(entry.loop),
    });
  };
  for (const entry of bundledEffects) registerEffect(entry, getLocal);
  for (const entry of effects) registerEffect(entry, (file) => importedUrl('effects', file));

  const localEffects = [
    ['event-photo', '事件 CG', 'cg', 'event-photo.png', '', false],
    ['event-motion', '事件演出', 'cg', 'event-motion.webm', 'event-motion.png', false],
  ];
  for (const [id, label, kind, file, still, loop] of localEffects) {
    const src = getLocal(file);
    if (src && !registeredEffects.has(id)) registeredEffects.set(id, { id, label, kind, src, poster: getLocal(still), video: movie.test(src), loop });
  }
  return {
    characters: groups, effects: registeredEffects, detailPortrait, findPerformance, requestPerformance,
    awaitingPerformance: (...cue) => {
      const key = performanceKey(...cue);
      return canLoadPerformance(...cue) && requests.get(key) !== null && !coolingDown(key);
    },
    performanceRetryIn: (...cue) => Math.max(0, (retryAfter.get(performanceKey(...cue)) ?? 0) - Date.now()),
    hasPerformances: recorded.size > 0 || Boolean(loadPerformance),
    detailAvailable, tightDetailAvailable, motionDetailAvailable, sharpMotionAvailable,
    nativeFace: createNativeFaceCatalog(local),
  };
}

function inRange(value, fallback, min, max) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function lowerPortraitDetail(detail) {
  return detail === 'tight' ? 'close' : '';
}

export function selectPortraitPerformance(catalog, character, variant, expression, action, detail, minimumDetail = '') {
  const exact = catalog.findPerformance(character, variant, expression, action, detail);
  if (exact || !detail || detail === minimumDetail) return exact;
  return selectPortraitPerformance(catalog, character, variant, expression, action,
    lowerPortraitDetail(detail), minimumDetail);
}

export function portraitMotionDetails(catalog, detail, portraitPixels = 0) {
  if (portraitPixels) {
    // Compare full-portrait coordinates so cropped and uncropped sources use the same scale.
    const acceptable = 1.2;
    const qualities = [];
    if (detail === 'tight') {
      if (catalog.motionDetailAvailable && portraitPixels <= tightSize / 2 * acceptable) qualities.push('tight-motion');
      if (catalog.sharpMotionAvailable && portraitPixels <= sharpMotionSize * acceptable) qualities.push('sharp-motion');
    }
    if (portraitPixels <= 2304 * acceptable) qualities.push('close');
    return qualities;
  }
  const legacy = detail === 'tight' ? ['close', 'tight', ''] : detail ? ['close', ''] : [''];
  if (!catalog.motionDetailAvailable) return legacy;
  return detail === 'tight' ? ['tight-motion', 'motion', ...legacy] : ['motion', ...legacy];
}

export function selectPortraitMotion(catalog, character, variant, expression, action, detail, qualities) {
  for (const quality of qualities ?? portraitMotionDetails(catalog, detail)) {
    const performance = catalog.findPerformance(character, variant, expression, action, quality);
    if (performance) return performance;
  }
  return null;
}

export function resolveStageFrame(directions, catalog, { motion = true, stagePixelHeight = 0 } = {}) {
  const resolvedActors = [];
  const closeActors = [];
  const taken = new Set();
  const authoredActors = directions.actors ?? [];
  for (const [index, actor] of authoredActors.entries()) {
    if (!actor?.id || taken.has(actor.id)) continue;
    const variants = catalog.characters.get(actor.character)?.variants;
    const variant = variants?.get(actor.variant) ?? variants?.values().next().value;
    if (!variant) continue;
    const selected = variant.actions.get(actor.expression);
    const action = variant.actions.get(actor.action);
    const stillState = selected?.staticState ? selected : action?.staticState ? action : null;
    const gesture = action && !action.staticState ? action : null;
    const blink = Number.isInteger(actor.blink) ? inRange(actor.blink, 3, 0, 5) : 3;
    const portrait = {
      id: actor.id, character: actor.character, expression: stillState?.id ?? '', variant: variant.id,
      performanceActionId: gesture?.id,
      performanceKey: gesture && actor.actionCue != null ? `${actor.actionCue}:${gesture.id}` : undefined,
      x: inRange(actor.x, 50, -20, 120),
      y: inRange(actor.y, 100, 0, 160) + (actor.framingY ?? 0),
      scale: inRange(actor.scale, 1, .1, actor.halfBody ? 6.4 : 2.5),
      anchorOffset: 0,
      z: Math.round(inRange(actor.z, index, -49, 999)),
      flip: Boolean(actor.flip),
      blink,
      actionCue: actor.actionCue,
      stopAction: Boolean(actor.stopAction),
    };
    resolvedActors.push({ actor, portrait, variant, stillState, gesture });
    if (actor.halfBody) closeActors.push({ portrait, fixed: actor.fixedPosition, closeScale: actor.closeScale });
    taken.add(actor.id);
  }
  frameCloseActors(closeActors);
  const focus = taken.has(directions.focus) ? directions.focus : null;
  const actors = resolvedActors.map(({ actor, portrait, variant, stillState, gesture }) => {
    const { character, expression, blink } = portrait;
    const highDetail = actor.highDetail || actor.halfBody;
    const route = [character, variant.id, expression];
    const fullDetail = actor.halfBody || (catalog.detailAvailable && (highDetail || blink)) ? 'close' : '';
    const canCrop = actor.halfBody && catalog.tightDetailAvailable;
    const tightStill = canCrop && catalog.findPerformance(...route, '', 'tight');
    // Try the tallest still crop until the manifest gives the asset's actual coverage.
    const stillCoverage = tightStill ? tightStill.height / tightStill.crop.size : maxTightStillHeight / tightSize;
    const useTightStill = canCrop && coversCloseViewport(portrait, stillCoverage);
    const detail = useTightStill ? 'tight' : fullDetail;
    // Cropped motion has a shorter viewport. In larger groups it is reserved for the focused actor.
    const allowCroppedMotion = closeActors.length <= 2 || portrait.id === focus;
    const motionDetail = canCrop && allowCroppedMotion && coversCloseViewport(portrait, tightMotionCoverage)
      ? 'tight' : fullDetail;
    const portraitPixels = actor.halfBody ? stagePixelHeight * .93 * portrait.scale : 0;
    const motionQualities = portraitPixels ? portraitMotionDetails(catalog, motionDetail, portraitPixels) : undefined;
    const performanceStill = (useTightStill && tightStill) || selectPortraitPerformance(catalog, ...route, '', fullDetail);
    const performanceAction = motion && gesture
      ? selectPortraitMotion(catalog, ...route, gesture.id, motionDetail, motionQualities) : null;
    const detailStill = highDetail && catalog.detailPortrait(character, variant.id, stillState?.id ?? 'still');
    // Imported timeline and selector previews are rendered at 448 px for the catalog.
    const fallbackStill = highDetail && stillState?.preview ? variant.still : stillState?.src || variant.still;
    // A plain motion owns the whole portrait. Keep an authored expression when a composition is absent.
    const pending = !performanceAction && gesture && (motionQualities ?? portraitMotionDetails(catalog, motionDetail))
      .some(quality => catalog.awaitingPerformance(...route, gesture.id, quality));
    let playing = motion && !portraitPixels && !performanceAction && !pending && !(stillState && catalog.hasPerformances) ? gesture : null;
    if (playing && highDetail) {
      const detailAction = catalog.detailPortrait(character, variant.id, playing.id);
      if (performanceStill?.detail || (playing.preview && !detailAction)) playing = null;
      else if (detailAction) playing = { ...playing, src: detailAction, video: false, nativeCrop: false };
    }
    return {
      ...portrait, detail, motionDetail, motionQualities, still: detailStill || fallbackStill, detailedStill: Boolean(detailStill),
      expressionStill: stillState?.src, neutralStill: variant.still,
      performanceStill, performanceAction, pendingPerformanceAction: Boolean(pending), action: playing,
      face: stillState || detail ? null : catalog.nativeFace(character, variant.id),
      focused: !focus || portrait.id === focus,
    };
  });

  const effects = [];
  for (const cue of directions.effects ?? []) {
    const entry = catalog.effects.get(cue?.id);
    if (!entry) continue;
    const src = motion ? entry.src || entry.poster
      : entry.poster || (!entry.video && !/\.(?:gif|webp)$/i.test(entry.src) ? entry.src : '');
    const timeline = motion ? entry.timeline ?? null : null;
    if (!src && !timeline) continue;
    effects.push({
      ...entry, src, timeline, video: motion && !timeline && entry.video, playAudio: Boolean(cue.sound),
      front: cue.layer !== 'behind', opacity: inRange(cue.opacity, 1, 0, 1),
      blend: ['screen', 'lighten'].includes(cue.blend) ? cue.blend : 'normal',
    });
  }
  return { actors, effects };
}
