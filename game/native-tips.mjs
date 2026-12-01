import { assetUrl } from './asset-url.mjs';
import { nativeArtwork } from './native-page-source.mjs';
import { artwork, place, surface } from './native-page-shell.mjs';

const terms = [
  ['城北设备室', '林澈在这里修理旧收音机，并监听城北频道。'],
  ['城北频道', '旧收音机收到呼叫的频道。扬声器里的声音请林澈重新点亮楼顶的灯。'],
  ['楼顶信号灯', '设备室的备用电池只能让它再亮一分钟。'],
];

export function mountNativeTips() {
  const dialog = document.getElementById('tips-dialog');
  const stage = surface(dialog, nativeArtwork.tips, 'native-tips');
  const list = place(document.createElement('nav'), 170, 330, 576, 578);
  const article = place(document.createElement('article'), 884, 194, 920, 695);
  const category = place(document.createElement('p'), 1284, 91, 265, 32);
  category.className = 'native-tips-category';
  category.textContent = '设备与频道';
  const number = place(document.createElement('p'), 1574, 67, 283, 84);
  number.className = 'native-tips-number';
  const heading = document.createElement('h3');
  const content = document.createElement('p');
  const cursor = artwork(assetUrl('/assets/local/page-tips-0-0063.png'), 'native-tips-cursor');
  cursor.loading = 'eager';
  let selected = 0;
  list.setAttribute('aria-label', '提示条目');
  list.append(cursor);
  function moveCursor(index) {
    list.style.setProperty('--tips-cursor-row', index);
  }
  const controls = terms.map(([name], index) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'native-tips-entry';
    control.textContent = name;
    control.addEventListener('pointerenter', () => moveCursor(index));
    control.addEventListener('focus', () => moveCursor(index));
    control.addEventListener('click', () => select(index));
    list.append(control);
    return control;
  });
  list.addEventListener('pointerleave', () => {
    const focused = controls.indexOf(document.activeElement);
    moveCursor(focused >= 0 && document.activeElement.matches(':focus-visible') ? focused : selected);
  });
  list.addEventListener('focusout', event => {
    if (!list.contains(event.relatedTarget)) moveCursor(selected);
  });
  list.addEventListener('keydown', event => {
    const index = controls.indexOf(event.target);
    const target = {
      ArrowUp: Math.max(0, index - 1),
      ArrowDown: Math.min(controls.length - 1, index + 1),
      Home: 0,
      End: controls.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    controls[target].focus();
  });
  function select(index) {
    selected = index;
    moveCursor(index);
    [heading.textContent, content.textContent] = terms[index];
    number.textContent = String(index + 1).padStart(3, '0');
    for (const [i, item] of controls.entries()) item.setAttribute('aria-pressed', String(i === index));
  }
  article.append(heading, content);
  stage.append(list, article, category, number);
  select(0);
}
