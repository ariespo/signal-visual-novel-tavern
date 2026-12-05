import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path
from urllib.request import urlopen


REPO = Path(__file__).resolve().parents[1]
MEDIA_TYPES = {'.png', '.webp', '.avif', '.gif', '.jpeg', '.jpg', '.webm', '.mp4',
               '.wav', '.ogg', '.mp3', '.opus', '.flac', '.otf'}
DETAIL_FORMATS = {
    'close': (2304, 2304, None, ('',)),
    'tight': (4096, 2560, {'size': 7168, 'left': 1536, 'top': 0}, ('-tight-v1',)),
    'motion': (1536, 1536, None, ('-motion-v2', '-motion-v1')),
    'tight-motion': (2048, 1280, {'size': 3584, 'left': 768, 'top': 0}, ('-tight-motion-v2', '-tight-motion-v1')),
    'sharp-motion': (3072, 1920, {'size': 5376, 'left': 1152, 'top': 0}, ('-sharp-motion-v1',)),
}
SHARD_LIMIT = 580 * 1024 * 1024


def read_json(file):
    return json.loads(file.read_text(encoding='utf-8-sig'))


def select(source, *keys):
    return {key: source[key] for key in keys if key in source}


def character_catalog(source):
    output = []
    for character in source['characters']:
        variants = []
        for model in character['variants']:
            actions = [select(action, 'id', 'label', 'src', 'durationMs', 'loop', 'armVisibility')
                       for action in model['actions']]
            variants.append({**select(model, 'id', 'label', 'still', 'armVisibility'), 'actions': actions})
        output.append({**select(character, 'id', 'label'), 'variants': variants})
    return {'characters': output}


def floor_media_catalog():
    script = '''import { createFloorMedia } from './tools/floor-media.mjs';
await createFloorMedia().serve('/floor-media.json', { method: 'GET' }, {
  writeHead() {}, end: value => process.stdout.write(value),
});'''
    return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=REPO))


def cache_entries(folder, detail):
    selected = {}
    for file in sorted(folder.glob('performance-*.json')):
        entry = read_json(file)
        kind = entry.get('detail', '')
        if bool(kind) != detail or not entry.get('frames'):
            continue
        cue = tuple(entry.get(field, '') for field in ('character', 'variant', 'expression', 'action'))
        if not all(re.fullmatch(r'[a-z0-9-]*', value) for value in cue) or not all(cue[:2]):
            raise ValueError(f'Invalid cue in {file.name}')
        priority = 0
        if detail:
            width, height, crop, suffixes = DETAIL_FORMATS[kind]
            tall = kind == 'tight' and entry.get('height') == 2688
            if tall:
                height, suffixes = 2688, ('-tight-v2',)
            rate = 30 if kind.endswith('motion') else 15
            if (entry.get('width'), entry.get('height'), entry.get('crop'), entry.get('frameRate', 15)) != (width, height, crop, rate):
                continue
            character, variant, expression, action = cue
            stem = f'performance-{character}-{variant}-{expression or "default"}-{action or "still"}'
            if character == 'suzuha' and variant in ('b', 'b-4'):
                stem += '-brow-v2'
            versions = [stem + suffix for suffix in suffixes]
            if file.stem not in versions:
                continue
            priority = -1 if tall else versions.index(file.stem)
        key = (*cue, kind)
        if key not in selected or priority < selected[key][0]:
            selected[key] = priority, file, entry
    return {key: (file, entry) for key, (_, file, entry) in selected.items()}


class Export:
    def __init__(self, root, prefix, version):
        self.root, self.prefix, self.version = root, prefix, version
        self.shards = {}
        self.files = {}
        self.portraits = {}

    def shard(self, name):
        if name not in self.shards:
            directory = self.root / name
            directory.mkdir()
            (directory / '.nojekyll').touch()
            self.shards[name] = {'bytes': 0, 'files': 0}
        return self.shards[name]

    def target(self, name, path, size):
        relative = Path(path.lstrip('/'))
        if relative.drive or '..' in relative.parts or relative.is_absolute():
            raise ValueError(f'Invalid asset path {path}')
        part = self.shard(name)
        if part['bytes'] + size > SHARD_LIMIT:
            raise ValueError(f'{name} exceeds the published shard limit')
        if path in self.files:
            raise ValueError(f'Duplicate asset {path}')
        self.files[path] = name
        part['bytes'] += size
        part['files'] += 1
        target = self.root / name / self.version / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        return target

    def copy(self, name, path, source):
        if Path(path).suffix.lower() not in MEDIA_TYPES:
            raise ValueError(f'Unexpected media file {path}')
        if not source.is_file():
            raise FileNotFoundError(source)
        shutil.copyfile(source, self.target(name, path, source.stat().st_size))

    def write(self, name, path, contents):
        data = json.dumps(contents, ensure_ascii=False, separators=(',', ':')).encode()
        self.target(name, path, len(data)).write_bytes(data)

    def install_cache(self, folder, detail):
        prefix = '/assets/portrait-detail/' if detail else '/assets/imported/characters/performances/'
        part_number = 1
        for key, (file, entry) in cache_entries(folder, detail).items():
            pages = {entry['src'], *(page['src'] for page in entry.get('pages', []))}
            if not all(re.fullmatch(r'performance-[a-z0-9-]+\.webp', page) for page in pages):
                raise ValueError(f'Invalid atlas path in {file.name}')
            size = sum((folder / page).stat().st_size for page in pages)
            name = f'motion-{part_number}' if detail else 'characters'
            if detail and self.shard(name)['bytes'] + size + 256 * 1024 > SHARD_LIMIT:
                part_number += 1
                name = f'motion-{part_number}'
            for page in sorted(pages):
                path = prefix + page
                if path not in self.files:
                    self.copy(name, path, folder / page)
            entry['src'] = prefix + entry['src']
            for page in entry.get('pages', []):
                page['src'] = prefix + page['src']
            path = f'/manifests/{"detail" if detail else "basic"}/{file.name}'
            self.write(name, path, entry)
            self.portraits[json.dumps(key, separators=(',', ':'))] = path

    def finish(self):
        names = [name for name in self.shards if name != 'core']
        self.write('core', '/media-map.json', {
            'version': 1,
            'parts': [f'{self.prefix}-{name}/{self.version}/' for name in names],
            'files': {path: names.index(name) for path, name in self.files.items() if name != 'core'},
            'portraits': self.portraits,
        })
        (self.root / 'inventory.json').write_text(json.dumps(self.shards, indent=2), encoding='utf-8')
        print(json.dumps(self.shards, indent=2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path, help='Assets directory of the local game')
    parser.add_argument('output', type=Path, help='New export directory')
    parser.add_argument('--bridge', default='http://127.0.0.1:47842/')
    parser.add_argument('--prefix', default='https://ariespo.github.io/signal-visual-novel-media')
    parser.add_argument('--version', default='r1')
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    output = args.output.resolve()
    if output.drive.upper() != 'I:' or output.exists():
        parser.error('Output must be a new directory on I:')
    if not re.fullmatch(r'r[1-9][0-9]*', args.version):
        parser.error('Version must be a numbered media release')
    output.mkdir(parents=True)
    export = Export(output, args.prefix, args.version)
    local = REPO / '.local'

    with urlopen(args.bridge.rstrip('/') + '/assets.json', timeout=12) as response:
        upstream = json.load(response)
    overlay = floor_media_catalog()
    for file in upstream:
        if file not in overlay:
            export.copy('core', '/assets/local/' + file, source / 'local' / file)
    for file in overlay:
        folder = 'music' if file.endswith('.opus') else 'scenes'
        export.copy('core', '/assets/local/' + file, local / folder / file)
    export.write('core', '/assets.json', upstream)
    export.write('core', '/floor-media.json', overlay)
    export.copy('core', '/launcher-art.png', local / 'launcher-art.png')
    for manifest in ['portrait-performances.json', 'stage-effects.json']:
        export.write('core', '/' + manifest, read_json(source / 'local' / manifest))

    characters = source / 'imported' / 'characters'
    catalog = character_catalog(read_json(characters / 'index.json'))
    export.write('core', '/assets/imported/characters/index.json', catalog)
    model_files = {
        file for character in catalog['characters'] for model in character['variants']
        for file in [model['still'], *(action['src'] for action in model['actions'])]
    }
    for file in sorted(model_files):
        export.copy('characters', '/assets/imported/characters/' + file, characters / file)

    effects = source / 'imported' / 'effects'
    catalog = read_json(effects / 'index.json')
    export.write('core', '/assets/imported/effects/index.json', catalog)
    effect_files = {file for effect in catalog['effects'] for file in
                    [effect.get('src'), effect.get('poster'), *(sprite['file'] for sprite in
                     (effect.get('timeline') or {}).get('sprites', {}).values())] if file}
    for file in sorted(effect_files):
        export.copy('effects', '/assets/imported/effects/' + file, effects / file)

    export.install_cache(characters / 'performances', False)
    export.install_cache(local / 'portrait-detail', True)
    kinds = {json.loads(key)[-1] for key in export.portraits}
    export.write('core', '/portrait-capabilities.json', {'available': '' in kinds})
    export.write('core', '/portrait-detail-capabilities.json', {
        'available': 'close' in kinds, 'tight': 'tight' in kinds, 'motion': 'motion' in kinds,
        'sharpMotion': 'sharp-motion' in kinds,
    })
    framing = local / 'portrait-framing.json'
    if framing.is_file():
        export.write('core', '/portrait-framing.json', read_json(framing))
    export.finish()


if __name__ == '__main__':
    main()
