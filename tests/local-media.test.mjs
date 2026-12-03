import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createMediaBridge } from '../tools/local-media.mjs';

const tavernOrigin = 'http://localhost:8000';
const portraitQuery = 'character=actor&variant=uniform&expression=selector-010-01&action=nod';
const launcherFixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+v5FYAAAAASUVORK5CYII=', 'base64');
const upstreamRequests = [];
let upstream;
let bridge;
let fixtureDirectory;
let fixtureFile;

async function start(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}

function httpRequest(path, { method = 'GET', headers = {}, server = bridge, body } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = request({
      hostname: '127.0.0.1', port: server.address().port, path, method, headers,
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const bytes = Buffer.concat(chunks);
        resolve({ status: response.statusCode, headers: response.headers, body: bytes.toString('utf8'), bytes });
      });
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

before(async () => {
  const checkout = await realpath(new URL('../', import.meta.url));
  const local = join(checkout, '.local');
  await mkdir(local, { recursive: true });
  assert.equal(await realpath(local), local);
  fixtureDirectory = await mkdtemp(join(local, 'media-test-'));
  fixtureFile = join(fixtureDirectory, 'cover.png');
  await writeFile(fixtureFile, launcherFixture);

  upstream = createServer((incoming, response) => {
    upstreamRequests.push({ url: incoming.url, method: incoming.method, headers: incoming.headers });
    if (incoming.url === '/assets/local/hud-source-font.otf') {
      response.writeHead(200, { 'Content-Type': 'font/otf' });
      response.end('font fixture');
      return;
    }
    if (incoming.url.startsWith('/assets/local/')) {
      const partial = incoming.headers.range === 'bytes=1-2';
      response.writeHead(partial ? 206 : 200, {
        'Accept-Ranges': 'bytes',
        'Content-Type': 'audio/ogg',
        'Content-Length': partial ? 2 : 4,
        ...(partial ? { 'Content-Range': 'bytes 1-2/4' } : {}),
      });
      response.end(partial ? 'gg' : 'OggS');
      return;
    }
    if (incoming.url.endsWith('.webp')) {
      response.writeHead(200, { 'Content-Type': 'image/webp' });
      response.end('fixture');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'private=1' });
    response.end('{"available":true}');
  });
  await start(upstream);
  bridge = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, launcherArt: fixtureFile });
  await start(bridge);
});

after(async () => {
  await Promise.all([bridge, upstream].filter(Boolean).map(server =>
    new Promise(resolve => server.close(resolve))));
  if (fixtureFile) await unlink(fixtureFile);
  if (fixtureDirectory) await rmdir(fixtureDirectory);
});

test('serves the supplied launcher PNG as-is with origin checks and HEAD support', async () => {
  const requestCount = upstreamRequests.length;
  const headers = { Origin: 'http://tauri.localhost' };
  const result = await httpRequest('/launcher-art.png', { headers });
  assert.equal(result.status, 200);
  assert.equal(result.headers['access-control-allow-origin'], headers.Origin);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.headers['content-type'], 'image/png');
  assert.equal(result.headers['content-length'], String(launcherFixture.length));
  assert.deepEqual(result.bytes, launcherFixture);

  const head = await httpRequest('/launcher-art.png', { headers, method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-length'], result.headers['content-length']);
  assert.equal(head.bytes.length, 0);
  assert.equal((await httpRequest('/launcher-art.png?v=1', { headers })).status, 400);
  assert.equal((await httpRequest('/launcher-art.png', { headers: { Origin: 'https://unapproved.invalid' } })).status, 403);
  assert.equal(upstreamRequests.length, requestCount);
});

test('a missing launcher PNG responds with 404 without forwarding upstream', async () => {
  const requestCount = upstreamRequests.length;
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port,
    launcherArt: join(fixtureDirectory, 'missing.png') });
  await start(server);
  try {
    const missing = await httpRequest('/launcher-art.png', { headers: { Origin: tavernOrigin }, server });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers['access-control-allow-origin'], tavernOrigin);
    assert.equal(upstreamRequests.length, requestCount);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('saves portrait framing on the editor origin and reads it back on a Tavern origin', async () => {
  const file = join(fixtureDirectory, 'portrait-framing.json');
  const server = createMediaBridge({ portraitFramingFile: file });
  await start(server);
  try {
    const path = '/portrait-framing.json';
    const read = { headers: { Origin: tavernOrigin }, server };
    const config = { version: 1, roles: { kurisu: { 近: { scale: 1.1, y: -2 } } } };
    const body = JSON.stringify(config);
    const local = 'http://127.0.0.1:' + server.address().port;
    const headers = { Origin: local, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };

    const missing = await httpRequest(path, read);
    assert.equal(missing.status, 200);
    assert.equal(missing.headers['access-control-allow-origin'], tavernOrigin);
    assert.deepEqual(JSON.parse(missing.body), { version: 1, roles: {} });
    const forbidden = await httpRequest(path, { method: 'PUT', headers: { ...headers, Origin: tavernOrigin }, body, server });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.headers['access-control-allow-origin'], undefined);

    const write = { method: 'PUT', headers, body, server };
    const saved = await httpRequest(path, write);
    assert.equal(saved.status, 200);
    assert.deepEqual(JSON.parse(saved.body), config);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), config);
    const loaded = await httpRequest(path, read);
    assert.deepEqual(JSON.parse(loaded.body), config);
    assert.equal((await httpRequest(path, { ...read, method: 'HEAD' })).body, '');

    const failed = await httpRequest(path, {
      ...write, headers: { ...headers, 'Content-Length': 2 }, body: '{}',
    });
    assert.equal(failed.status, 400);
    assert.deepEqual(JSON.parse((await httpRequest(path, read)).body), config);
    assert.equal((await httpRequest(path, {
      ...write, headers: { ...headers, 'Content-Length': 32_768 }, body: ' '.repeat(32_768),
    })).status, 413);
    assert.equal((await httpRequest(path, {
      ...write, headers: { Origin: local, 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
      body: ' '.repeat(32_768),
    })).status, 413);
    assert.equal((await httpRequest(path, {
      ...write, headers: { ...headers, 'Content-Type': 'text/plain' },
    })).status, 415);

    const updated = { version: 1, roles: { mayuri: { 远: { scale: .9, y: 2 } } } };
    const updateBody = JSON.stringify(updated);
    const changes = await Promise.all([
      httpRequest(path, write),
      httpRequest(path, { ...write, headers: { ...headers, 'Content-Length': Buffer.byteLength(updateBody) }, body: updateBody }),
    ]);
    assert.deepEqual(changes.map(result => JSON.parse(result.body)), [config, updated]);
    assert.ok([body, updateBody].includes((await httpRequest(path, read)).body));
  } finally {
    await new Promise(resolve => server.close(resolve));
    await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
});

test('serves only the public game modules needed by the portrait editor', async () => {
  const page = await httpRequest('/tools/portrait-editor/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.equal(page.headers['x-frame-options'], 'DENY');
  assert.match(page.body, /editor\.mjs/);
  const editorModule = await httpRequest('/game/portrait-framing.mjs');
  assert.equal(editorModule.status, 200);
  assert.match(editorModule.headers['content-type'], /^text\/javascript/);
  assert.match(editorModule.body, /validatePortraitFraming/);
  assert.equal((await httpRequest('/stage.css')).status, 200);
  assert.equal((await httpRequest('/game/main.mjs')).status, 404);
  assert.equal((await httpRequest('/.local/portrait-framing.json')).status, 404);
  assert.equal((await httpRequest('/tools/portrait-framing-editor.mjs')).status, 404);
});

test('serves local E-mote files only with a manifest for the approved Tavern origin', async () => {
  const root = join(fixtureDirectory, 'emote');
  const driver = join(root, 'driver');
  const models = join(root, 'models');
  const manifest = join(root, 'manifest.json');
  const files = [join(driver, 'emoteplayer.js'), join(driver, 'emotedriver.js.mem'),
    join(driver, 'emotedriver.wasm'), join(models, 'actor.emtbytes')];
  const headers = { Origin: tavernOrigin };
  await Promise.all([driver, models].map(path => mkdir(path, { recursive: true })));
  await Promise.all(files.map((path, index) => writeFile(path, 'emote fixture ' + index)));
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, emoteRoot: root });
  await start(server);
  try {
    const requestCount = upstreamRequests.length;
    const scriptUrl = '/assets/emote/driver/emoteplayer.js';
    assert.equal((await httpRequest(scriptUrl, { server, headers })).status, 404);
    await writeFile(manifest, '{"models":[]}');
    const scenarios = [
      ['/assets/emote/manifest.json', 'application/json', '{"models":[]}'],
      [scriptUrl, 'text/javascript', 'emote fixture 0'],
      ['/assets/emote/driver/emotedriver.js.mem', 'application/octet-stream', 'emote fixture 1'],
      ['/assets/emote/driver/emotedriver.wasm', 'application/wasm', 'emote fixture 2'],
      ['/assets/emote/models/actor.emtbytes', 'application/octet-stream', 'emote fixture 3'],
    ];
    for (const [url, type, bytes] of scenarios) {
      const get = await httpRequest(url, { server, headers });
      assert.equal(get.status, 200);
      assert.equal(get.headers['content-type'].split(';')[0], type);
      assert.equal(get.headers['access-control-allow-origin'], tavernOrigin);
      assert.equal(get.headers['x-content-type-options'], 'nosniff');
      assert.equal(get.body, bytes);
      const head = await httpRequest(url, { server, headers, method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.headers['content-length'], String(Buffer.byteLength(bytes)));
      assert.equal(head.bytes.length, 0);
    }
    assert.equal((await httpRequest(scriptUrl + '?v=1', { server, headers })).status, 400);
    assert.equal((await httpRequest(scriptUrl, { server, headers, method: 'POST' })).status, 405);
    assert.equal((await httpRequest(scriptUrl, { server, headers: { Origin: 'https://third.party' } })).status, 403);
    assert.equal((await httpRequest('/assets/emote/driver/%2e%2e/manifest.json', { server, headers })).status, 404);
    assert.equal((await httpRequest('/assets/emote/models/emoteplayer.js', { server, headers })).status, 404);
    assert.equal(upstreamRequests.length, requestCount);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all([...files, manifest].map(path => unlink(path).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    })));
    await Promise.all([driver, models].map(path => rmdir(path)));
    await rmdir(root);
  }
});

test('keeps E-mote directory links from exposing files outside the configured root', async () => {
  const root = join(fixtureDirectory, 'emote-junction');
  const other = join(fixtureDirectory, 'another-directory');
  const binding = join(root, 'driver');
  const manifest = join(root, 'manifest.json');
  const file = join(other, 'emoteplayer.js');
  const headers = { Origin: tavernOrigin };
  await Promise.all([mkdir(root), mkdir(other)]);
  await Promise.all([writeFile(file, 'do not serve'), writeFile(manifest, '{"models":[]}')]);
  await symlink(other, binding, 'junction');
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, emoteRoot: root });
  await start(server);
  try {
    assert.equal((await httpRequest('/assets/emote/manifest.json', { server, headers })).status, 200);
    assert.equal((await httpRequest('/assets/emote/driver/emoteplayer.js', { server, headers })).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all([file, manifest, binding].map(path => unlink(path)));
    await Promise.all([rmdir(root), rmdir(other)]);
  }
});

test('lists only permitted installed floor media and serves the requested audio slice', async () => {
  const mediaRoot = join(fixtureDirectory, 'floor');
  const directory = join(mediaRoot, 'music');
  const sceneDirectory = join(mediaRoot, 'scenes');
  const trackPath = join(directory, 'music-bgm01.opus');
  const unknownPath = join(directory, 'music-bgm99.opus');
  const sceneName = 'scene-bg001n4.webp';
  const removedName = 'scene-bg017n1.webp';
  const scenePath = join(sceneDirectory, sceneName);
  const removedPath = join(sceneDirectory, removedName);
  const payload = Buffer.from('OggS test track');
  await Promise.all([directory, sceneDirectory].map(path => mkdir(path, { recursive: true })));
  await Promise.all([
    writeFile(trackPath, payload), writeFile(unknownPath, payload),
    writeFile(scenePath, 'fixture'), writeFile(removedPath, 'fixture'),
  ]);
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, floorMediaRoot: mediaRoot });
  await start(server);
  try {
    const requestCount = upstreamRequests.length;
    const headers = { Origin: tavernOrigin };
    const catalog = await httpRequest('/floor-media.json', { headers, server });
    assert.equal(catalog.status, 200);
    assert.deepEqual(JSON.parse(catalog.body), ['music-bgm01.opus', sceneName]);
    assert.equal((await httpRequest('/assets/local/' + sceneName, { headers, server })).status, 200);
    assert.equal((await httpRequest('/assets/local/' + removedName, { headers, server })).status, 404);
    const path = '/assets/local/music-bgm01.opus';
    const sample = await httpRequest(path, { headers: { ...headers, Range: 'bytes=0-3' }, server });
    assert.equal(sample.status, 206);
    assert.equal(sample.headers['content-type'], 'audio/ogg');
    assert.equal(sample.headers['content-range'], `bytes 0-3/${payload.length}`);
    assert.equal(sample.body, 'OggS');
    assert.equal((await httpRequest(path, { headers, method: 'HEAD', server })).bytes.length, 0);
    assert.equal((await httpRequest(path, { headers: { ...headers, Range: 'bytes=999-' }, server })).status, 416);
    assert.equal((await httpRequest('/assets/local/music-bgm99.opus', { headers, server })).status, 404);
    assert.equal(upstreamRequests.length, requestCount);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all([trackPath, unknownPath, scenePath, removedPath].map(path => unlink(path)));
    await Promise.all([rmdir(directory), rmdir(sceneDirectory)]);
    await rmdir(mediaRoot);
  }
});

test('bridges catalog GET and HEAD requests for the configured origin', async () => {
  const headers = { Origin: tavernOrigin, Cookie: 'session=secret', Authorization: 'secret' };
  const result = await httpRequest('/assets.json', { headers });
  assert.equal(result.status, 200);
  assert.equal(result.headers['access-control-allow-origin'], tavernOrigin);
  assert.equal(result.headers.vary, 'Origin');
  assert.equal(result.headers['set-cookie'], undefined);
  assert.equal(result.body, '{"available":true}');
  assert.equal(upstreamRequests.at(-1).headers.cookie, undefined);
  assert.equal(upstreamRequests.at(-1).headers.authorization, undefined);

  const desktop = await httpRequest('/assets.json', { headers: { Origin: 'http://tauri.localhost' } });
  assert.equal(desktop.status, 200);
  assert.equal(desktop.headers['access-control-allow-origin'], 'http://tauri.localhost');

  const head = await httpRequest('/portrait-performance?' + portraitQuery, { headers, method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
  assert.equal(upstreamRequests.at(-1).method, 'HEAD');
  assert.equal(upstreamRequests.at(-1).url, '/portrait-performance?' + portraitQuery);
});

test('serves the character catalog, font and stills to Chrome Tavern on port 8009', async () => {
  for (const origin of ['http://127.0.0.1:8009', 'http://localhost:8009']) {
    const headers = { Origin: origin };
    const catalog = await httpRequest('/assets/imported/characters/index.json', { headers });
    assert.equal(catalog.status, 200, origin);
    assert.equal(catalog.headers['access-control-allow-origin'], origin);

    const font = await httpRequest('/assets/local/hud-source-font.otf', { headers });
    assert.equal(font.status, 200);
    assert.equal(font.headers['access-control-allow-origin'], origin);
    assert.equal(font.headers['content-type'], 'font/otf');
    assert.equal(font.body, 'font fixture');

    const portrait = await httpRequest('/assets/imported/characters/kurisu/c-lab-coat/still.webp', {
      headers: { Referer: origin + '/', 'Sec-Fetch-Site': 'same-site' },
    });
    assert.equal(portrait.status, 200);
    assert.equal(portrait.headers['content-type'], 'image/webp');
  }
  const otherPort = await httpRequest('/assets.json', { headers: { Origin: 'http://127.0.0.1:8010' } });
  assert.equal(otherPort.status, 403);
  assert.equal(otherPort.headers['access-control-allow-origin'], undefined);
});

test('routes high-detail requests to the local renderer and rejects unknown detail values', async () => {
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, portraitDetailRoot: fixtureDirectory });
  await start(server);
  try {
    const count = upstreamRequests.length;
    const headers = { Origin: tavernOrigin };
    const path = '/portrait-performance?detail=close';
    const availability = await httpRequest(path, { headers, server });
    assert.equal(availability.status, 200);
    assert.deepEqual(JSON.parse(availability.body), { available: false });
    assert.equal((await httpRequest(path + '&' + portraitQuery, { headers, server })).status, 200);
    assert.equal((await httpRequest('/portrait-performance?detail=tight&' + portraitQuery, { headers, server })).status, 200);
    for (const detail of ['motion', 'tight-motion']) {
      const motion = '/portrait-performance?detail=' + detail;
      const result = await httpRequest(motion + '&' + portraitQuery, { headers, server });
      assert.equal(result.status, 200, detail);
      assert.equal(JSON.parse(result.body), null);
      assert.equal((await httpRequest(motion + '&character=actor&variant=uniform', { headers, server })).status, 400);
    }
    assert.equal((await httpRequest('/portrait-performance?detail=other&' + portraitQuery, { headers, server })).status, 400);
    assert.equal((await httpRequest('/assets/portrait-detail/performance-unknown.webp', { headers, server })).status, 404);
    assert.equal(upstreamRequests.length, count);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('allows another request for a supported portrait after a render failure', async () => {
  const root = await mkdtemp(join(fixtureDirectory, 'portrait-retry-'));
  const directory = join(root, 'portrait-detail');
  const catalog = join(root, 'catalog.json');
  const config = join(root, 'portrait-detail-config.json');
  const source = 'performance-actor-uniform-default-still.webp';
  const page = join(directory, source);
  const manifest = join(directory, 'performance-actor-uniform-default-still.json');
  await Promise.all([
    writeFile(catalog, JSON.stringify({ characters: [{ id: 'actor', variants: [{ id: 'uniform' }] }] })),
    // Node exits with an error when invoked as the Python renderer.
    writeFile(config, JSON.stringify({
      catalog, helpers: root, models: root, library: root, renderer: process.execPath, python: process.execPath,
    })),
  ]);
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, portraitDetailRoot: root });
  await start(server);
  try {
    const options = { headers: { Origin: tavernOrigin }, server };
    const route = '/portrait-performance?detail=close&character=actor&variant=uniform';
    const probe = await httpRequest(route, { ...options, method: 'HEAD' });
    assert.equal(probe.status, 200);
    assert.equal(probe.body, '');
    assert.equal((await httpRequest(route + '&expression=timeline-123', options)).status, 400);
    const failed = await httpRequest(route, options);
    assert.equal(failed.status, 503);
    assert.equal(JSON.parse(failed.body), null);
    await Promise.all([
      writeFile(page, 'image fixture'),
      writeFile(manifest, JSON.stringify({
        character: 'actor', variant: 'uniform', expression: '', action: '',
        detail: 'close', width: 2304, height: 2304, src: source, frames: [{}],
      })),
    ]);
    const recovered = await httpRequest(route, options);
    assert.equal(recovered.status, 200);
    assert.equal(JSON.parse(recovered.body).src, '/assets/portrait-detail/' + source);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all([page, manifest].map(file => unlink(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    })));
    await rmdir(directory);
    await Promise.all([catalog, config].map(file => unlink(file)));
    await rmdir(root);
  }
});

test('caches versioned compact atlas pages and keeps legacy pages fresh', async () => {
  const directory = join(fixtureDirectory, 'portrait-detail');
  const compact = ['v1', 'v2'].map(version => `performance-actor-uniform-default-nod-tight-motion-${version}-p1.webp`);
  const legacy = 'performance-actor-uniform-default-nod-tight-v1-p1.webp';
  const files = [...compact, legacy].map(name => join(directory, name));
  await mkdir(directory);
  await Promise.all(files.map(file => writeFile(file, 'image fixture')));
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, portraitDetailRoot: fixtureDirectory });
  await start(server);
  try {
    const headers = { Origin: tavernOrigin, Connection: 'close' };
    for (const page of compact) {
      const result = await httpRequest('/assets/portrait-detail/' + page, { headers, server });
      assert.equal(result.status, 200);
      assert.equal(result.headers['cache-control'], 'private, max-age=31536000, immutable');
      assert.equal(result.headers['access-control-allow-origin'], tavernOrigin);
    }
    const second = await httpRequest('/assets/portrait-detail/' + legacy, { headers, server });
    assert.equal(second.status, 200);
    assert.equal(second.headers['cache-control'], 'no-store');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all(files.map(file => unlink(file)));
    await rmdir(directory);
  }
});

test('serves an existing compact atlas until a complete repacked atlas is available', async () => {
  const root = await mkdtemp(join(fixtureDirectory, 'portrait-pack-'));
  const directory = join(root, 'portrait-detail');
  const catalog = join(root, 'catalog.json');
  const config = join(root, 'portrait-detail-config.json');
  const files = [];
  const addFile = async (path, text) => {
    await writeFile(path, text);
    files.push(path);
  };
  await Promise.all([
    addFile(catalog, JSON.stringify({ characters: [{ id: 'actor', variants: [{ id: 'uniform',
      actions: [{ id: 'nod', durationMs: 100 }] }] }] })),
    addFile(config, JSON.stringify({ catalog, helpers: root, models: root, library: root,
      renderer: process.execPath, python: process.execPath })),
  ]);
  const server = createMediaBridge({ upstream: 'http://localhost:' + upstream.address().port, portraitDetailRoot: root });
  await start(server);
  try {
    const route = '/portrait-performance?detail=motion&character=actor&variant=uniform&action=nod';
    const load = async () => {
      const result = await httpRequest(route, { headers: { Origin: tavernOrigin }, server });
      assert.equal(result.status, 200);
      return JSON.parse(result.body)?.src;
    };
    assert.equal(await load(), undefined);
    const previous = 'performance-actor-uniform-default-nod-motion-v1';
    const repacked = 'performance-actor-uniform-default-nod-motion-v2';
    for (const stem of [previous, repacked]) {
      await addFile(join(directory, stem + '.json'), JSON.stringify({
        character: 'actor', variant: 'uniform', expression: '', action: 'nod', detail: 'motion',
        width: 1536, height: 1536, frameRate: 30, src: stem + '.webp', frames: [{}],
      }));
      if (stem === repacked) assert.equal(await load(), '/assets/portrait-detail/' + previous + '.webp');
      await addFile(join(directory, stem + '.webp'), 'image fixture');
      assert.equal(await load(), '/assets/portrait-detail/' + stem + '.webp');
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await Promise.all(files.map(file => unlink(file)));
    await rmdir(directory);
    await rmdir(root);
  }
});

test('preserves byte ranges and accepts CORS preflight for Range', async () => {
  const path = '/assets/local/scene-music.ogg';
  const preflight = await httpRequest(path, {
    method: 'OPTIONS',
    headers: {
      Origin: tavernOrigin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Range',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-headers'], 'Range');
  assert.equal(preflight.headers['access-control-allow-origin'], tavernOrigin);

  const bytes = await httpRequest(path, { headers: { Origin: tavernOrigin, Range: 'bytes=1-2' } });
  assert.equal(bytes.status, 206);
  assert.equal(bytes.headers['content-range'], 'bytes 1-2/4');
  assert.equal(bytes.headers['accept-ranges'], 'bytes');
  assert.equal(bytes.headers['access-control-expose-headers'], 'Accept-Ranges, Content-Range');
  assert.equal(bytes.body, 'gg');
});

test('allows static browser media with an approved Referer when Origin is absent', async () => {
  const browser = { 'Sec-Fetch-Site': 'same-site', Referer: tavernOrigin + '/scripts/extensions/sample/style.css' };
  const result = await httpRequest('/assets/imported/characters/%E8%A7%92%E8%89%B2/actor.webp', { headers: browser });
  assert.equal(result.status, 200);
  assert.equal(result.headers['access-control-allow-origin'], undefined);
  assert.equal(upstreamRequests.at(-1).url, '/assets/imported/characters/%E8%A7%92%E8%89%B2/actor.webp');

  const beforePortrait = upstreamRequests.length;
  assert.equal((await httpRequest('/portrait-performance?' + portraitQuery, { headers: browser })).status, 403);
  assert.equal(upstreamRequests.length, beforePortrait);
});

test('rejects unapproved origins, non-media paths, and invalid portrait queries at the bridge', async () => {
  const beforeRequests = upstreamRequests.length;
  const origin = { Origin: tavernOrigin };
  const denied = [
    ['/assets.json', { headers: { Origin: tavernOrigin + '.invalid' } }, 403],
    ['/assets.json', { headers: { ...origin, Host: 'rebound.invalid' } }, 403],
    ['/assets/local/scene-music.ogg', { headers: { 'Sec-Fetch-Site': 'same-site' } }, 403],
    ['/assets.json', { headers: origin, method: 'POST' }, 405],
    ['/assets.json', { headers: { ...origin, 'Transfer-Encoding': 'chunked' } }, 400],
    ['/game/main.mjs', { headers: origin }, 404],
    ['/assets/local/../local/scene-music.ogg', { headers: origin }, 404],
    ['/assets/imported/characters/%2e%2e/private.webp', { headers: origin }, 404],
    ['/assets/imported/characters/portrait-render-config.json', { headers: origin }, 404],
    ['/assets/imported/characters/performances/other.webp', { headers: origin }, 404],
    ['/assets.json?chat=example', { headers: origin }, 400],
    ['/portrait-performance?character=actor&character=other&variant=uniform', { headers: origin }, 400],
    ['/portrait-performance?character=actor&variant=uniform&action=invalid', { headers: origin }, 400],
  ];
  for (const [path, options, expectedStatus] of denied) {
    assert.equal((await httpRequest(path, options)).status, expectedStatus, path);
  }
  assert.equal(upstreamRequests.length, beforeRequests);
});

test('requires exact origin overrides and a loopback upstream', () => {
  const upstream = 'http://127.0.0.1:47841';
  assert.throws(() => createMediaBridge({ upstream: 'http://example.com' }), /loopback/);
  assert.throws(() => createMediaBridge({ upstream: 'http://127.0.0.1:47841/route' }), /loopback/);
  assert.throws(() => createMediaBridge({ upstream, origins: '*' }), /origin/i);
});
