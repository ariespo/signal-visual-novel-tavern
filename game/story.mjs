const host = { id: 'host', character: 'kurisu', variant: 'c-lab-coat', x: 42, scale: .92, z: 1 };
const guest = { id: 'guest', character: 'mayuri', variant: 'b', x: 57, scale: .87, z: 2 };

export const story = Object.freeze({
  arrival: { text: '台灯下面，修了半宿的旧收音机突然响了一声。', next: 'answer', scene: 'workshop' },
  answer: { speaker: '林澈', text: '这里是城北的设备室。谁在占用这个频道？', next: 'signal', scene: 'workshop', actors: [host, guest], focus: 'host' },
  signal: { speaker: '扬声器', text: '楼顶的信号灯熄了。能再亮一分钟吗？', next: 'decision', scene: 'workshop', actors: [host, guest] },
  decision: {
    speaker: '林澈',
    text: '我点了点头，把手放到开关上。电池只够开一分钟。',
    scene: 'workshop',
    actors: [{ ...host, x: 46, z: 3, action: 'nod' }, { ...guest, x: 56, action: 'nod' }],
    focus: 'host',
    choices: [
      { label: '重新点亮信号灯', next: 'light' },
      { label: '问对方要去哪里', next: 'reply' },
    ],
  },
  light: { text: '我按下开关。等我跑上楼顶时，有个小孩正站在灯旁，手里攥着一张纸。', next: 'ending-light', scene: 'rooftop', effects: [{ id: 'spark', blend: 'screen' }] },
  reply: { speaker: '真由理', text: '听起来像个孩子。我们一起上楼看看吧。', next: 'ending-reply', scene: 'workshop', actors: [host, guest], focus: 'guest' },
  'ending-light': { text: '纸上画着两盏灯。孩子指给我看，另一盏在对面的楼顶。', scene: 'rooftop', ending: true },
  'ending-reply': { text: '我拎着备用电池上楼时，太阳已经出来了。门边放着两杯还热的茶。', scene: 'rooftop', ending: true },
});

function isNode(graph, id) {
  return typeof id === 'string' && Object.hasOwn(graph, id);
}

function leadsTo(graph, from, to) {
  const node = graph[from];
  return node.next === to || Boolean(node.choices?.some((choice) => choice.next === to));
}

export function createProgress(saved, graph = story) {
  const ids = Object.keys(graph);
  const first = ids[0];
  const trail = saved?.trail;
  if (Array.isArray(trail) && trail[0] === first && trail.at(-1) === saved.id &&
      trail.length <= ids.length && trail.every((id, index) =>
        isNode(graph, id) && (index === 0 || leadsTo(graph, trail[index - 1], id)))) {
    return { id: saved.id, trail: [...trail] };
  }
  return { id: first, trail: [first] };
}

export function advance(progress, choice, graph = story) {
  const node = graph[progress.id];
  const next = node.choices ? node.choices[choice]?.next : node.next;
  return next ? { id: next, trail: [...progress.trail, next] } : progress;
}

export function readHistory(progress, graph = story) {
  return progress.trail.map((id) => {
    const { speaker, text } = graph[id];
    return { speaker, text };
  });
}

export function canSkip(progress, seen, graph = story) {
  const node = graph[progress.id];
  return seen.has(progress.id) && !node.choices && !node.ending;
}
