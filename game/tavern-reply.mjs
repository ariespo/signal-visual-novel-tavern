export function createTavernReply({ choices, send, recover }) {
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

  const failurePrompt = doc.createElement('section');
  failurePrompt.id = 'tavern-reply-failure';
  failurePrompt.className = 'tavern-reply-failure';
  failurePrompt.setAttribute('aria-labelledby', 'tavern-reply-failure-heading');
  failurePrompt.hidden = true;
  const failureHeading = doc.createElement('p');
  failureHeading.id = 'tavern-reply-failure-heading';
  failureHeading.setAttribute('role', 'alert');
  failureHeading.textContent = '回复失败';
  const failureActions = doc.createElement('div');
  failureActions.className = 'tavern-reply-failure-actions';
  const retry = doc.createElement('button');
  retry.id = 'tavern-reply-retry';
  retry.type = 'button';
  retry.textContent = '重新尝试';
  const rollback = doc.createElement('button');
  rollback.id = 'tavern-reply-rollback';
  rollback.type = 'button';
  rollback.textContent = '回到发送前';
  failureActions.append(retry, rollback);
  failurePrompt.append(failureHeading, failureActions);
  panel.append(modes, form, failurePrompt, status);

  let sendDirectly = false;
  let busy = false;
  let sending = false;
  let pending = false;
  let failure = null;
  let recovering = null;
  let draftVersion = 0;
  let notice = '';

  const isWorking = () => busy || sending || pending || recovering !== null;
  const isLocked = () => isWorking() || failure !== null;

  function syncControls() {
    const disabled = isLocked();
    form.setAttribute('aria-busy', String(isWorking()));
    direct.setAttribute('aria-pressed', String(sendDirectly));
    draft.setAttribute('aria-pressed', String(!sendDirectly));
    direct.disabled = draft.disabled = input.readOnly = disabled;
    submitButton.disabled = disabled || !input.value.trim();
    for (const option of choices.querySelectorAll('button')) option.disabled = disabled;
    failurePrompt.hidden = failure === null;
    retry.disabled = rollback.disabled = isWorking();
    panel.toggleAttribute('data-pending', pending);
    const recoveryMessage = recovering === 'rollback' ? '正在恢复发送前的状态…' : '正在重新尝试…';
    const message = pending ? '世界线加载中' : recovering ? recoveryMessage :
      sending ? '正在发送…' : busy ? '正在生成回复…' : notice;
    if (status.textContent !== message) status.textContent = message;
  }

  function focusInput() {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.scrollTop = input.scrollHeight;
  }

  function applyResult(result, submission) {
    if (result?.failed && typeof result.failureId === 'string' && typeof recover === 'function') {
      failure = { ...submission, id: result.failureId };
      return;
    }
    if (!result?.accepted) throw new Error('发送失败，请重试。');
    failure = null;
    if (submission.clearDraft) input.value = '';
    if (result.warning) notice = result.warning;
  }

  async function submit(text, clearDraft) {
    if (!text.trim() || isLocked()) return;
    const active = draftVersion;
    sending = true;
    notice = '';
    syncControls();
    try {
      const result = await send(text);
      if (active === draftVersion) applyResult(result, { text, clearDraft });
    } catch (error) {
      if (active === draftVersion) {
        if (!input.value.trim()) input.value = text;
        notice = error?.message || '发送失败，请重试。';
      }
    } finally {
      if (active === draftVersion) {
        sending = false;
        syncControls();
        if (failure && !retry.disabled) retry.focus();
      }
    }
  }

  async function resolveFailure(action) {
    const submission = failure;
    if (!submission || isWorking()) return;
    const active = draftVersion;
    let restored = false;
    recovering = action;
    notice = '';
    syncControls();
    try {
      const result = await recover(submission.id, action);
      if (active !== draftVersion) return;
      if (action === 'retry') {
        applyResult(result, submission);
      } else {
        if (!result?.restored) throw new Error('未能恢复发送前的状态。');
        input.value = typeof result.text === 'string' ? result.text : submission.text;
        restored = true;
        failure = null;
      }
    } catch (error) {
      if (active === draftVersion) notice = error?.message || '未能完成操作，请重试。';
    } finally {
      if (active === draftVersion) {
        recovering = null;
        syncControls();
        if (restored) focusInput();
        else if (failure && !retry.disabled) retry.focus();
      }
    }
  }

  function choose(text) {
    if (isLocked() || !text.trim()) return;
    if (sendDirectly) return submit(text, false);

    const newline = input.value && !input.value.endsWith('\n') ? '\n' : '';
    input.value += newline + text;
    focusInput();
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
  retry.addEventListener('click', () => { void resolveFailure('retry'); });
  rollback.addEventListener('click', () => { void resolveFailure('rollback'); });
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
    void submit(input.value, true);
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
      failure = null;
      recovering = null;
      notice = '';
      input.value = '';
      syncControls();
    },
    contains(target) { return panel.contains(target); },
  };
}
