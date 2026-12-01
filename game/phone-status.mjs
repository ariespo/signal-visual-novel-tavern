import { mountPhoneStatusArtwork } from './native-story-pages.mjs';

function fieldsOf(value, path = []) {
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, field]) =>
      fieldsOf(field, [...path, Array.isArray(value) ? Number(key) + 1 : key]));
  }
  return [[path.join(' · '), value == null || value === '' ? '—' : String(value)]];
}

export function mountPhoneStatus(dialog, readState) {
  const heading = dialog.querySelector('.dialog-heading');
  const close = heading.querySelector('button[type="submit"]');
  const empty = dialog.querySelector('#phone-empty');
  const list = dialog.querySelector('#phone-list');
  const contacts = document.createElement('nav');
  contacts.setAttribute('aria-label', '角色');
  contacts.className = 'phone-contacts';
  const screen = document.createElement('div');
  screen.className = 'phone-status-screen';
  screen.append(heading, contacts, empty, list);
  dialog.append(screen);
  heading.querySelector('h2').textContent = '角色状态';
  close.setAttribute('aria-label', '关闭角色状态');
  dialog.classList.add('tavern-phone');
  list.setAttribute('aria-label', '角色变量');
  list.tabIndex = 0;
  empty.textContent = '暂无可用的角色状态。';
  mountPhoneStatusArtwork(dialog, list);

  let selected;
  let characters = new Map();
  let buttons = new Map();
  let painted = '';

  function renderSelection(animate = false) {
    for (const [name, button] of buttons) {
      button.setAttribute('aria-pressed', String(name === selected));
    }
    const fields = characters.get(selected) ?? [];
    const key = JSON.stringify(fields);
    if (key === painted) return;
    painted = key;
    list.classList.toggle('phone-status-switch', animate);
    list.replaceChildren(...fields.map(([name, value]) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      const content = document.createElement('span');
      label.textContent = name;
      content.textContent = value;
      row.append(label, content);
      return row;
    }));
  }

  return function refreshPhoneStatus() {
    const roles = readState()?.角色;
    const next = new Map();
    const records = roles && typeof roles === 'object' && !Array.isArray(roles) ? Object.entries(roles) : [];
    for (const [name, record] of records) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
      const fields = fieldsOf(record);
      if (fields.length) next.set(name, fields);
    }
    const nextNames = [...next.keys()];
    const previousNames = [...characters.keys()];
    characters = next;
    if (!characters.has(selected)) {
      selected = nextNames[0];
      list.scrollTop = 0;
    }
    if (nextNames.length !== previousNames.length || nextNames.some((name, index) => name !== previousNames[index])) {
      const focused = [...buttons].find(([, button]) => button === document.activeElement)?.[0];
      buttons = new Map(nextNames.map(name => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.setAttribute('aria-controls', list.id);
        button.addEventListener('click', () => {
          if (selected === name) return;
          selected = name;
          list.scrollTop = 0;
          renderSelection(true);
        });
        return [name, button];
      }));
      contacts.replaceChildren(...buttons.values());
      if (focused !== undefined) {
        (buttons.get(focused) ?? buttons.get(selected) ?? close)
          .focus({ preventScroll: true });
      }
    }
    empty.hidden = characters.size > 0;
    contacts.hidden = list.hidden = !characters.size;
    renderSelection();
  };
}
