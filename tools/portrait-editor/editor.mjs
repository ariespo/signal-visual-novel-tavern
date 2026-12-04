import { assetUrl, setMediaBase } from '../../game/asset-url.mjs';
import { floorOptions, floorScenes } from '../../game/floor-resources.mjs';
import { resolveFloorSceneImage } from '../../game/floor-scenes.mjs';
import { compileFloorScript } from '../../game/floor-script.mjs';
import { portraitDistances, portraitFramingLimits, validatePortraitFraming } from '../../game/portrait-framing.mjs';
import { portraitMediaOptions } from '../../game/portrait-media.mjs';
import { createStageCatalog } from '../../game/stage-model.mjs';
import { createStage } from '../../game/stage.mjs';

const comparison = document.querySelector('#comparison');
const distances = document.querySelector('#distances');
const sceneLabel = document.querySelector('#reference-scene');
const sceneDialog = document.querySelector('#scene-preview-dialog');
const sceneTitle = document.querySelector('#scene-preview-title');
const sceneCard = document.querySelector('#scene-preview-card');
const saveButtons = [document.querySelector('#save'), document.querySelector('#scene-preview-save')];
const statuses = [document.querySelector('#status'), document.querySelector('#scene-preview-status')];
const configUrl = '/portrait-framing.json';
const referenceScene = '研究所休息区-白天';
const selection = new Map();
const previews = new Map();
const observer = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    previews.get(target)?.setVisible(isIntersecting || Boolean(enlarged?.card.contains(target)));
  }
}, { rootMargin: '120px 0px' });

let distance = '中';
let previewGeneration = 0;
let catalog, roles, draft, saved;
let saving = false;
let enlarged = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

async function getJson(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error(`读取 ${path} 失败（HTTP ${response.status}）`);
  return response.json();
}

function queuePreviewPerformance(load) {
  const pending = [];
  let active = 0;
  function pump() {
    // Leave browser connections available for configuration saves while art loads.
    while (active < 2 && pending.length) {
      const { args, generation, resolve, reject } = pending.shift();
      if (generation !== previewGeneration) {
        reject(new Error('Preview changed'));
        continue;
      }
      active++;
      load(...args).then(resolve, reject).finally(() => {
        active--;
        pump();
      });
    }
  }
  return (...args) => new Promise((resolve, reject) => {
    pending.push({ args, generation: previewGeneration, resolve, reject });
    pump();
  });
}

const dirty = () => Boolean(draft && JSON.stringify(draft) !== JSON.stringify(saved));

function showStatus(message, error = false) {
  for (const status of statuses) {
    status.textContent = message;
    status.toggleAttribute('data-error', error);
  }
  updateSaveButtons();
}

function updateSaveButtons() {
  const disabled = saving || !dirty();
  for (const button of saveButtons) button.disabled = disabled;
}

function loadReferenceScene() {
  const source = resolveFloorSceneImage(floorScenes.get(referenceScene), role => assetUrl(`/assets/local/${role}.webp`));
  const image = new Image();
  image.onload = () => document.documentElement.style.setProperty('--portrait-reference-scene', `url(${JSON.stringify(source)})`);
  image.onerror = () => { sceneLabel.textContent = '背景暂未加载'; };
  image.src = source;
}

function enlargeCard(card, trigger, preview, role) {
  if (sceneDialog.open) return;
  const slot = element('div');
  slot.style.height = `${card.offsetHeight}px`;
  card.replaceWith(slot);
  enlarged = { card, slot, trigger };
  sceneTitle.textContent = `${role.label} · ${distance}景 · ${sceneLabel.textContent}`;
  sceneCard.append(card);
  sceneDialog.showModal();
  previews.get(preview)?.setVisible(true);
}

sceneDialog.addEventListener('close', () => {
  if (!enlarged) return;
  const { card, slot, trigger } = enlarged;
  slot.replaceWith(card);
  enlarged = null;
  trigger.focus({ preventScroll: true });
});

function updateAdjustment(role, patch) {
  const shots = draft.roles[role.id] ?? {};
  const current = patch && { ...shots[distance], ...patch };
  const next = { ...shots };
  if (current) next[distance] = current;
  else delete next[distance];
  draft = validatePortraitFraming({ version: 1, roles: { ...draft.roles, [role.id]: next } });
  showStatus(dirty() ? '有未保存的修改' : '当前配置已保存');
}

function field(id, title, min, max, step, formatter, setter) {
  const group = element('div', 'control');
  const label = element('label', '', title);
  label.htmlFor = id;
  const slider = element('input');
  const number = element('input');
  for (const [input, type] of [[slider, 'range'], [number, 'number']]) {
    Object.assign(input, { type, min, max, step });
    input.setAttribute('aria-label', title);
    input.addEventListener('input', () => {
      if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return;
      const value = input.valueAsNumber;
      (input === slider ? number : slider).value = value;
      setter(value);
    });
  }
  number.id = id;
  number.addEventListener('change', () => { if (!number.validity.valid || !number.value) number.value = slider.value; });
  group.append(label, slider, number);
  return { group, set: value => { slider.value = number.value = formatter(value); } };
}

function card(role) {
  const node = element('article', 'character');
  node.dataset.character = role.id;
  const heading = element('div', 'character-heading');
  const pose = element('select');
  const options = Object.entries(role.variants).flatMap(([outfit, poses]) =>
    Object.entries(poses).map(([name, variant]) => ({ outfit, name, variant })));
  for (const { outfit, name, variant } of options) {
    const option = element('option', '', `${outfit} · ${name}`);
    option.value = variant;
    pose.append(option);
  }
  pose.value = selection.get(role.id) ?? options[0].variant;
  pose.setAttribute('aria-label', `${role.label}的服装和姿势`);
  const expand = element('button', 'open-preview', '放大');
  expand.type = 'button';
  expand.setAttribute('aria-label', `放大${role.label}的场景预览`);
  expand.setAttribute('aria-haspopup', 'dialog');
  heading.append(element('h2', '', role.label), pose, expand);

  const preview = element('div', 'preview');
  expand.addEventListener('click', () => enlargeCard(node, expand, preview, role));
  preview.append(element('div', 'stage-effects'));
  const fallback = element('p', 'portrait-missing', '当前媒体源缺少这张立绘');
  fallback.hidden = true;
  preview.append(fallback);
  let stage;
  const draw = () => {
    if (!stage) return;
    const { outfit, name, variant } = options.find(option => option.variant === pose.value);
    const available = catalog.characters.get(role.id)?.variants.has(variant);
    fallback.hidden = Boolean(available);
    if (!available) {
      stage.render({}, { animate: false });
      return;
    }
    const line = `${role.id}|服装=${outfit}|姿势=${name}|站位=中|远近=${distance}|构图预览`;
    const { graph } = compileFloorScript(line, floorOptions(catalog, draft));
    stage.render(graph['floor-1'], { animate: false });
  };
  previews.set(preview, {
    setVisible(visible) {
      if (visible && !stage) {
        stage = createStage(preview, catalog);
        stage.setBlinkVisible(false);
        draw();
      } else if (!visible && stage) {
        stage.render({}, { animate: false });
        stage = null;
      }
    },
  });
  pose.addEventListener('change', () => {
    selection.set(role.id, pose.value);
    draw();
  });

  const change = patch => {
    updateAdjustment(role, patch);
    draw();
  };
  const { minScale, maxScale, maxOffset } = portraitFramingLimits;
  const scale = field(`${role.id}-scale`, '比例 %', minScale * 100, maxScale * 100, 1,
    value => Math.round((value?.scale ?? 1) * 100), value => change({ scale: value / 100 }));
  const offset = field(`${role.id}-offset`, '上移 %', -maxOffset, maxOffset, .5,
    value => -(value?.y ?? 0), value => change({ y: -value }));
  const adjustment = draft.roles[role.id]?.[distance];
  scale.set(adjustment);
  offset.set(adjustment);
  const reset = element('button', 'reset', '恢复默认');
  reset.type = 'button';
  reset.addEventListener('click', () => {
    change(null);
    scale.set(null);
    offset.set(null);
  });
  const controls = element('div', 'controls');
  controls.append(scale.group, offset.group, reset);
  node.append(heading, preview, controls);
  return node;
}

function showDistance(next) {
  previewGeneration++;
  observer.disconnect();
  for (const preview of previews.values()) preview.setVisible(false);
  previews.clear();
  distance = next;
  for (const button of distances.children) button.setAttribute('aria-pressed', String(button.dataset.distance === distance));
  comparison.setAttribute('aria-label', `${distance}景立绘对照`);
  comparison.replaceChildren(...roles.map(card));
  for (const preview of previews.keys()) observer.observe(preview);
}

async function saveFraming() {
  if (saving || !dirty()) return;
  const snapshot = draft;
  saving = true;
  showStatus('正在写入本机配置…');
  try {
    const response = await fetch(configUrl, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
    });
    if (!response.ok) throw new Error(`保存失败（HTTP ${response.status}）`);
    saved = validatePortraitFraming(await response.json());
    if (draft === snapshot) draft = saved;
    showStatus(dirty() ? '上一次修改已保存，还有新修改' : '已保存。刷新酒馆应用新构图');
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    saving = false;
    updateSaveButtons();
  }
}

for (const button of saveButtons) button.addEventListener('click', saveFraming);

addEventListener('beforeunload', event => {
  if (!dirty()) return;
  event.preventDefault();
  event.returnValue = '';
});

try {
  setMediaBase(location.origin);
  loadReferenceScene();
  const optional = path => getJson(path).catch(() => ({}));
  const [portraitIndex, performances, supply, detail, framing] = await Promise.all([
    getJson('/assets/imported/characters/index.json'), optional('/portrait-performances.json'),
    optional('/portrait-performance'), optional('/portrait-performance?detail=close'), getJson(configUrl),
  ]);
  const media = portraitMediaOptions(supply, detail);
  // Small comparison cells use the square atlas. The game keeps its full close-up crop.
  media.tightDetailAvailable = false;
  if (media.loadPerformance) media.loadPerformance = queuePreviewPerformance(media.loadPerformance);
  catalog = createStageCatalog({
    characters: portraitIndex.characters, performances: performances.entries, ...media,
  });
  roles = [...new Set(floorOptions(catalog).roles.values())];
  draft = saved = validatePortraitFraming(framing);
  for (const option of portraitDistances) {
    const button = element('button', '', `${option}景`);
    button.type = 'button';
    button.dataset.distance = option;
    button.addEventListener('click', () => { if (distance !== option) showDistance(option); });
    distances.append(button);
  }
  showDistance(distance);
  showStatus(`${roles.length} 名角色 · 当前配置已保存`);
} catch (error) {
  showStatus(error.message, true);
}
