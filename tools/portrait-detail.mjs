import { execFile, spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assetPrefix = '/assets/portrait-detail/';
const pageName = /^performance-[a-z0-9-]+\.webp$/;
const script = fileURLToPath(new URL('./render-portrait-detail.py', import.meta.url));
const readJson = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const detailFormats = new Map([
  ['close', { width: 2304, height: 2304, suffix: '', frameRate: 15 }],
  ['tight', { width: 4096, height: 2560, size: 7168, left: 1536, suffix: '-tight-v1', frameRate: 15 }],
  ['motion', { width: 1536, height: 1536, suffix: '-motion-v2', legacySuffix: '-motion-v1', frameRate: 30 }],
  ['tight-motion', { width: 2048, height: 1280, size: 3584, left: 768,
    suffix: '-tight-motion-v2', legacySuffix: '-tight-motion-v1', frameRate: 30 }],
]);

export const hasPortraitDetail = detail => detailFormats.has(detail);
export const isMotionDetail = detail => detailFormats.get(detail)?.frameRate === 30;

function cueFor(characters, params) {
  const cue = ['character', 'variant', 'expression', 'action'].map(name => params.get(name) ?? '');
  const [character, variant, expression, action] = cue;
  const model = characters.find(entry => entry.id === character)?.variants.find(entry => entry.id === variant);
  const actions = model?.actions ?? [];
  if (!model || (expression && !actions.some(entry => entry.id === expression && entry.durationMs === 0)) ||
      (action && !actions.some(entry => entry.durationMs > 0 && (entry.id === action ||
        (action === 'nod' && entry.label === 'うん'))))) return null;
  const name = ['performance', character, variant, expression || 'default', action || 'still'].join('-');
  const revised = character === 'suzuha' && (variant === 'b' || variant === 'b-4');
  const detail = params.get('detail');
  const format = detailFormats.get(detail);
  if (!format || (isMotionDetail(detail) && !action)) return null;
  const base = name + (revised ? '-brow-v2' : '');
  return { cue, detail, format, stem: base + format.suffix,
    legacyStem: format.legacySuffix && base + format.legacySuffix };
}

async function cached(output, request, stem = request.stem) {
  const { cue, detail, format } = request;
  try {
    const entry = await readJson(join(output, stem + '.json'));
    const [character, variant, expression, action] = cue;
    const validCrop = format.size
      ? entry.crop?.size === format.size && entry.crop.left === format.left && entry.crop.top === 0
      : !entry.crop;
    if (entry.character !== character || entry.variant !== variant || entry.expression !== expression ||
        entry.action !== action || entry.detail !== detail || entry.width !== format.width ||
        entry.height !== format.height || (entry.frameRate ?? 15) !== format.frameRate ||
        !validCrop || !entry.frames?.length) return null;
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
  const motion = await new Promise(resolve => {
    execFile(options.renderer, ['--capabilities'], {
      cwd: physicalOutput, encoding: 'utf8', windowsHide: true, timeout: 3000,
      env: { ...process.env, TEMP: physicalOutput, TMP: physicalOutput, TMPDIR: physicalOutput },
    }, (error, capabilities) => resolve(!error && capabilities.trim() === 'motion30'));
  });
  return { ...options, characters, motion, output: physicalOutput };
}

function render(options, { cue, detail }) {
  return new Promise(resolve => {
    const { output } = options;
    const child = spawn(options.python, ['-B', script, '--helpers', options.helpers,
      '--models', options.models, '--lib', options.library, '--renderer', options.renderer,
      '--suzuha-cache-revision', 'brow-v2',
      '--output', output, '--detail', detail, '--cue', ...cue], {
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
      if (/-motion-v[12](?:-p[1-9][0-9]*)?\.webp$/.test(path)) {
        outgoing.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      }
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
        ? { available: true, tight: true, ...(options.motion && { motion: true }) } : { available: false } };
      if (!options) return { status: 200, value: null };
      const request = cueFor(options.characters, params);
      if (!request) return { status: 400, value: null };
      const { stem } = request;
      const existing = await cached(output, request) ??
        (request.legacyStem ? await cached(output, request, request.legacyStem) : null);
      if (existing || head || (isMotionDetail(request.detail) && !options.motion)) return { status: 200, value: existing };
      if (!pending.has(stem)) {
        if (pending.size >= 16) return { status: 503, value: null };
        const job = tail.then(async () => (await render(options, request)) ? cached(output, request) : null)
          .catch(() => null).finally(() => pending.delete(stem));
        pending.set(stem, job);
        tail = job;
      }
      const rendered = await pending.get(stem);
      return { status: rendered ? 200 : 503, value: rendered };
    },
  };
}
