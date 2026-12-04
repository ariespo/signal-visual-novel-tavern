import { loadMediaElement, releaseMediaElement } from './media-access.mjs';

export const STORY_MUSIC_FADE_OUT_MS = 500;
export const STORY_MUSIC_FADE_IN_MS = 1000;

export function createStoryMusic({
  createAudio = () => {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    return audio;
  },
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (id) => cancelAnimationFrame(id),
  now = () => performance.now(),
} = {}) {
  let desired = '';
  let playable = true;
  let volume = 1;
  let fadeInMs = STORY_MUSIC_FADE_IN_MS;
  let fadeOutMs = STORY_MUSIC_FADE_OUT_MS;
  let track = null;
  let pendingPlay = null;
  let fade = null;
  let frame = null;

  function gain(value) {
    track.gain = value;
    track.audio.volume = volume * value;
  }

  function sample(time) {
    const fraction = Math.min(1, Math.max(0, (time - fade.start) / fade.duration));
    gain(fade.from + (fade.to - fade.from) * fraction);
    return fraction === 1;
  }

  function cancelFade() {
    if (frame !== null) cancelFrame(frame);
    frame = null;
    fade = null;
  }

  function release() {
    cancelFade();
    pendingPlay = null;
    if (!track) return;
    const { audio } = track;
    track = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    releaseMediaElement(audio);
  }

  function play() {
    const request = {};
    pendingPlay = request;
    function fail() {
      if (pendingPlay === request) pendingPlay = null;
    }
    let started;
    try {
      started = track.audio.play();
    } catch {
      fail();
      return;
    }
    Promise.resolve(started).then(() => {
      if (pendingPlay !== request) return;
      pendingPlay = null;
      startFade(1, fadeInMs);
    }, fail);
  }

  function finishFade(target) {
    if (target !== 0) return;
    release();
    reconcile();
  }

  function tick(time) {
    frame = null;
    if (sample(time)) {
      const { to } = fade;
      fade = null;
      finishFade(to);
    } else {
      frame = requestFrame(tick);
    }
  }

  function startFade(target, duration) {
    const time = now();
    if (fade) sample(time);
    cancelFade();
    if (duration === 0 || track.gain === target) {
      gain(target);
      finishFade(target);
      return;
    }
    fade = { from: track.gain, to: target, start: time, duration };
    frame = requestFrame(tick);
  }

  function reconcile() {
    if (!track) {
      if (!desired) return;
      const audio = createAudio();
      const incoming = { audio, src: desired, gain: 0, loading: true };
      track = incoming;
      audio.loop = true;
      audio.volume = 0;
      loadMediaElement(audio, desired, () => {
        incoming.loading = false;
        if (track === incoming && incoming.src === desired && playable) play();
      });
    } else if (track.src !== desired) {
      pendingPlay = null;
      if (fade?.to !== 0) startFade(0, fadeOutMs);
    } else if (pendingPlay || track.loading) {
      return;
    } else if (track.audio.paused) {
      play();
    } else if (fade?.to === 0) {
      startFade(1, fadeInMs);
    }
  }

  return {
    sync(src, {
      enabled: unlocked = true, volume: nextVolume = 1,
      fadeInMs: fadeIn = STORY_MUSIC_FADE_IN_MS, fadeOutMs: fadeOut = STORY_MUSIC_FADE_OUT_MS,
    } = {}) {
      desired = src || '';
      volume = Number.isFinite(nextVolume) ? Math.max(0, Math.min(1, nextVolume)) : 1;
      fadeInMs = Number.isFinite(fadeIn) ? Math.max(0, fadeIn) : STORY_MUSIC_FADE_IN_MS;
      fadeOutMs = Number.isFinite(fadeOut) ? Math.max(0, fadeOut) : STORY_MUSIC_FADE_OUT_MS;
      playable = unlocked && volume > 0;
      if (!playable) {
        if (track?.src !== desired) release();
        else {
          cancelFade();
          pendingPlay = null;
          gain(0);
          track.audio.pause();
        }
        return;
      }
      if (track) gain(track.gain);
      reconcile();
    },
    stop() {
      desired = '';
      release();
    },
  };
}
