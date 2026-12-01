import { assetUrl } from './asset-url.mjs';
import { artwork, place, surface } from './native-page-shell.mjs';
import { story } from './story.mjs';

const image = (pack, atlas, key) => assetUrl('/assets/local/page-' + pack + '-' + atlas + '-' + key + '.png');
const layer = (pack, atlas, key, left, top, width, height) => ({
  src: image(pack, atlas, key),
  rect: [left, top, width, height],
  opacity: 1,
});

// Placement comes from observer.normal and gear.topleft, with atlas origins subtracted.
const observerLayers = [
  layer('observer', 0, '0062', 0, 0, 1920, 1080),
  layer('observer', 0, '0064', 0, 0, 1916, 1080),
  layer('observer', 0, '0006', 0, 0, 187, 108),
  layer('observer', 0, '0003', -96, -90.5, 210, 210),
  layer('observer', 0, '0008', -76, -69.5, 169, 168),
  layer('observer', 0, '0004', 78.5, 14, 103, 103),
  layer('observer', 0, '0005', 97.5, 32, 66, 67),
  layer('observer', 0, '0002', 0, 0, 268, 176),
  layer('observer', 0, '0356', 0, 915, 170, 91),
  layer('observer', 0, '0358', 0, 909, 178, 105),
];

// The two endings use our own names; the original background and title decoration remain.
const clearLayers = [
  layer('clearlist', 0, '0000', 0, 0, 1920, 1080),
  layer('clearlist', 0, '0012', 262, 461, 580, 179),
  layer('clearlist', 0, '0011', 1064, 520, 599, 180),
  layer('clearlist', 0, '0010', 718, 381, 444, 547),
  layer('clearlist', 2, '0009', 737, 370, 434, 556),
];

const presentation = {
  arrival: ['收音机响了', 280, 525],
  answer: ['设备室应答', 510, 525],
  signal: ['楼顶信号灯', 740, 525],
  decision: ['电池与选择', 970, 525],
  light: ['重新点灯', 1260, 370],
  reply: ['询问去向', 1260, 680],
  'ending-light': ['对面的灯', 1570, 370],
  'ending-reply': ['天亮后的热茶', 1570, 680],
};

function addConnection(stage, from, to, reached) {
  const [, x, y] = presentation[from];
  const [, tx, ty] = presentation[to];
  const dx = tx - x;
  const dy = ty - y;
  const edge = document.createElement('span');
  edge.className = 'native-observer-edge';
  edge.setAttribute('aria-hidden', 'true');
  edge.classList.toggle('is-reached', reached);
  place(edge, x, y, Math.hypot(dx, dy), 4);
  // Apply the angle inside the 16:9 presentation so each edge meets its two frames.
  edge.style.rotate = Math.atan2(dy, dx) + 'rad';
  stage.append(edge);
}

function addNode(stage, id, reached, select) {
  const [label, x, y] = presentation[id];
  const element = document.createElement('button');
  element.type = 'button';
  element.disabled = !reached;
  element.className = 'native-observer-node';
  element.classList.toggle('is-reached', reached);
  element.setAttribute('aria-pressed', 'false');
  const frame = artwork(image('observer', 0, '0036'), 'native-observer-node-frame');
  const cursor = artwork(image('observer', 0, '0109'), 'native-observer-node-cursor');
  const text = document.createElement('span');
  text.textContent = reached ? label : '未到达';
  place(element, x - 80, y - 64, 160, 126);
  element.append(frame, cursor, text);
  element.addEventListener('click', () => select(id, element));
  stage.append(element);
}

function renderObserver(stage, seen) {
  const content = stage.querySelector('.native-discovery-content');
  content.replaceChildren();
  const entries = Object.entries(story).filter(([id]) => presentation[id]);
  for (const [id, node] of entries) {
    const targets = node.next ? [node.next] : node.choices?.map(choice => choice.next) ?? [];
    for (const target of targets) {
      if (presentation[target]) addConnection(content, id, target, seen.has(id) && seen.has(target));
    }
  }
  const detail = document.createElement('section');
  detail.className = 'native-observer-detail';
  detail.setAttribute('aria-live', 'polite');
  detail.hidden = true;
  const title = document.createElement('h3');
  const dialogue = document.createElement('p');
  detail.append(title, dialogue);
  place(detail, 315, 837, 1290, 130);
  let selection;
  function select(id, control) {
    selection?.setAttribute('aria-pressed', 'false');
    if (selection === control) {
      detail.hidden = true;
      selection = undefined;
      return;
    }
    selection = control;
    selection.setAttribute('aria-pressed', 'true');
    title.textContent = presentation[id][0];
    dialogue.textContent = story[id].text;
    detail.hidden = false;
  }
  for (const [id] of entries) addNode(content, id, seen.has(id), select);
  content.append(detail);

  const percent = document.createElement('p');
  percent.className = 'native-observer-percent';
  percent.textContent = Math.round(entries.filter(([id]) => seen.has(id)).length / entries.length * 100) + '%';
  percent.setAttribute('aria-label', '剧情探索进度 ' + percent.textContent);
  place(percent, 25, 937, 125, 47);
  content.append(percent);
}

function renderClearlist(stage, seen) {
  const content = stage.querySelector('.native-discovery-content');
  content.replaceChildren();
  const endings = Object.entries(story).filter(([, node]) => node.ending);
  for (const [index, [id, ending]] of endings.entries()) {
    const reached = seen.has(id);
    const card = document.createElement('section');
    card.className = 'native-clear-ending';
    card.classList.toggle('is-reached', reached);
    const name = document.createElement('h3');
    name.textContent = reached ? presentation[id][0] : '未解锁结局';
    const status = document.createElement('p');
    status.textContent = reached ? ending.text : '完成对应路线后解锁';
    place(card, index === 0 ? 204 : 1246, 414, 470, 252);
    card.append(name, status);
    content.append(card);
  }
}

export function mountNativeDiscoveryPages() {
  const pages = [
    ['observer', observerLayers, renderObserver],
    ['clearlist', clearLayers, renderClearlist],
  ].flatMap(([id, layers, render]) => {
    const dialog = document.getElementById(id + '-dialog');
    if (!dialog) return [];
    const stage = surface(dialog, layers, 'native-discovery');
    const content = document.createElement('div');
    content.className = 'native-discovery-content';
    stage.append(content);
    return [[stage, render]];
  });
  const refresh = seen => pages.forEach(([stage, render]) => render(stage, seen));
  refresh(new Set());
  return { refresh };
}
