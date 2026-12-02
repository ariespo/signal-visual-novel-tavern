import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assetPrefix = '/assets/portrait-detail/';
const pageName = /^performance-[a-z0-9-]+\.webp$/;
const script = fileURLToPath(new URL('./render-portrait-detail.py', import.meta.url));
const readJson = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

function cueFor(characters, params) {
  const cue = ['character', 'variant', 'expression', 'action'].map(name => params.get(name) ?? '');
  const [character, variant, expression, action] = cue;
  const model = characters.find(entry => entry.id === character)?.variants.find(entry => entry.id === variant);
  const actions = model?.actions ?? [];
  if (!model || (expression && !actions.some(entry => entry.id === expression && entry.durationMs === 0)) ||
      (action && !actions.some(entry => entry.durationMs > 0 && (entry.id === action ||
        (action === 'nod' && entry.label === 'うん'))))) return null;
  const stem = ['performance', character, variant, expression || 'default', action || 'still'].join('-');
  const revised = character === 'suzuha' && (variant === 'b' || variant === 'b-4');
  const detail = params.get('detail');
  const tight = detail === 'tight';
  return { cue, detail, stem: stem + (revised ? '-brow-v2' : '') + (tight ? '-tight-v1' : '') };
}

async function cached(output, { cue, stem, detail }) {
  try {
    const entry = await readJson(join(output, stem + '.json'));
    const [character, variant, expression, action] = cue;
    const validSize = detail === 'tight'
      ? entry.width === 4096 && entry.height === 2560 && entry.crop?.size === 7168 &&
        entry.crop.left === 1536 && entry.crop.top === 0
      : entry.width === 2304 && entry.height === 2304 && !entry.crop;
    if (entry.character !== character || entry.variant !== variant || entry.expression !== expression ||
        entry.action !== action || entry.detail !== detail || !validSize || !entry.frames?.length) return null;
    const locate = async name => {
      if (!pageName.test(name) || !name.startsWith(stem) ||
          !/^(?:-p[1-9][0-9]*)?\.webp$/.test(name.slice(stem.length))) throw new Error('Invalid atlas page');
      if (!(await stat(join(output, name))).isFile()) throw new Error('Missing atlas page');
      return assetPrefix + name;
    };
    const src = await locate(entry.src);
    const pages = entry.pages && await Promise.all(entry.pages.map(async page => ({ ...page, src: await locate(page.src) })));
    return { ...entry, src, ...(pages && { pages }) };
  } catch {
    return null;
  }
}

async function configuration(root, output) {
  const local = await realpath(root);
  if (process.platform === 'win32' && !/^[Ii]:[\\/]/.test(local)) return null;
  const options = await readJson(join(local, 'portrait-detail-config.json'));
  for (const name of ['catalog', 'helpers', 'models', 'library', 'renderer', 'python']) {
    if (typeof options[name] !== 'string' || !isAbsolute(options[name])) return null;
    options[name] = await realpath(options[name]);
  }
  const { characters } = await readJson(options.catalog);
  if (!Array.isArray(characters) || !characters.length) return null;
  await mkdir(output, { recursive: true });
  const physicalOutput = await realpath(output);
  if (physicalOutput !== join(local, 'portrait-detail')) return null;
  return { ...options, characters, output: physicalOutput };
}

function render(options, { cue, detail }) {
  return new Promise(resolve => {
    const { output } = options;
    const child = spawn(options.python, ['-B', script, '--helpers', options.helpers,
      '--models', options.models, '--lib', options.library, '--renderer', options.renderer,
      '--suzuha-cache-revision', 'brow-v2',
      '--output', output, ...(detail === 'tight' ? ['--tight'] : []), '--cue', ...cue], {
      cwd: output, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, TEMP: output, TMP: output, TMPDIR: output },
    });
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
  });
}

export function createPortraitDetail(root = fileURLToPath(new URL('../.local/', import.meta.url))) {
  const output = join(root, 'portrait-detail');
  let config;
  let tail = Promise.resolve();
  const pending = new Map();

  return {
    servesPage(path) { return path.startsWith(assetPrefix) && pageName.test(path.slice(assetPrefix.length)); },
    async page(path, incoming, outgoing) {
      const file = join(output, path.slice(assetPrefix.length));
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) return outgoing.writeHead(404).end();
      outgoing.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': info.size });
      if (incoming.method === 'HEAD') return outgoing.end();
      const stream = createReadStream(file);
      stream.once('error', () => outgoing.destroy());
      outgoing.once('close', () => stream.destroy());
      stream.pipe(outgoing);
    },
    async load(params, head) {
      config ??= configuration(root, output).catch(() => null);
      const options = await config;
      if (params.size === 1) return { status: 200, value: options
        ? { available: true, tight: true } : { available: false } };
      if (!options) return { status: 200, value: null };
      const request = cueFor(options.characters, params);
      if (!request) return { status: 400, value: null };
      const { stem } = request;
      const existing = await cached(output, request);
      if (existing || head) return { status: 200, value: existing };
      if (!pending.has(stem)) {
        if (pending.size >= 16) return { status: 503, value: null };
        const job = tail.then(async () => (await render(options, request)) ? cached(output, request) : null)
          .catch(() => null).finally(() => pending.delete(stem));
        pending.set(stem, job);
        tail = job;
      }
      return { status: 200, value: await pending.get(stem) };
    },
  };
}
