import assert from 'node:assert/strict';
import test from 'node:test';
import { floorMusicNameCatalog } from '../game/floor-music.mjs';
import { createFloorGallery, floorOptions } from '../game/floor-resources.mjs';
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
