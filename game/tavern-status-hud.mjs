const weekdayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const weekdayChinese = ['日', '一', '二', '三', '四', '五', '六'];
const amountFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 20 });

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function calendarDate(value) {
  const raw = text(value);
  if (!raw) return null;
  const parts = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})日?$/u.exec(raw);
  if (!parts) return { display: raw, label: raw };
  const [, year, monthString, dayString] = parts;
  const month = Number(monthString);
  const day = Number(dayString);
  const iso = `${year}-${monthString.padStart(2, '0')}-${dayString.padStart(2, '0')}`;
  const date = new Date(`${iso}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    return { display: raw, label: raw };
  }
  const weekday = date.getUTCDay();
  return {
    display: `${month}.${day}`, weekday: weekdayNames[weekday], iso,
    label: `${year}年${month}月${day}日，星期${weekdayChinese[weekday]}`,
  };
}

export function formatTavernStatus(state) {
  const global = state?.全局;
  const player = state?.玩家;
  return {
    date: calendarDate(global?.日期),
    clock: text(global?.时间),
    route: text(global?.路线),
    location: text(player?.当前位置),
    funds: Number.isFinite(player?.资金) ? `${amountFormat.format(player.资金)} 円` : '',
  };
}

export function createTavernStatusHud() {
  const make = (tag, type) => {
    const node = document.createElement(tag);
    node.className = `tavern-status-${type}`;
    return node;
  };
  const element = make('div', 'hud');
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', '当前剧情状态');
  element.hidden = true;

  const calendar = make('div', 'calendar');
  const date = make('time', 'date');
  const clockStack = make('div', 'clock-stack');
  const weekday = make('span', 'weekday');
  weekday.setAttribute('aria-hidden', 'true');
  const clock = make('span', 'clock');
  clockStack.append(weekday, clock);
  calendar.append(date, clockStack);

  const details = make('dl', 'details');
  const fields = [
    ['route', '路线'], ['funds', '资金'], ['location', '地点'],
  ].map(([name, label]) => {
    const row = make('div', `${name}-field`);
    const term = document.createElement('dt');
    term.className = 'visually-hidden';
    term.textContent = label;
    const value = make('dd', name);
    row.append(term, value);
    details.append(row);
    return { name, row, value };
  });
  element.append(calendar, details);

  const show = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
    node.hidden = !value;
  };
  let lastPainted;
  return {
    element,
    update(state) {
      const info = formatTavernStatus(state);
      const next = JSON.stringify(info);
      if (next === lastPainted) return;
      lastPainted = next;
      show(date, info.date?.display ?? '');
      show(weekday, info.date?.weekday ? `[${info.date.weekday}]` : '');
      show(clock, info.clock);
      if (info.date?.iso) date.dateTime = info.date.iso;
      else date.removeAttribute('datetime');
      date.setAttribute('aria-label', info.date?.label ?? '');
      date.title = info.date?.label ?? '';
      date.classList.toggle('tavern-status-free-date', Boolean(info.date && !info.date.iso));
      calendar.classList.toggle('tavern-status-time-only', !info.date);
      clockStack.hidden = weekday.hidden && clock.hidden;
      calendar.hidden = date.hidden && clockStack.hidden;
      for (const { name, row, value } of fields) {
        show(value, info[name]);
        row.hidden = !info[name];
        value.title = info[name];
      }
      details.hidden = fields.every(field => field.row.hidden);
      element.hidden = calendar.hidden && details.hidden;
    },
  };
}
