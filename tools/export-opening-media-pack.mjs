import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assetUrl, hostedTavernMediaBase, loadHostedMediaMap, setMediaBase } from '../game/asset-url.mjs';
import { floorMusicNameCatalog } from '../game/floor-music.mjs';
import { floorOptions } from '../game/floor-resources.mjs';
import { resolveFloorSceneImage } from '../game/floor-scenes.mjs';
import { compileFloorScript } from '../game/floor-script.mjs';
import { createStageCatalog, portraitMotionDetails, resolveStageFrame } from '../game/stage-model.mjs';
import { styleMedia } from '../game/style-resources.mjs';

// Keep the stage cues from the stock character-card opener and omit the dialogue copy.
const openingCues = `场景|显像管工房门口-白天
音乐|短促跃迁
旁白|。
音乐|热闹日常
阿万音铃羽|服装=常服|姿势=A|表情=惊讶|动作=疑问|站位=24%|远近=中|。
天王寺绹|服装=常服|姿势=A|表情=害怕|动作=受惊|站位=52%|远近=中|。
天王寺绹|表情=困扰|动作=犹豫|。
天王寺祐吾|服装=围裙|姿势=AB|表情=不耐烦|动作=生闷气|站位=76%|远近=中|。
天王寺祐吾|表情=生气|动作=叹气|。
天王寺绹|表情=高兴|动作=露出笑容|。
阿万音铃羽|姿势=A|表情=高兴|动作=笑出声|。
天王寺祐吾|表情=脸红|动作=转向右|。
场景|研究所休息区-白天
旁白|。
椎名真由理|服装=常服|姿势=B|表情=高兴|动作=露出笑容|站位=24%|远近=中|。
漆原琉华|服装=私服|姿势=AC|表情=快哭了|动作=摇头|站位=50%|远近=中|。
菲莉丝·喵喵|服装=私服|姿势=A|表情=撒娇|动作=笑出声|站位=76%|远近=中|。
场景|研究所电脑区-白天
音乐|研究所日常
旁白|。
桥田至|服装=常服|姿势=AB|表情=困扰|动作=叹气|站位=24%|远近=中|。
桐生萌郁|服装=常服|姿势=A|表情=平常|动作=输入手机|站位=76%|远近=中|。
牧濑红莉栖|服装=白大褂|姿势=AB|表情=不悦|动作=生闷气|站位=50%|远近=中|。
牧濑红莉栖|姿势=C|表情=脸红|动作=害羞反应|远近=近|。`;

const [folder, flag] = process.argv.slice(2);
if (!folder || (flag !== undefined && flag !== '--check')) {
  throw new Error('用法 node tools/export-opening-media-pack.mjs <媒体导出目录> [--check]');
}
const exportRoot = resolve(folder);
const mediaBase = new URL(hostedTavernMediaBase);
const [, mediaRepo, version] = mediaBase.pathname.split('/');
const output = new URL('../game/opening-media-pack.mjs', import.meta.url);
const entries = new Map();
const groups = new Map();

function exportedFile(url) {
  const asset = new URL(url);
  const [, repo, assetVersion, ...segments] = asset.pathname.split('/');
  if (asset.origin !== mediaBase.origin || assetVersion !== version || !segments.length ||
      (repo !== mediaRepo && !repo.startsWith(mediaRepo + '-'))) {
    throw new Error('开场素材不在当前公开媒体版本中 ' + url);
  }
  const part = repo === mediaRepo ? 'core' : repo.slice(mediaRepo.length + 1);
  return join(exportRoot, part, version, ...segments.map(decodeURIComponent));
}

function include(url, group) {
  if (!url || entries.has(url)) return;
  const file = statSync(exportedFile(url));
  if (!file.isFile() || file.size <= 0) throw new Error('开场素材为空 ' + url);
  entries.set(url, { url, bytes: file.size });
  groups.set(group, (groups.get(group) ?? 0) + file.size);
}

const readJson = url => JSON.parse(readFileSync(exportedFile(url), 'utf8'));
function index(path) {
  const url = assetUrl(path);
  include(url, '索引');
  return readJson(url);
}

setMediaBase(hostedTavernMediaBase);
include(assetUrl('/media-map.json'), '索引');
if (!await loadHostedMediaMap(async url => ({ ok: true, json: () => readJson(url) }))) {
  throw new Error('媒体导出的路由表无效');
}
const local = [...index('/assets.json'), ...index('/floor-media.json')];
const localFiles = new Set(local);
const { characters } = index('/assets/imported/characters/index.json');
const { effects } = index('/assets/imported/effects/index.json');
const { effects: bundledEffects } = index('/stage-effects.json');
const { entries: performances } = index('/portrait-performances.json');
const { available } = index('/portrait-performance');
const detail = index('/portrait-performance?detail=close');
const framing = index('/portrait-framing.json');

function performanceUrl(character, variant, expression, action, quality) {
  const params = new URLSearchParams({ character, variant, expression, action });
  if (quality) params.set('detail', quality);
  return assetUrl('/portrait-performance?' + params);
}

const catalog = createStageCatalog({
  local, characters, effects, bundledEffects, performances,
  detailAvailable: detail.available, tightDetailAvailable: detail.tight, motionDetailAvailable: detail.motion,
  loadPerformance(...args) {
    const url = performanceUrl(...args);
    const enabled = args[4] ? detail.available : available;
    return enabled && url.startsWith('https:') ? readJson(url) : null;
  },
});

const { graph, warnings } = compileFloorScript(openingCues, floorOptions(catalog, framing));
// Preserve the stock card's Faris cue. The player resolves it to the available private-clothes pose.
for (const { line, message } of warnings) {
  if (line !== 17 || !['该服装没有这个姿势：A', '该模型没有这个表情：撒娇'].includes(message)) {
    throw new Error(`开场指令第 ${line} 行 ${message}`);
  }
}
const tracks = new Map(floorMusicNameCatalog.map(({ id, asset }) => [id, asset]));
const imageFormats = ['png', 'webp', 'jpg'];
const audioFormats = ['opus', 'flac', 'ogg', 'mp3', 'wav'];
function media(role, formats) {
  const file = formats.map(ext => role + '.' + ext).find(name => localFiles.has(name));
  return file ? assetUrl('/assets/local/' + file) : '';
}

async function includePerformance(actor, action, qualities) {
  for (const quality of qualities) {
    const route = [actor.character, actor.variant, actor.expression, action, quality];
    const known = catalog.findPerformance(...route);
    const performance = known ?? await catalog.requestPerformance(...route);
    if (!performance) continue;
    const group = action ? '动态图集' : '静态图集';
    if (performanceUrl(...route).startsWith('https:')) include(performanceUrl(...route), group);
    for (const { src } of performance.pages) include(src, group);
    return;
  }
  if (action) console.warn('媒体发布缺少开场动作图集，使用静态立绘', actor.character, actor.variant, actor.expression, action);
}

for (const file of ['hud-dialogue.png', ...styleMedia.filter(name =>
  /^(?:hud-|page-dialog-choice-wipe\.|page-envselect-)/.test(name))]) {
  include(assetUrl('/assets/local/' + file), '界面');
}
for (const node of Object.values(graph)) {
  include(resolveFloorSceneImage(node.scene, role => media(role, imageFormats)), '场景');
  include(media(tracks.get(node.music), audioFormats), '音乐');
}
for (const node of Object.values(graph)) {
  for (const actor of resolveStageFrame(node, catalog).actors) {
    include(actor.still, '立绘');
    include(actor.expressionStill, '立绘');
    include(actor.neutralStill, '立绘');
    const stillQualities = actor.detail === 'tight' ? ['tight', 'close', ''] : actor.detail ? ['close', ''] : [''];
    await includePerformance(actor, '', stillQualities);
    if (actor.performanceActionId) {
      await includePerformance(actor, actor.performanceActionId, portraitMotionDetails(catalog, actor.motionDetail));
      if (actor.motionDetail === 'tight') {
        const url = performanceUrl(actor.character, actor.variant, actor.expression, actor.performanceActionId, 'sharp-motion');
        if (url.startsWith('https:')) {
          include(url, '高清近景动态图集');
          for (const { src } of readJson(url).pages) include(assetUrl(src), '高清近景动态图集');
        }
      }
    }
  }
}

for (const [character, variant] of [['kurisu', 'c-lab-coat'], ['moeka', 'a'], ['ruka', 'ac-2'],
  ['faris', 'ac-2'], ['mayuri', 'b'], ['suzuha', 'a']]) {
  include(catalog.characters.get(character)?.variants.get(variant)?.still, '立绘');
}
include(media('title-audio', audioFormats) || media('title-music', audioFormats), '音乐');
for (const role of ['move', 'confirm', 'ui-cancel', 'ui-error', 'ui-page', 'ui-gamestart']) {
  include(media(role, audioFormats), '音效');
}
include(assetUrl('/assets/local/hud-source-font.otf'), '界面');

// Download the common resources first, then the portraits in story order.
const packEntries = [...entries.values()];
const result = '// 由 tools/export-opening-media-pack.mjs 从当前发布的媒体导出生成。\n' +
  `export const openingMediaPack = {\n  id: '${version}-opening',\n  entries: [\n` +
  packEntries.map(entry => `    { url: '${entry.url}', bytes: ${entry.bytes} },\n`).join('') + '  ],\n};\n';

if (flag === '--check') {
  if (readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== result) throw new Error('开场包和当前媒体导出不一致');
} else {
  writeFileSync(output, result);
}
console.log(`${entries.size} 项，${packEntries.reduce((sum, { bytes }) => sum + bytes, 0)} 字节`, Object.fromEntries(groups));
