import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultTavernMediaBase, resolveTavernMediaBase } from '../tavern/media-base.mjs';

const alternate = 'http://127.0.0.1:47843/';

test('uses the editor-capable alternate when the standard bridge is older', async () => {
  const probed = [];
  const fetch = async (url, { method }) => {
    assert.equal(method, 'HEAD');
    assert.equal(url.pathname, '/portrait-framing.json');
    probed.push(url.port);
    return new Response(null, { status: url.port === '47843' ? 200 : 404,
      headers: { 'Content-Type': 'application/json' } });
  };
  assert.equal(await resolveTavernMediaBase(defaultTavernMediaBase, fetch), alternate);
  assert.deepEqual(probed, ['47842', '47843']);
});

test('prefers the standard bridge and preserves the default if neither supports the editor', async () => {
  const json = async () => new Response(null, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  const html = async () => new Response(null, { headers: { 'Content-Type': 'text/html' } });
  assert.equal(await resolveTavernMediaBase(defaultTavernMediaBase, json), defaultTavernMediaBase);
  assert.equal(await resolveTavernMediaBase(defaultTavernMediaBase, html), defaultTavernMediaBase);
});

test('does not probe when a custom source was specified', async () => {
  const source = 'https://media.example.test/preview/';
  assert.equal(await resolveTavernMediaBase(source, () => assert.fail('Unexpected probe')), source);
});

test('published players select the hosted source for the old card default with no loopback probes', async () => {
  const hosted = 'https://media.example.test/r1/';
  const fetch = () => assert.fail('Unexpected probe');
  assert.equal(await resolveTavernMediaBase(defaultTavernMediaBase, fetch, hosted), hosted);
  assert.equal(await resolveTavernMediaBase(alternate, fetch, hosted), alternate);
  assert.equal(await resolveTavernMediaBase(undefined, fetch, hosted), undefined);
});
