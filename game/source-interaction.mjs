const controls = 'button:not(:disabled), input[type="range"]:not(:disabled), select:not(:disabled), input[type="checkbox"]:not(:disabled)';

export function interactionCue(control, stage) {
  if (control.disabled || control.closest('[inert]')) return 'none';
  const explicit = stage === 'enter' ? control.dataset.sourceHoverSound : control.dataset.sourcePressSound;
  if (explicit) return explicit;
  if (control.id === 'enable-sound' || control.id === 'advance') return 'none';
  if (stage === 'enter') return 'move';
  if (control.type === 'submit' && control.form?.method === 'dialog') return 'cancel';
  if (control.matches('.native-page-selector, .native-film-pager button')) return 'page';
  if (control.type === 'range' || control.tagName === 'SELECT') return 'none';
  return 'confirm';
}

export function setSourceInput(root, mode) {
  if (root.documentElement.dataset.sourceInput === mode) return;
  root.documentElement.dataset.sourceInput = mode;
  root.dispatchEvent(new Event('sourceinputchange'));
}

export function installInteractionAudio(root, { play, unlock }) {
  let mode = 'initial';
  let enterControl = null;
  const cueFor = (control, event) => {
    const cue = interactionCue(control, event);
    if (cue !== 'none') play(cue);
  };
  root.addEventListener('keydown', event => {
    mode = 'keyboard';
    if (event.isTrusted) setSourceInput(root, 'keyboard');
  }, true);
  root.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') setSourceInput(root, 'pointer');
  }, true);
  root.addEventListener('pointerdown', () => {
    mode = 'pointer';
    setSourceInput(root, 'pointer');
    enterControl = null;
  }, true);
  root.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    mode = 'pointer';
    setSourceInput(root, 'pointer');
    const control = event.target.closest?.(controls);
    if (!control || control === enterControl || (event.relatedTarget?.nodeType && control.contains(event.relatedTarget))) return;
    enterControl = control;
    cueFor(control, 'enter');
  });
  root.addEventListener('pointerout', event => {
    if (enterControl && enterControl.contains(event.target) && !(event.relatedTarget?.nodeType && enterControl.contains(event.relatedTarget))) enterControl = null;
  });
  root.addEventListener('focusin', event => {
    const control = event.target.closest?.(controls);
    if (control && (root.documentElement.dataset.sourceInput === 'gamepad' || (mode === 'keyboard' && control.matches(':focus-visible')))) cueFor(control, 'enter');
  });
  root.addEventListener('click', event => {
    const control = event.target.closest?.(controls);
    if (!control || event.defaultPrevented || control.closest('[data-choice-pending]')) return;
    unlock();
    cueFor(control, 'press');
  }, true);
  root.addEventListener('change', event => {
    if (event.target.matches('input[type="range"], select')) cueFor(event.target, 'enter');
  });
}
