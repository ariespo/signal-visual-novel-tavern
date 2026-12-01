import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloorGallery } from '../game/floor-resources.mjs';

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
