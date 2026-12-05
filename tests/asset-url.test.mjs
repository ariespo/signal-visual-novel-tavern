import assert from 'node:assert/strict';
import test from 'node:test';
import { assetUrl, hostedTavernMediaBase, loadHostedMediaMap, setMediaBase } from '../game/asset-url.mjs';

test('routes published files and static portrait responses through the media index', async () => {
  const part = 'https://media.example.test/shard/r1/';
  const portrait = '/manifests/detail/performance-kurisu-a-default-nod-motion-v2.json';
  const basicPortrait = '/manifests/basic/performance-mayuri-b-default-still.json';
  const file = '/assets/imported/characters/红 莉栖.webp';
  const query = '/portrait-performance?detail=motion&variant=a&character=kurisu&action=nod';
  setMediaBase(hostedTavernMediaBase);
  assert.equal(await loadHostedMediaMap(async url => {
    assert.equal(url.href, hostedTavernMediaBase + 'media-map-close-v2.json');
    return Response.json({
      version: 1, parts: [part], files: { [file]: 0, [portrait]: 0 },
      portraits: {
        '["kurisu","a","","nod","motion"]': portrait,
        '["mayuri","b","","",""]': basicPortrait,
      },
    });
  }), true);
  const encoded = '/assets/imported/characters/%E7%BA%A2%20%E8%8E%89%E6%A0%96.webp';
  assert.equal(assetUrl(encoded + '?v=1'), part + encoded.slice(1) + '?v=1');
  assert.equal(assetUrl('/assets/local/hud-source-font.otf'), hostedTavernMediaBase + 'assets/local/hud-source-font.otf');
  assert.equal(assetUrl('/portrait-performance'), hostedTavernMediaBase + 'portrait-capabilities.json');
  assert.equal(assetUrl('/portrait-performance?detail=close'), hostedTavernMediaBase + 'portrait-detail-capabilities.json');
  assert.equal(assetUrl(query), part + portrait.slice(1));
  assert.equal(assetUrl('/portrait-performance?character=mayuri&variant=b'), hostedTavernMediaBase + basicPortrait.slice(1));
  assert.equal(await (await fetch(assetUrl(query.replace('kurisu', 'mayuri')))).json(), null);

  setMediaBase('http://127.0.0.1:47843/');
  assert.equal(assetUrl(query), 'http://127.0.0.1:47843' + query);
});

test('uses the published image sites even when the media map cannot load', async () => {
  setMediaBase(hostedTavernMediaBase);
  assert.equal(await loadHostedMediaMap(async () => Response.json({ version: 2 })), false);
  assert.equal(await loadHostedMediaMap(async () => { throw new Error('connection lost'); }), false);
  assert.equal(assetUrl('/assets.json'), hostedTavernMediaBase + 'assets.json');
  assert.equal(assetUrl('/assets/imported/characters/index.json'), hostedTavernMediaBase + 'assets/imported/characters/index.json');
  assert.equal(assetUrl('/assets/imported/effects/index.json'), hostedTavernMediaBase + 'assets/imported/effects/index.json');
  for (const role of ['suzuha', 'nae']) {
    const path = `/assets/imported/characters/${role}/a/still.webp`;
    assert.equal(assetUrl(path), `https://ariespo.github.io/signal-visual-novel-media-characters/r1${path}`);
  }
  assert.equal(assetUrl('/assets/imported/effects/video/ct01a.webm'),
    'https://ariespo.github.io/signal-visual-novel-media-effects/r1/assets/imported/effects/video/ct01a.webm');
  assert.equal(assetUrl('/portrait-performance?character=kurisu'), 'data:application/json,null');
});

test('retains the base media index if the close-up index is unavailable', async () => {
  setMediaBase(hostedTavernMediaBase);
  const seen = [];
  assert.equal(await loadHostedMediaMap(async url => {
    seen.push(url.href);
    return url.pathname.endsWith('/media-map.json')
      ? Response.json({ version: 1, parts: [], files: {}, portraits: {} }) : new Response(null, { status: 404 });
  }), true);
  assert.deepEqual(seen, ['media-map-close-v2.json', 'media-map.json'].map(name => hostedTavernMediaBase + name));
});

test('resolves published sharp motion without replacing the cached r1 index', () => {
  setMediaBase(hostedTavernMediaBase);
  const query = '/portrait-performance?character=kurisu&variant=c-lab-coat&expression=timeline-022&action=timeline-056&detail=sharp-motion';
  const site = 'https://ariespo.github.io/signal-visual-novel-media-motion-3/r1/';
  const stem = 'performance-kurisu-c-lab-coat-timeline-022-timeline-056-sharp-motion-v1';
  assert.equal(assetUrl(query), `${site}manifests/detail/${stem}.json`);
  assert.equal(assetUrl(`/assets/portrait-detail/${stem}-p37.webp`), `${site}assets/portrait-detail/${stem}-p37.webp`);
  assert.equal(assetUrl(query.replace('timeline-056', 'unknown')), 'data:application/json,null');
});

test('routes the shrine outfits to their published high-resolution stills and actions', () => {
  setMediaBase(hostedTavernMediaBase);
  const site = 'https://ariespo.github.io/signal-visual-novel-media-motion-3/r1/';
  const query = '/portrait-performance?character=ruka&variant=b-6&expression=timeline-027&detail=tight';
  const still = 'performance-ruka-b-6-timeline-027-still-tight-v1';
  assert.equal(assetUrl(query), `${site}manifests/detail/${still}.json`);
  assert.equal(assetUrl(`/assets/portrait-detail/${still}.webp`), `${site}assets/portrait-detail/${still}.webp`);
  assert.equal(assetUrl(query.replace('timeline-027', 'unknown')), 'data:application/json,null');

  const gesture = '/portrait-performance?character=ruka&variant=ac-2&expression=timeline-004&action=timeline-039&detail=sharp-motion';
  const motion = 'performance-ruka-ac-2-timeline-004-timeline-039-sharp-motion-v1';
  assert.equal(assetUrl(gesture), `${site}manifests/detail/${motion}.json`);
  assert.equal(assetUrl(`/assets/portrait-detail/${motion}-p2.webp`), `${site}assets/portrait-detail/${motion}-p2.webp`);
});
