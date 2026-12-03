import { occludingCloseActors } from './close-framing.mjs';

const distances = new Map([
  ['远', { scale: 1, y: 0, z: -20 }],
  ['中', { scale: 1.5625, y: 46, z: 0, highDetail: true }],
  ['近', { scale: 3.1, y: 0, z: 20, halfBody: true }],
]);
const positions = new Map([['左', 38], ['中', 50], ['右', 62]]);
const parameter = /^(服装|姿势|表情|动作|站位|远近)\s*[=＝]\s*(.*)$/u;
const portraitStates = new WeakMap();

function parseDialogue(fields, narration) {
  const params = new Map();
  let textStart = 1;
  while (!narration && textStart < fields.length - 1) {
    const match = parameter.exec(fields[textStart].trim());
    if (!match) break;
    params.set(match[1], match[2].trim());
    textStart++;
  }
  return { params, text: fields.slice(textStart).join('|').trim() };
}

function positionFrom(value) {
  if (positions.has(value)) return positions.get(value);
  const match = /^(\d+(?:\.\d+)?)%?$/.exec(value);
  if (match && Number(match[1]) <= 100) return Number(match[1]);
}

function updatePortrait(role, previous, params, { resolveExpression, resolvePortraitOverride, portraitFraming }, warn) {
  const state = { distance: '中', ...role.defaults, ...previous };
  if (params.has('服装')) {
    const outfit = params.get('服装');
    if (Object.hasOwn(role.variants, outfit)) state.outfit = outfit;
    else warn(`没有这个服装：${outfit}`);
  }

  const models = role.variants[state.outfit] ?? {};
  if (params.has('姿势')) {
    const requested = params.get('姿势');
    const pose = Object.keys(models).find(key => key.toUpperCase() === requested.toUpperCase());
    if (pose) state.pose = pose;
    else warn(`该服装没有这个姿势：${requested}`);
  }
  if (!Object.hasOwn(models, state.pose)) {
    state.pose = Object.hasOwn(models, role.defaults.pose) ? role.defaults.pose : Object.keys(models)[0];
  }

  if (params.has('站位')) {
    const value = params.get('站位');
    const x = positionFrom(value);
    if (x === undefined) warn(`无法识别站位：${value}`);
    else {
      state.x = x;
      state.fixedPosition = !positions.has(value);
    }
  }
  if (params.has('远近')) {
    const value = params.get('远近');
    if (distances.has(value)) state.distance = value;
    else warn(`无法识别远近：${value}`);
  }
  if (params.has('表情')) {
    const value = params.get('表情');
    if (!value) warn('表情参数为空');
    else state.expression = value === '默认' ? '' : value;
  }

  const requestedVariant = Object.hasOwn(models, state.pose) ? models[state.pose] : undefined;
  const override = resolvePortraitOverride?.(role.id, requestedVariant, state.expression, params.get('动作'));
  if (override) state.expression = override.expression;
  const variant = override?.variant ?? requestedVariant;
  const framing = distances.get(state.distance);
  const roleFraming = role.distanceFraming?.[state.distance];
  const adjustment = roleFraming?.[variant] ?? roleFraming?.default;
  const custom = portraitFraming?.roles?.[role.id]?.[state.distance];
  const customScale = custom?.scale ?? 1;
  const offsetY = framing.y + (adjustment?.y ?? 0);
  const actor = {
    id: role.id, character: role.id, variant, x: state.x ?? 50,
    scale: (state.scale ?? 1) * framing.scale * (adjustment?.scale ?? 1) * (framing.halfBody ? 1 : customScale),
  };
  if (state.y !== undefined || offsetY) actor.y = (state.y ?? 100) + offsetY;
  if (custom?.y) actor.framingY = custom.y;
  if (state.z !== undefined || framing.z) actor.z = (state.z ?? 0) + framing.z;
  if (framing.halfBody) {
    actor.halfBody = true;
    if (customScale !== 1) actor.closeScale = customScale;
    if (state.fixedPosition) actor.fixedPosition = true;
  }
  if (framing.highDetail) actor.highDetail = true;
  if (state.expression) {
    const expression = resolveExpression?.(role.id, variant, state.expression);
    if (expression) actor.expression = expression;
    else if (params.get('表情') === state.expression) warn(`该模型没有这个表情：${state.expression}`);
  }
  return { actor, state, action: override?.action ?? params.get('动作') };
}

export function compileFloorScript(text, options, previousNode) {
  const { scenes, music, roles, resolveAction } = options;
  const graph = {};
  const warnings = [];
  let actorStates = portraitStates.get(previousNode) ?? new Map();
  const visible = new Map(previousNode?.actors?.map(({ action, stopAction, ...actor }) => [actor.id, actor]));
  const replyOptions = [];
  let scene = previousNode?.scene ?? '';
  let lastRenderedScene = scene;
  let track = previousNode?.music ?? '';
  let count = 0;
  let previous;

  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    if (!line || /^```[\w-]*$/.test(line)) continue;

    const fields = line.split('|');
    const name = fields[0].trim();
    const warn = message => warnings.push({ line: index + 1, message });
    if (fields.length < 2 || !name) {
      warn('请使用“名称|内容”的楼层格式');
      continue;
    }

    if (name === '选项') {
      const label = fields.slice(1).join('|').trim();
      if (label) replyOptions.push({ line: index + 1, label });
      else warn('选项内容为空');
      continue;
    }

    for (const { line } of replyOptions) warnings.push({ line, message: '请把选项放在楼层末尾' });
    replyOptions.length = 0;

    if (name === '场景' || name === '音乐') {
      const value = fields[1].trim();
      const cue = (name === '场景' ? scenes : music).get(value);
      if (fields.length !== 2 || cue === undefined) warn(`无法识别${name}：${fields.slice(1).join('|')}`);
      else if (name === '场景') scene = cue;
      else track = cue;
      continue;
    }

    const narration = name === '旁白';
    const dialogue = parseDialogue(fields, narration);
    if (!dialogue.text) {
      warn('对话内容为空');
      continue;
    }

    if (scene !== lastRenderedScene) visible.clear();
    lastRenderedScene = scene;
    const node = { text: dialogue.text, scene, music: track, actors: [] };
    if (!narration) {
      node.speaker = name;
      const role = roles.get(name) ?? roles.get(name.toLowerCase());
      const action = dialogue.params.get('动作');
      let actionId;
      if (role) {
        const { actor, state, action: resolvedAction } = updatePortrait(
          role, actorStates.get(role.id), dialogue.params, options, warn,
        );
        actorStates = new Map(actorStates).set(role.id, state);
        const previousActor = visible.get(actor.id);
        for (const other of visible.values()) {
          if (other.id !== actor.id && other.x === actor.x) visible.delete(other.id);
        }
        if (!previousActor || previousActor.x !== actor.x || previousActor.scale !== actor.scale || previousActor.y !== actor.y) {
          const coStars = [...visible.values()].filter(other => other.id !== actor.id);
          for (const id of occludingCloseActors(actor, coStars)) visible.delete(id);
        }
        visible.set(role.id, actor);
        node.focus = role.id;
        if (action !== undefined && action !== '无') {
          actionId = action && resolveAction?.(role.id, actor.variant, resolvedAction);
          if (!actionId) warn(`该模型没有这个动作：${action}`);
        }
      } else if (dialogue.params.size) {
        warn(`未配置角色的立绘：${name}`);
      }
      node.actors = [...visible.values()].map(actor => {
        if (actor.id !== node.focus) return actor;
        if (action === '无') return { ...actor, stopAction: true };
        return actionId ? { ...actor, action: actionId } : actor;
      });
    } else if (previousNode && scene === previousNode.scene) {
      node.actors = [...visible.values()];
    }

    const id = `floor-${++count}`;
    if (previous) previous.next = id;
    graph[id] = node;
    portraitStates.set(node, actorStates);
    previous = node;
  }

  if (replyOptions.length) {
    if (!previous) {
      previous = { text: '', scene, music: track, actors: scene === lastRenderedScene ? [...visible.values()] : [] };
      graph['floor-1'] = previous;
      portraitStates.set(previous, actorStates);
    }
    previous.replyOptions = replyOptions.map(({ label }) => label);
  }
  if (previous) previous.ending = true;
  return { graph, warnings };
}
