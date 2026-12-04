import { assetUrl } from './asset-url.mjs';
// E-mote eyeControl pattern durations and the authored face_talk sample positions.
export const portraitFrameRate = 60;
export const blinkDurations = [0, 6, 8, 16, 24, 48];
const mouthSamples = [0, 1, 2, 3, 4, 5];
const faceStyles = new Map([['kurisu/c-lab-coat', 'kurisu'], ['mayuri/b', 'mayuri']]);

function nativeFaceFiles(character, variant, local) {
  const name = faceStyles.get(character + '/' + variant);
  if (!name) return null;
  const frames = new Map();
  for (const eyes of ['open', 'closed']) {
    for (const mouth of mouthSamples) {
      const file = 'actor-face-' + name + '-' + eyes + '-' + mouth + '.webp';
      if (local.has(file)) frames.set(eyes + '-' + mouth, assetUrl('/assets/local/' + file));
    }
  }
  return frames.has('open-0') ? frames : null;
}

export function createNativeFaceCatalog(localFiles) {
  const local = new Set(localFiles);
  const cache = new Map();
  return (character, variant) => {
    const key = character + '/' + variant;
    if (!cache.has(key)) cache.set(key, nativeFaceFiles(character, variant, local));
    return cache.get(key);
  };
}

export function createBlinkClock(duration, random = Math.random) {
  const closedMs = duration * .375 * 1000 / portraitFrameRate;
  let nextBlink;
  let closedUntil = 0;
  const wait = () => 2000 + random() * 2000;

  return (now, active) => {
    if (!active || !closedMs) {
      nextBlink = undefined;
      closedUntil = 0;
      return 'open';
    }
    if (nextBlink === undefined) nextBlink = now + wait();
    else if (now >= nextBlink) {
      closedUntil = now + closedMs;
      nextBlink = now + wait();
    }
    return now < closedUntil ? 'closed' : 'open';
  };
}

// Original envplayer.nut flatVols sums nonoverlapping three-frame groups.
const volumeGroupFrames = 3;
export function sourceVoiceLevels(vols) {
  const levels = [];
  for (let frame = 0; frame < vols.length; frame += volumeGroupFrames) {
    const samples = vols.slice(frame, frame + volumeGroupFrames);
    const sum = samples.reduce((total, sample) => total + (Number.isFinite(sample) ? sample : 0), 0);
    levels.push(Math.trunc(sum / volumeGroupFrames));
  }
  return levels;
}

export function mouthAtTime(cue, seconds) {
  if (!cue || !Number.isFinite(seconds) || seconds < 0) return 0;
  const frame = Math.floor(seconds * portraitFrameRate);
  if (frame < (cue.startFrame ?? 0) || frame >= (cue.stopFrame ?? cue.levels.length * volumeGroupFrames)) return 0;
  const value = cue.levels[Math.floor(frame / volumeGroupFrames)];
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(5, value));
}

export function faceFrameSource(frames, eyes, mouth) {
  return frames.get(eyes + '-' + mouth)
    ?? frames.get('open-' + mouth)
    ?? frames.get(eyes + '-0')
    ?? frames.get('open-0');
}

const speechApertures = [1, 2, 1, 0];

export function textMouthTimeline(text) {
  const runs = [];
  let durationMs = 0;
  for (const run of text.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu) ?? []) {
    if (/[\p{L}\p{N}]/u.test(run)) {
      const start = durationMs;
      durationMs += [...run].length * 100;
      runs.push({ start, end: durationMs });
    } else {
      durationMs += /[。！？.!?…]/u.test(run) ? 240 : /[，、,；;：:]/u.test(run) ? 140 : 50;
    }
  }
  if (!runs.length) durationMs = 0;
  return {
    durationMs,
    shapeAt(elapsed) {
      const run = runs.find(({ start, end }) => elapsed >= start && elapsed < end);
      return run ? speechApertures[Math.floor((elapsed - run.start) / 180) % speechApertures.length] : 0;
    },
  };
}

export function createTextSpeech(actor, text, now = () => performance.now()) {
  const timeline = textMouthTimeline(text);
  let started = null;
  let pausedAt = null;
  let stopped = false;
  const elapsed = () => started === null ? 0 : (pausedAt ?? now()) - started;
  const remaining = () => stopped ? 0 : Math.max(0, timeline.durationMs - elapsed());
  const active = () => started !== null && pausedAt === null && remaining() > 0;
  return {
    actor,
    active,
    remaining,
    shape: () => active() ? timeline.shapeAt(elapsed()) : 0,
    start() {
      if (started !== null || pausedAt !== null || stopped) return false;
      started = now();
      return true;
    },
    pause(paused) {
      if (paused && pausedAt === null) pausedAt = now();
      if (!paused && pausedAt !== null) {
        if (started !== null) started += now() - pausedAt;
        pausedAt = null;
      }
    },
    stop() {
      stopped = true;
    },
  };
}
