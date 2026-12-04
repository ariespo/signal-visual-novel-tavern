import assert from 'node:assert/strict';
import test from 'node:test';
import { hostedTavernMediaBase } from '../game/asset-url.mjs';
import { openingMediaPack } from '../game/opening-media-pack.mjs';

const urls = openingMediaPack.entries.map(({ url }) => new URL(url));

test('the opening pack contains unique, versioned paths on the hosted media sites', () => {
  const base = new URL(hostedTavernMediaBase);
  const [, repo, version] = base.pathname.split('/');
  assert.equal(openingMediaPack.id, version + '-opening');
  assert.equal(new Set(urls.map(url => url.href)).size, urls.length);
  for (const [index, url] of urls.entries()) {
    const [, part, assetVersion] = url.pathname.split('/');
    assert.equal(url.origin, base.origin);
    assert.ok(part === repo || part.startsWith(repo + '-'));
    assert.equal(assetVersion, version);
    assert.equal(url.search + url.hash, '');
    const { bytes } = openingMediaPack.entries[index];
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0, url.href);
  }
  for (const suffix of ['media-map.json', 'floor-media.json', 'portrait-detail-capabilities.json', 'hud-dialogue.png', 'title-audio.opus']) {
    assert.ok(urls.some(url => url.pathname.endsWith('/' + suffix)), suffix);
  }
});

test('the opening pack includes scene backgrounds and moving portraits used at both locations', () => {
  for (const scene of ['scene-bg001a4.webp', 'scene-bg004a1.webp', 'scene-bg006a1.webp']) {
    assert.ok(urls.some(url => url.pathname.endsWith('/assets/local/' + scene)), scene);
  }
  const manifests = urls.filter(url => /\/manifests\/(?:basic|detail)\//.test(url.pathname));
  for (const character of ['suzuha', 'nae', 'yugo', 'mayuri', 'ruka', 'faris', 'daru', 'moeka', 'kurisu']) {
    assert.ok(manifests.some(url => url.pathname.includes(`performance-${character}-`) && url.pathname.includes('-motion-')), character);
  }
  assert.ok(manifests.some(url => url.pathname.includes('performance-kurisu-c-lab-coat-') && url.pathname.includes('-tight-motion-')));
  assert.ok(manifests.some(url => url.pathname.includes('performance-kurisu-c-lab-coat-') && url.pathname.includes('-sharp-motion-')));
  assert.ok(urls.some(url => /performance-suzuha-.+-motion-.+\.webp$/.test(url.pathname)));
});
