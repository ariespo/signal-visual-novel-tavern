export const floorScenes = new Map([
  ['workshop', 'workshop'], ['设备室', 'workshop'], ['研究所设备室', 'workshop'], ['实验室', 'workshop'],
  ['rooftop', 'rooftop'], ['天台', 'rooftop'], ['白天天台', 'rooftop'], ['天台（白天）', 'rooftop'], ['天台(白天)', 'rooftop'],
  ['roof-evening', 'roof-evening'], ['黄昏天台', 'roof-evening'], ['傍晚天台', 'roof-evening'],
  ['天台（黄昏）', 'roof-evening'], ['天台(黄昏)', 'roof-evening'], ['天台（傍晚）', 'roof-evening'],
  ['roof-night', 'roof-night'], ['夜间天台', 'roof-night'], ['夜晚天台', 'roof-night'],
  ['天台（夜间）', 'roof-night'], ['天台(夜间)', 'roof-night'], ['天台（夜晚）', 'roof-night'],
]);

export const floorMusic = new Map([
  ['bgm03', 'bgm03'], ['日常', 'bgm03'], ['设备室音乐', 'bgm03'],
  ['bgm09', 'bgm09'], ['夜曲', 'bgm09'], ['天台音乐', 'bgm09'],
  ['无', ''], ['停止', ''],
]);

const roleDefinitions = [
  ['kurisu', ['牧濑红莉栖', '牧瀬紅莉栖', '红莉栖', '紅莉栖'], {
    白大褂: { C: 'c-lab-coat', AB: 'ab-2' }, 常服: { C: 'c', AB: 'ab' },
  }, { x: 42, scale: .92, z: 1 }],
  ['mayuri', ['椎名真由理', '真由理', '椎名まゆり', 'まゆり'], {
    常服: { B: 'b', AC: 'ac' }, 女仆装: { B: 'b-4', AC: 'ac-2' },
  }, { x: 57, scale: .87, z: 2 }],
  ['daru', ['桥田至', '橋田至', '桶子'], { 常服: { AB: 'ab' } }],
  ['ruka', ['漆原琉华', '漆原るか', '琉华'], {
    水手服: { AC: 'ac', B: 'b' }, 巫女服: { AC: 'ac-2', B: 'b-6' },
    私服: { AC: 'ac-3', B: 'b-7' }, 活动服: { AC: 'ac-4', B: 'b-8' },
  }],
  ['ruka-father', ['琉华父亲', '琉华的父亲', '漆原父'], { 常服: { A: 'a' } }],
  ['faris', ['菲莉丝', '菲莉丝·喵喵', '秋叶留未穗', 'フェイリス'], {
    活动服: { AC: 'ac', B: 'b' }, 女仆装: { AC: 'ac-2', B: 'b-6' },
    制服: { AC: 'ac-3', B: 'b-7' }, 私服: { AC: 'ac-4', B: 'b-8' },
  }],
  ['faris-father', ['菲莉丝父亲', '菲莉丝的父亲', '秋叶幸高', 'フェイリスパパ'], { 常服: { A: 'a' } }],
  ['moeka', ['桐生萌郁', '萌郁'], { 常服: { A: 'a', B: 'b' }, 骑行服: { A: 'a-2', B: 'b-4' } }],
  ['suzuha', ['阿万音铃羽', '阿万音鈴羽', '铃羽', '鈴羽'], {
    常服: { A: 'a', B: 'b' }, 军服: { A: 'a-2', B: 'b-4' },
  }],
  ['yugo', ['天王寺裕吾', '天王寺祐吾', '布朗先生'], { 常服: { AB: 'ab' }, 围裙: { AB: 'ab-2' } }],
  ['nae', ['天王寺绹', '天王寺綯', '绹', '綯'], { 常服: { A: 'a' } }],
  ['nae-mad', ['天王寺绹（特殊状态）', '綯マッド'], { 常服: { A: 'a' } }],
  ['nakabachi', ['中钵博士', '中钵', '中鉢博士', '中鉢'], { 常服: { A: 'a' } }],
];

const expressions = new Map([
  ['平常', ['平常', '普通']],
  ['害羞', ['照れる', '照れ', 'はずかしい', '恥じらい']],
  ['惊讶', ['驚き', '驚く', '驚', '驚き00']],
  ['微笑', ['笑', '笑う', '微笑', '笑顔', 'にっこり', '喜び00']],
  ['笑', ['笑', '笑う', '笑い', '微笑', '笑顔', '喜び00']],
  ['高兴', ['喜び00', '喜び', '楽しい00']],
  ['生气', ['怒る', '怒', '怒り', '怒る00']],
  ['悲伤', ['哀しい00', '哀しい', '哀しみ', '悲しい']],
  ['困倦', ['眠そう', '眠い']],
  ['慌张', ['慌てる', '慌て', '焦り']],
  ['脸红', ['頬染め00', '赤面', '頬染め00n']],
]);

const motions = new Map([
  ['点头', ['nod', '点头', 'うん', 'うなずく', 'うなずき']],
  ['摇头', ['いいえ', 'ううん', 'いやいや', '首振り']],
  ['叹气', ['ためいき', 'ため息']],
  ['受惊', ['びっくり', '驚く']],
  ['笑出声', ['笑い', '笑う']],
  ['抬头', ['仰ぎ', '見上げ']],
  ['低头', ['うつむき', '俯く']],
]);

function resolveCue(catalog, aliases, staticState, character, model, input) {
  const actions = catalog.characters.get(character)?.variants.get(model)?.actions;
  if (!actions) return undefined;
  const candidates = [input, ...(aliases.get(input) ?? [])];
  for (const name of candidates) {
    const byId = actions.get(name);
    if (byId && Boolean(byId.staticState) === staticState) return byId.id;
    for (const cue of actions.values()) {
      if (Boolean(cue.staticState) !== staticState) continue;
      if (cue.label === name || cue.label?.replace(/^表情_/u, '') === name) return cue.id;
    }
  }
}

export function floorOptions(catalog) {
  const roles = new Map();
  for (const [id, names, variants, framing] of roleDefinitions) {
    const [outfit] = Object.keys(variants);
    const [pose] = Object.keys(variants[outfit]);
    const role = { id, variants, defaults: { outfit, pose, ...framing } };
    const nativeLabel = catalog.characters.get(id)?.label;
    for (const name of [id, ...names, nativeLabel]) {
      if (name) roles.set(name, role);
    }
  }
  return {
    scenes: floorScenes, music: floorMusic, roles,
    resolveExpression: (character, model, input) => resolveCue(catalog, expressions, true, character, model, input),
    resolveAction: (character, model, input) => resolveCue(catalog, motions, false, character, model, input),
  };
}
