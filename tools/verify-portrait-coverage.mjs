import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assetUrl, hostedTavernMediaBase, loadHostedMediaMap, setMediaBase, usesHostedMedia } from '../game/asset-url.mjs';
import { floorOptions } from '../game/floor-resources.mjs';
import { compileFloorScript } from '../game/floor-script.mjs';
import { createStageCatalog, resolveStageFrame } from '../game/stage-model.mjs';

const args = process.argv.slice(2);
const checkClose = args.includes('--close');
const defaultOrigin = checkClose ? hostedTavernMediaBase : 'http://127.0.0.1:47842/';
const [origin = defaultOrigin, worldbookPath] = args.filter(arg => arg !== '--close');
const mediaBase = new URL(origin);
const reference = await readFile(new URL('../docs/角色立绘列表.md', import.meta.url), 'utf8');
const portraitBase = new URL('/assets/imported/characters/', mediaBase);
setMediaBase(mediaBase.href);
if (checkClose && usesHostedMedia()) {
  assert.ok(await loadHostedMediaMap(), 'Could not load the hosted media map');
}

async function load(url, method = 'GET') {
  const response = await fetch(url, { method, signal: AbortSignal.timeout(10000) });
  assert.ok(response.ok, `${method} ${url} returned ${response.status}`);
  return response;
}

const indexUrl = checkClose ? assetUrl('/assets/imported/characters/index.json') : new URL('index.json', portraitBase);
const { characters } = await (await load(indexUrl)).json();
const catalog = createStageCatalog({ characters });
const options = floorOptions(catalog);
const models = new Map(characters.flatMap(character => character.variants.map(variant =>
  [`${character.id}/${variant.id}`, variant])));

function verifyTable(content, closeCues) {
  const visited = new Set();
  let roleName;
  let expressions = 0;
  let actions = 0;
  for (const line of content.split(/\r?\n/u)) {
    if (line.startsWith('## ')) roleName = line.slice(3).trim();
    if (!roleName || !line.startsWith('|')) continue;
    const [outfits, expressionNames, actionNames] = line.split('|').slice(1, -1).map(cell => cell.trim());
    if (!outfits?.includes('/') || outfits === '服装/姿势' || outfits.startsWith('`')) continue;
    const role = options.roles.get(roleName);
    assert.ok(role, `Unknown portrait role: ${roleName}`);
    for (const outfitPose of outfits.split('、')) {
      const [outfit, pose] = outfitPose.split('/');
      const variant = role.variants[outfit]?.[pose];
      const key = `${role.id}/${variant}`;
      assert.ok(models.has(key), `${roleName} ${outfitPose} has no imported model`);
      assert.ok(!visited.has(key), `${roleName} ${outfitPose} appears twice`);
      visited.add(key);
      const names = expressionNames.split('、');
      for (const name of names) {
        assert.ok(options.resolveExpression(role.id, variant, name), `${roleName} ${outfitPose} cannot show ${name}`);
        expressions++;
      }
      for (const name of actionNames.split('、')) {
        const action = options.resolveAction(role.id, variant, name);
        assert.ok(action, `${roleName} ${outfitPose} cannot play ${name}`);
        // Absolute source timelines cannot be rendered alongside a selected expression.
        const timeline = models.get(key).timelines?.find(entry => entry.id === action);
        assert.notEqual(timeline?.difference, false, `${roleName} ${outfitPose} ${name} is an absolute timeline`);
        actions++;
      }
      let previous;
      for (const [distance, x] of [['远', 38], ['中', 50], ['近', 71]]) {
        const line = `${roleName}|服装=${outfit}|姿势=${pose}|表情=默认|站位=${x}%|远近=${distance}|测试台词`;
        const { graph, warnings } = compileFloorScript(line, options);
        assert.deepEqual(warnings, [], line);
        const [actor] = resolveStageFrame(Object.values(graph)[0], catalog).actors;
        assert.equal(actor.variant, variant, line);
        assert.equal(actor.x, x, line);
        if (previous) {
          assert.ok(actor.scale > previous.scale && actor.z > previous.z, `${line} did not move forward`);
        }
        previous = actor;
      }
      if (closeCues) {
        for (const name of ['默认', ...names]) {
          const line = `${roleName}|服装=${outfit}|姿势=${pose}|表情=${name}|远近=近|测试台词`;
          const { graph, warnings } = compileFloorScript(line, options);
          assert.deepEqual(warnings, [], line);
          const [actor] = resolveStageFrame(Object.values(graph)[0], catalog).actors;
          assert.ok(actor, line);
          const cue = [actor.character, actor.variant, actor.expression];
          const key = JSON.stringify(cue);
          if (!closeCues.has(key)) closeCues.set(key, { cue, label: `${roleName} ${outfitPose} ${name}` });
        }
      }
    }
  }
  const missing = [...models.keys()].filter(model => !visited.has(model));
  assert.equal(missing.length, 0, `Models missing from the table: ${missing.join(', ')}`);
  return { models: visited.size, expressions, actions };
}

async function verifyImage(url) {
  const response = await load(url, 'HEAD');
  assert.match(response.headers.get('content-type') ?? '', /^image\//u, String(url));
}

async function verifyCloseCues(cues) {
  const { available, tight } = await (await load(assetUrl('/portrait-performance?detail=close'))).json();
  assert.ok(available === true && tight === true, 'Media capabilities do not advertise tight close-ups');
  const manifestProblems = new Map();
  const closeCatalog = createStageCatalog({
    characters,
    detailAvailable: true,
    tightDetailAvailable: true,
    async loadPerformance(character, variant, expression, action, detail) {
      const query = new URLSearchParams({ character, variant, expression, action, detail });
      const url = assetUrl('/portrait-performance?' + query);
      const key = JSON.stringify([character, variant, expression]);
      const recordProblem = (reason, message) => {
        manifestProblems.set(key, { reason, message });
        return null;
      };
      if (url.startsWith('data:')) return recordProblem('missing-manifest', 'No tight route in the hosted media map');
      let manifest;
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (response.status === 400 || response.status === 404) {
          return recordProblem('missing-manifest', `${url} returned ${response.status}`);
        }
        if (!response.ok) return recordProblem('manifest-unavailable', `${url} returned ${response.status}`);
        manifest = await response.json();
      } catch (error) {
        return recordProblem('manifest-unavailable', `${url}: ${error.message}`);
      }
      if (!manifest) return recordProblem('missing-manifest', url);
      if (manifest.width !== 4096 || ![2560, 2688].includes(manifest.height)) {
        return recordProblem('invalid-dimensions', `${manifest.width}×${manifest.height} at ${url}`);
      }
      return manifest;
    },
  });

  const checkedPages = new Map();
  async function check({ cue, label }) {
    const entry = await closeCatalog.requestPerformance(...cue, '', 'tight');
    if (!entry) {
      const problem = manifestProblems.get(JSON.stringify(cue)) ?? { reason: 'invalid-manifest' };
      return { cue, label, issues: [problem] };
    }
    const issues = [];
    if (!entry.frames[0].mouth[1] || !entry.frames[0].mouth[2]) issues.push({ reason: 'missing-open-mouth' });
    if (!entry.hasBlink) issues.push({ reason: 'missing-blink' });
    for (const { src } of entry.pages) {
      if (!checkedPages.has(src)) checkedPages.set(src, verifyImage(src));
      try {
        await checkedPages.get(src);
      } catch (error) {
        issues.push({ reason: 'atlas-unavailable', message: `${src}: ${error.message}` });
      }
    }
    return issues.length ? { cue, label, issues } : null;
  }

  const rows = [...cues.values()];
  const failures = [];
  for (let index = 0; index < rows.length; index += 10) {
    failures.push(...(await Promise.all(rows.slice(index, index + 10).map(check))).filter(Boolean));
  }
  const byReason = {};
  for (const { issues } of failures) {
    for (const { reason } of issues) byReason[reason] = (byReason[reason] ?? 0) + 1;
  }
  return { checked: rows.length, verified: rows.length - failures.length, atlasPages: checkedPages.size, byReason, failures };
}

const closeCues = checkClose ? new Map() : undefined;
const result = { characters: characters.length, ...verifyTable(reference, closeCues) };
if (worldbookPath) {
  const worldbook = JSON.parse(await readFile(worldbookPath, 'utf8'));
  const table = Object.values(worldbook.entries).find(entry => entry.comment === '角色立绘调用表' && !entry.disable);
  assert.ok(table, 'Worldbook has no active portrait table');
  assert.deepEqual(verifyTable(table.content, closeCues), {
    models: result.models, expressions: result.expressions, actions: result.actions,
  });
  result.worldbook = 'verified';
}

const stills = [...models.values()].map(variant => {
  assert.ok(variant.still, `${variant.native} has no still`);
  return checkClose ? assetUrl('/assets/imported/characters/' + variant.still) : new URL(variant.still, portraitBase);
});
for (let index = 0; index < stills.length; index += 5) {
  await Promise.all(stills.slice(index, index + 5).map(verifyImage));
}

if (checkClose) {
  result.closeCoverage = await verifyCloseCues(closeCues);
  if (result.closeCoverage.failures.length) process.exitCode = 1;
}
console.log(JSON.stringify({ ...result, servedStills: stills.length }));
