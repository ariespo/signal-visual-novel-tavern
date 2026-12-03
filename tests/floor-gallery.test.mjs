import assert from 'node:assert/strict';
import test from 'node:test';
import { floorMusicNameCatalog } from '../game/floor-music.mjs';
import { createFloorGallery, floorOptions } from '../game/floor-resources.mjs';
import { floorSceneAssets } from '../game/floor-scenes.mjs';
import { compileFloorScript } from '../game/floor-script.mjs';

test('shows playable music under the canonical floor names in catalog order', () => {
  const tracks = new Map([
    ['bgm09', '/night.opus'], ['title', '/legacy.opus'], ['bgm03', '/lab.mp3'], ['bgm13', ''],
  ]);
  assert.deepEqual(createFloorGallery(tracks, () => '').tracks, [
    { label: '研究所日常', src: '/lab.mp3' }, { label: '天台夜曲', src: '/night.opus' },
  ]);
});

test('shows single scenes and distinct available periods of grouped scenes by authored name', () => {
  const scenes = new Map([
    ['workshop', '/lab.webp'], ['rooftop', '/roof.webp'], ['roof-night', '/night.webp'],
    ['bg028e1', '/shrine.webp'],
  ]);
  assert.deepEqual(createFloorGallery(new Map(), id => scenes.get(id)).scenes, [
    { label: '设备室', src: '/lab.webp' },
    { label: '天台-白天', src: '/roof.webp' },
    { label: '天台-夜晚', src: '/night.webp' },
    { label: '柳林神社-夕阳', src: '/shrine.webp' },
  ]);
});

test('distinguishes the route venues and restores their installed scenes to the gallery', () => {
  const scenes = [
    ['发布会会场', '015a1'], ['会议楼大厅', '022a1_mob'],
    ['有观众的会议室', '023a1_mob'], ['圆形舞台活动会场', '027a1_mob'],
    ['高层住宅楼外', '034a1'], ['公寓外廊', '040n1'],
    ['成田机场第一航站楼', '068n1'],
  ];
  const cues = [...scenes, ['会场', '027a1_mob'], ['演出会场', '027a1_mob'],
    ['漫展会场外-白天', '067a1'], ['同人展会场外-夜晚', '067n1_mob']];
  const text = cues.map(([name]) => `场景|${name}\n旁白|切换到这个地点。`).join('\n');
  const { graph, warnings } = compileFloorScript(text, floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.values(graph).map(node => node.scene), cues.map(([, code]) => 'bg' + code));

  const installed = new Map(scenes.map(([, code]) => ['bg' + code, '/scene-bg' + code + '.webp']));
  for (const [, code] of scenes) assert.equal(floorSceneAssets.get('bg' + code), 'scene-bg' + code);
  assert.deepEqual(createFloorGallery(new Map(), id => installed.get(id)).scenes,
    scenes.map(([label, code]) => ({ label, src: '/scene-bg' + code + '.webp' })));
});

const renamedTracks = [
  ['bgm10', '紧张追逐'],
  ['bgm12', '日式庭院'],
  ['bgm17', '通行路上'],
  ['bgm21', '街头往来'],
  ['bgm22', '静谧压抑'],
  ['bgm23', '忧虑思索'],
  ['bgm24', '惘然迷思'],
];

test('uses the renamed titles in the gallery with the same audio for each cue', () => {
  const tracks = new Map(floorMusicNameCatalog
    .filter(({ id }) => renamedTracks.some(([renamed]) => id === renamed))
    .map(({ id, asset }) => [id, '/assets/local/' + asset + '.opus']));
  assert.deepEqual(createFloorGallery(tracks, () => '').tracks,
    renamedTracks.map(([id, label]) => ({ label, src: '/assets/local/music-' + id + '.opus' })));
});

test('resolves the renamed floor cues and keeps the unique former titles callable', () => {
  const cues = [
    ...renamedTracks,
    ['bgm12', '轻快小调'],
    ['bgm17', '循环追索'],
    ['bgm21', '夜色漫步'],
    ['bgm22', '思绪失序'],
    ['bgm23', '网络攻防'],
    ['bgm24', '重新振作'],
  ];
  const text = cues.map(([, title]) => `音乐|${title}\n旁白|播放当前曲目。`).join('\n');
  const { graph, warnings } = compileFloorScript(text, floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.values(graph).map(node => node.music), cues.map(([id]) => id));
});
