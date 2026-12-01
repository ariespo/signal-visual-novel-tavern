export const BACKGROUND_FADE_MS = 500;

export function createBackgroundTransition(image) {
  let visible = image;
  let source = '';
  let requested = '';
  let receipt = 0;
  let transition;
  let animateRequested = true;

  function settle() {
    if (!transition) return;
    const { incoming, src, animation } = transition;
    transition = null;
    const id = visible.id;
    visible.remove();
    incoming.id = id;
    visible = incoming;
    source = src;
    animation?.cancel();
  }

  async function show(src, { animate = true } = {}) {
    animateRequested = animate;
    if (!animate) settle();
    if (src === requested) return;
    requested = src;
    const version = ++receipt;
    settle();
    if (!src) {
      visible.hidden = true;
      visible.removeAttribute('src');
      source = '';
      return;
    }
    if (source === src) return;

    const incoming = visible.ownerDocument.createElement('img');
    incoming.crossOrigin = 'anonymous';
    incoming.className = visible.className;
    incoming.alt = visible.alt;
    incoming.src = src;
    try {
      await incoming.decode();
    } catch {
      if (version === receipt) requested = source;
      return;
    }
    if (version !== receipt) return;

    const fade = source && animateRequested;
    visible.after(incoming);
    transition = { incoming, src };
    if (fade) {
      const animation = incoming.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: BACKGROUND_FADE_MS, easing: 'linear', fill: 'both',
      });
      transition.animation = animation;
      animation.onfinish = () => { if (transition?.animation === animation) settle(); };
    } else {
      settle();
    }
  }

  function reset() {
    ++receipt;
    settle();
    requested = '';
    source = '';
    visible.hidden = true;
  }

  return { show, reset, ready: src => source === src || transition?.src === src };
}
