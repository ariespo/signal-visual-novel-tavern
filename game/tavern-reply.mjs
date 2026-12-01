export function createTavernReply({ choices, send }) {
  const doc = choices.ownerDocument;
  const stage = choices.parentElement;
  const choicePosition = choices.nextSibling;
  const stylesheet = doc.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = new URL('../tavern-reply.css', import.meta.url).href;
  doc.head.append(stylesheet);

  const panel = doc.createElement('section');
  panel.id = 'tavern-reply';
  panel.className = 'tavern-reply';
  panel.setAttribute('aria-label', '玩家行动');
  panel.hidden = true;

  const modes = doc.createElement('div');
  modes.className = 'tavern-reply-modes';
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '选项点击方式');
  const direct = doc.createElement('button');
  direct.id = 'tavern-reply-direct';
  direct.type = 'button';
  direct.textContent = '点击发送';
  const draft = doc.createElement('button');
  draft.id = 'tavern-reply-draft';
  draft.type = 'button';
  draft.textContent = '添加到输入框';
  modes.append(direct, draft);

  const form = doc.createElement('form');
  form.className = 'tavern-reply-form';
  const input = doc.createElement('textarea');
  input.id = 'tavern-reply-input';
  input.rows = 1;
  input.placeholder = '输入你的行动…';
  input.setAttribute('aria-label', '你的行动');
  input.setAttribute('aria-describedby', 'tavern-reply-status');
  input.setAttribute('enterkeyhint', 'send');
  const submitButton = doc.createElement('button');
  submitButton.id = 'tavern-reply-send';
  submitButton.type = 'submit';
  submitButton.textContent = '发送';
  form.append(input, submitButton);
  const status = doc.createElement('p');
  status.id = 'tavern-reply-status';
  status.className = 'tavern-reply-status';
  status.setAttribute('role', 'status');
  panel.append(modes, form, status);

  let sendDirectly = false;
  let busy = false;
  let sending = false;
  let pending = false;
  let draftVersion = 0;
  let notice = '';

  const isLocked = () => busy || sending || pending;

  function syncControls() {
    const disabled = isLocked();
    form.setAttribute('aria-busy', String(disabled));
    direct.setAttribute('aria-pressed', String(sendDirectly));
    draft.setAttribute('aria-pressed', String(!sendDirectly));
    direct.disabled = draft.disabled = input.readOnly = disabled;
    submitButton.disabled = disabled || !input.value.trim();
    for (const option of choices.querySelectorAll('button')) option.disabled = disabled;
    panel.toggleAttribute('data-pending', pending);
    const message = pending ? '世界线加载中' : sending ? '正在发送…' : busy ? '正在生成回复…' : notice;
    if (status.textContent !== message) status.textContent = message;
  }

  async function submit(text, clearDraft) {
    if (!text || isLocked()) return;
    const active = draftVersion;
    sending = true;
    notice = '';
    syncControls();
    try {
      const result = await send(text);
      if (!result?.accepted) throw new Error('发送失败，请重试。');
      if (active === draftVersion) {
        if (clearDraft) input.value = '';
        if (result.warning) notice = result.warning;
      }
    } catch (error) {
      if (active === draftVersion) {
        if (!input.value.trim()) input.value = text;
        notice = error?.message || '发送失败，请重试。';
      }
    } finally {
      if (active === draftVersion) {
        sending = false;
        syncControls();
      }
    }
  }

  function choose(text) {
    if (isLocked() || !text.trim()) return;
    if (sendDirectly) return submit(text, false);

    const newline = input.value && !input.value.endsWith('\n') ? '\n' : '';
    input.value += newline + text;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.scrollTop = input.scrollHeight;
    notice = '';
    syncControls();
  }

  function restoreChoices() {
    if (choices.parentElement === panel) stage.insertBefore(choices, choicePosition);
  }

  direct.addEventListener('click', () => {
    sendDirectly = true;
    syncControls();
  });
  draft.addEventListener('click', () => {
    sendDirectly = false;
    syncControls();
  });
  input.addEventListener('input', () => {
    notice = '';
    syncControls();
  });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
        event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) form.requestSubmit();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    void submit(input.value.trim(), true);
  });

  return {
    show({ target = stage, hasOptions = false } = {}) {
      if (target === stage) {
        if (choices.parentElement !== panel) modes.after(choices);
      } else restoreChoices();
      if (panel.parentElement !== target) target.append(panel);
      modes.hidden = !hasOptions;
      panel.hidden = false;
      syncControls();
    },
    hide() {
      panel.hidden = true;
      restoreChoices();
    },
    choose,
    setBusy(value) {
      busy = Boolean(value);
      syncControls();
    },
    setPending(value, message = '') {
      if (value && !pending) notice = '';
      pending = Boolean(value);
      if (message) notice = message;
      syncControls();
    },
    resetDraft() {
      draftVersion++;
      sending = false;
      pending = false;
      notice = '';
      input.value = '';
      syncControls();
    },
    contains(target) { return panel.contains(target); },
  };
}
