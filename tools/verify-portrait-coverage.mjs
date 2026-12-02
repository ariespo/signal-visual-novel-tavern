import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setMediaBase } from '../game/asset-url.mjs';
import { floorOptions } from '../game/floor-resources.mjs';
import { compileFloorScript } from '../game/floor-script.mjs';
import { createStageCatalog, resolveStageFrame } from '../game/stage-model.mjs';

const [origin = 'http://127.0.0.1:47842/', worldbookPath] = process.argv.slice(2);
const mediaBase = new URL(origin);
const reference = await readFile(new URL('../docs/角色立绘列表.md', import.meta.url), 'utf8');
const portraitBase = new URL('/assets/imported/characters/', mediaBase);
setMediaBase(mediaBase.href);

async function load(url, method = 'GET') {
  const response = await fetch(url, { method, signal: AbortSignal.timeout(10000) });
  assert.ok(response.ok, `${method} ${url} returned ${response.status}`);
  return response;
}

const { characters } = await (await load(new URL('index.json', portraitBase))).json();
const catalog = createStageCatalog({ characters });
const options = floorOptions(catalog);
const models = new Map(characters.flatMap(character => character.variants.map(variant =>
  [`${character.id}/${variant.id}`, variant])));

function verifyTable(content) {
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
      for (const name of expressionNames.split('、')) {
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
    }
  }
  const missing = [...models.keys()].filter(model => !visited.has(model));
  assert.equal(missing.length, 0, `Models missing from the table: ${missing.join(', ')}`);
  return { models: visited.size, expressions, actions };
}

const result = { characters: characters.length, ...verifyTable(reference) };
if (worldbookPath) {
  const worldbook = JSON.parse(await readFile(worldbookPath, 'utf8'));
  const table = Object.values(worldbook.entries).find(entry => entry.comment === '角色立绘调用表' && !entry.disable);
  assert.ok(table, 'Worldbook has no active portrait table');
  assert.deepEqual(verifyTable(table.content), {
    models: result.models, expressions: result.expressions, actions: result.actions,
  });
  result.worldbook = 'verified';
}

const stills = [...models.values()].map(variant => {
  assert.ok(variant.still, `${variant.native} has no still`);
  return new URL(variant.still, portraitBase);
});
for (let index = 0; index < stills.length; index += 5) {
  await Promise.all(stills.slice(index, index + 5).map(async url => {
    const response = await load(url, 'HEAD');
    assert.match(response.headers.get('content-type') ?? '', /^image\//u, url.href);
  }));
}

console.log(JSON.stringify({ ...result, servedStills: stills.length }));
