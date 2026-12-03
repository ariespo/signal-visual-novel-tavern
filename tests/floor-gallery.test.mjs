import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { floorMusicNameCatalog } from '../game/floor-music.mjs';
import { createFloorGallery, floorOptions } from '../game/floor-resources.mjs';
import { floorSceneAssets, floorSceneGroups, resolveFloorSceneImage } from '../game/floor-scenes.mjs';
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

test('resolves bundled convention hall cues in the story and lists the same image in the gallery', () => {
  const cues = ['漫展馆内', '同人展馆内', '漫展摊位区', '漫展室内', '同人展室内', 'convention-hall'];
  const text = cues.map(cue => `场景|${cue}\n旁白|走进展馆。`).join('\n');
  const { graph, warnings } = compileFloorScript(text, floorOptions({ characters: new Map() }));
  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.values(graph).map(node => node.scene), cues.map(() => 'convention-hall'));

  const resolveLocal = asset => asset === 'background-lab' ? '/local-lab.webp' : '';
  const sceneImage = id => resolveFloorSceneImage(id, resolveLocal);
  const src = new URL('../assets/scenes/convention-hall.webp', import.meta.url).href;
  assert.equal(sceneImage('convention-hall'), src);
  assert.deepEqual(createFloorGallery(new Map(), sceneImage).scenes.find(scene => scene.label === '漫展馆内'),
    { label: '漫展馆内', src });
  assert.equal(sceneImage('workshop'), '/local-lab.webp');
});

test('packages every bundled floor background as a 3072 by 1728 WebP', () => {
  const sceneImage = id => resolveFloorSceneImage(id, () => '');
  const bundled = floorSceneGroups.map(scene => sceneImage(scene.default)).filter(Boolean);
  assert.ok(bundled.length > 0);
  for (const src of bundled) {
    const header = readFileSync(new URL(src));
    assert.equal(header.toString('ascii', 0, 4), 'RIFF', src);
    assert.equal(header.toString('ascii', 8, 12), 'WEBP', src);
    const chunk = header.toString('ascii', 12, 16);
    let size;
    if (chunk === 'VP8X') {
      size = [header.readUIntLE(24, 3) + 1, header.readUIntLE(27, 3) + 1];
    } else if (chunk === 'VP8 ') {
      size = [header.readUInt16LE(26) & 0x3fff, header.readUInt16LE(28) & 0x3fff];
    } else if (chunk === 'VP8L') {
      const dimensions = header.readUInt32LE(21);
      size = [(dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1];
    }
    assert.deepEqual(size, [3072, 1728], src);
  }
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
