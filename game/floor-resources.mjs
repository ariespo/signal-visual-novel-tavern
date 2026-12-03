import { floorMusicNameCatalog } from './floor-music.mjs';
import { resolvePortraitCue, resolvePortraitOverride } from './floor-portrait-cues.mjs';
import { floorSceneAssets, floorSceneGroups } from './floor-scenes.mjs';

export const floorScenes = new Map([
  ['白天天台', 'rooftop'], ['天台（白天）', 'rooftop'], ['天台(白天)', 'rooftop'],
  ['黄昏天台', 'roof-evening'], ['傍晚天台', 'roof-evening'],
  ['天台（黄昏）', 'roof-evening'], ['天台(黄昏)', 'roof-evening'], ['天台（傍晚）', 'roof-evening'],
  ['夜间天台', 'roof-night'], ['夜晚天台', 'roof-night'],
  ['天台（夜间）', 'roof-night'], ['天台(夜间)', 'roof-night'], ['天台（夜晚）', 'roof-night'],
]);

for (const id of floorSceneAssets.keys()) floorScenes.set(id, id);
for (const { name, default: defaultId, aliases, variants } of floorSceneGroups) {
  floorScenes.set(defaultId, defaultId);
  for (const label of [name, ...aliases]) {
    floorScenes.set(label, defaultId);
    for (const [time, id] of Object.entries(variants)) floorScenes.set(`${label}-${time}`, id);
  }
}

export const floorMusic = new Map([['无', ''], ['停止', '']]);

for (const { id, name, aliases = [] } of floorMusicNameCatalog) {
  for (const label of [id, name, ...aliases]) floorMusic.set(label, id);
}

export function createFloorGallery(tracks, sceneImage) {
  const scenes = floorSceneGroups.flatMap(group => {
    const periods = Object.entries(group.variants);
    return periods.length
      ? periods.map(([period, id]) => ({ label: group.name + '-' + period, src: sceneImage(id) }))
      : [{ label: group.name, src: sceneImage(group.default) }];
  });
  const music = floorMusicNameCatalog.map(({ id, name }) => ({ label: name, src: tracks.get(id) }));
  return { scenes: scenes.filter(({ src }) => src), tracks: music.filter(({ src }) => src) };
}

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

const kurisuMiddle = { scale: .97 / .92 };
// AB fits a 5,500 px native profile into the same square as C's 5,020 px profile.
// The lower anchor also compensates for the extra room above AB's head.
const kurisuAbMiddle = { scale: kurisuMiddle.scale * (5500 / 5020), y: 6 };
const distanceFraming = new Map([
  ['kurisu', { 中: { default: kurisuMiddle, ab: kurisuAbMiddle, 'ab-2': kurisuAbMiddle } }],
  ['mayuri', { 远: { default: { y: -4 } } }],
  // Some Ruka models end at the calves, so the middle shot needs a lower anchor.
  ['ruka', { 中: { default: { y: 9 } } }],
  ['suzuha', { 中: { default: { scale: .92 } } }],
]);

export function floorOptions(catalog, portraitFraming) {
  const roles = new Map();
  for (const [id, names, variants, framing] of roleDefinitions) {
    const [outfit] = Object.keys(variants);
    const [pose] = Object.keys(variants[outfit]);
    const role = { id, label: names[0], variants, defaults: { outfit, pose, ...framing }, distanceFraming: distanceFraming.get(id) };
    const nativeLabel = catalog.characters.get(id)?.label;
    for (const name of [id, ...names, nativeLabel]) {
      if (name) roles.set(name, role);
    }
  }
  return {
    scenes: floorScenes, music: floorMusic, roles, portraitFraming,
    resolvePortraitOverride: (...args) => resolvePortraitOverride(catalog, ...args),
    resolveExpression: (character, model, input) => resolvePortraitCue(catalog, character, model, input, true),
    resolveAction: (character, model, input) => resolvePortraitCue(catalog, character, model, input, false),
  };
}
