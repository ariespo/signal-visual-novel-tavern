import { timelineCanvas } from './atlas-timeline.mjs';

function clearPreview(preview) {
  for (const video of preview.querySelectorAll('video')) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  preview.replaceChildren();
}

function section(container, label) {
  const details = document.createElement('details');
  details.className = 'asset-library';
  const summary = document.createElement('summary');
  summary.textContent = label;
  const controls = document.createElement('div');
  controls.className = 'asset-library-controls';
  const preview = document.createElement('div');
  details.append(summary, controls, preview);
  container.append(details);
  details.addEventListener('toggle', () => {
    if (!details.open) clearPreview(preview);
  });
  return { details, controls, preview };
}

function picker(controls, name) {
  const label = document.createElement('label');
  const select = document.createElement('select');
  label.append(name, select);
  controls.append(label);
  return select;
}

function options(select, records) {
  select.replaceChildren(...records.map(({ id, label, armVisibility }) => new Option(
    armVisibility === 'driver-layer-overlap' ? label + '（图层重叠）' : label, id,
  )));
}

function show(preview, { src, video, loop, timeline }, portrait = false) {
  clearPreview(preview);
  if (timeline) {
    const canvas = timelineCanvas(timeline, { loop });
    canvas.className = 'asset-library-preview';
    preview.replaceChildren(canvas);
    return;
  }
  if (!src) return;
  const media = document.createElement(video ? 'video' : 'img');
  media.crossOrigin = 'anonymous';
  media.className = 'asset-library-preview' + (portrait ? ' actor-preview' : '');
  if (video) {
    media.controls = true;
    media.playsInline = true;
    media.preload = 'metadata';
    media.loop = loop;
  } else {
    media.alt = '';
  }
  media.src = src;
  preview.replaceChildren(media);
}

export function buildAssetLibrary(container, catalog) {
  container.closest('dialog')?.addEventListener('close', () => {
    for (const video of container.querySelectorAll('video')) video.pause();
    for (const details of container.querySelectorAll('details')) details.open = false;
  });
  if (catalog.characters.size) {
    const { details, controls, preview } = section(container, '角色立绘与动作');
    const cast = picker(controls, '角色');
    const pose = picker(controls, '服装与模型');
    const expression = picker(controls, '静态差分');
    const action = picker(controls, '动作');
    options(cast, [...catalog.characters.values()]);
    const current = () => catalog.characters.get(cast.value).variants.get(pose.value);
    function display() {
      const variant = current();
      const movement = variant.actions.get(action.value);
      const selected = variant.actions.get(expression.value);
      show(preview, movement ?? selected ?? { src: variant.still }, true);
    }
    function updateActions() {
      const tracks = [...current().actions.values()];
      options(expression, [{ id: '', label: '默认' }, ...tracks.filter(({ staticState }) => staticState)]);
      options(action, [{ id: '', label: '不播放' }, ...tracks.filter(({ staticState }) => !staticState)]);
      display();
    }
    function updatePoses() {
      options(pose, [...catalog.characters.get(cast.value).variants.values()]);
      updateActions();
    }
    cast.addEventListener('change', updatePoses);
    pose.addEventListener('change', updateActions);
    expression.addEventListener('change', () => {
      action.value = '';
      display();
    });
    action.addEventListener('change', display);
    details.addEventListener('toggle', () => {
      if (details.open) updatePoses();
    });
  }

  if (catalog.effects.size) {
    const { details, controls, preview } = section(container, '事件 CG 与特效');
    const selected = picker(controls, '演出');
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.textContent = '重播';
    controls.append(replay);
    options(selected, [...catalog.effects.values()].map((effect) => ({
      id: effect.id, label: (effect.kind === 'cg' ? 'CG · ' : '特效 · ') + effect.label,
    })));
    function display() {
      const effect = catalog.effects.get(selected.value);
      show(preview, { ...effect, src: effect.src || effect.poster });
    }
    selected.addEventListener('change', display);
    replay.addEventListener('click', display);
    details.addEventListener('toggle', () => {
      if (details.open) display();
    });
  }
}
