"""Render licensed E-mote models to high-resolution, aligned mouth and blink atlases."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from gzip import decompress
import json
from pathlib import Path
import sys

from PIL import Image, ImageChops


SIZE = 2304
TIGHT_SIZE = 7168
TIGHT_VIEWPORT = (4096, 2560)
VIEWPORT = (SIZE, SIZE)
ATLAS_SIZE = 4096
SUZUHA_CACHE_REVISION = 'brow-v1'


def changed_bounds(reference, sample, *, face=False):
    bounds = ImageChops.difference(reference, sample).getbbox(alpha_only=False)
    if not bounds:
        return None
    left, top, right, bottom = bounds
    limits = (SIZE * .4, SIZE * .25) if face else (SIZE // 10, SIZE // 10)
    return bounds if right - left <= limits[0] and bottom - top <= limits[1] else None


def sample_at(source, frame, state):
    pixels = decompress((source / f'{frame:03}-{state}.bgra.gz').read_bytes())
    return Image.frombytes('RGBA', VIEWPORT, pixels, 'raw', 'BGRA')


def has_suzuha_b_face_placeholders(actor, variant):
    return actor == 'suzuha' and variant in ('b', 'b-4')


def detail_stem(actor, variant, expression, action):
    name = f'performance-{actor}-{variant}-{expression or "default"}-{action or "still"}'
    if has_suzuha_b_face_placeholders(actor, variant):
        name += '-' + SUZUHA_CACHE_REVISION
    if SIZE == TIGHT_SIZE:
        name += '-tight-v1'
    return name


def smile_model(model, expression, work, compiler, invoke):
    prefix, _, timeline = expression.partition('-')
    if prefix != 'timeline' or not timeline.isdigit():
        return model
    metadata_path = next(model.parent.glob('*.psb.decompressed.json'))
    document = json.loads(metadata_path.read_text(encoding='utf-8-sig'))
    cue = document['metadata']['timelineControl'][int(timeline)]
    if not cue['label'].startswith(('喜ぶ', '楽しい')) or not any(
        frame.get('content') and frame['content']['value'] == 30
        for track in cue['variableList'] if track['label'] == 'face_mouth'
        for frame in track['frameList']
    ):
        return model

    # The driver's talk controller samples B's default mouth. B's separate smile
    # slots contain red stand-ins. For this cue, feed the matching A outfit's
    # smile through the default slots so B's native motion and apertures still work.
    repaired = work / 'suzuha-smile.psb'
    if repaired.is_file():
        return repaired
    donor_directory = model.parent.with_name('a-2' if model.parent.name == 'b-4' else 'a')
    donor_path = next(donor_directory.glob('*.psb.decompressed.json'))
    donor = json.loads(donor_path.read_text(encoding='utf-8-sig'))
    donor_resources = json.loads(donor_path.with_suffix('.resx.json').read_text(encoding='utf-8-sig'))
    resources = json.loads(metadata_path.with_suffix('.resx.json').read_text(encoding='utf-8-sig'))
    for group in ('Resources', 'ExtraResources'):
        resources[group] = {key: str(model.parent / path) for key, path in resources[group].items()}

    texture = 'tex#000-texture.png'
    donor_texture = next(path for path in donor_resources['Resources'].values() if path.endswith(texture))
    target_key = next(key for key, path in resources['Resources'].items() if path.endswith(texture))
    with Image.open(donor_directory / donor_texture) as source, Image.open(resources['Resources'][target_key]) as image:
        atlas = image.convert('RGBA')
        for donor_id, target_id in (('0007', '0000'), ('0008', '0002')):
            region = icon_bounds(document, target_id)
            mask_bounds = visible_bounds(atlas.crop(region))
            donor_mouth = source.crop(icon_bounds(donor, donor_id)).convert('RGBA')
            left, top, right, bottom = mask_bounds
            mouth = Image.new('RGBA', (region[2] - region[0], region[3] - region[1]))
            mouth.paste(donor_mouth.crop(visible_bounds(donor_mouth)).resize(
                (right - left, bottom - top), Image.Resampling.LANCZOS,
            ), (left, top))
            atlas.paste(mouth, region)
        atlas.save(work / 'suzuha-smile.png')

    resources['Resources'][target_key] = 'suzuha-smile.png'
    model_json = repaired.with_suffix('.json')
    model_json.write_bytes(metadata_path.read_bytes())
    model_json.with_suffix('.resx.json').write_text(json.dumps(resources, ensure_ascii=False), encoding='utf-8')
    invoke([compiler, '-e', 'utf-8', '-v', 4, '-ns', '-O0', '-o', repaired, model_json], work)
    return repaired


def icon_bounds(document, icon):
    data = document['source']['tex#000']['icon'][icon]
    left, top, width, height = (int(data[name]) for name in ('left', 'top', 'width', 'height'))
    return left, top, left + width, top + height


def visible_bounds(image):
    return image.getchannel('A').point(lambda alpha: alpha if alpha >= 8 else 0).getbbox()


def pack_detail(output, sources, actor, variant, cue, count, **_):
    expression, action, duration = cue
    name = detail_stem(actor, variant, expression, action)
    pages, frames, tiles = [], [], []
    x = y = shelf = width = 0

    def next_position(bounds, cursor):
        left, top, right, bottom = bounds
        tile_width = min(ATLAS_SIZE, right - left + 1)
        tile_height = min(ATLAS_SIZE, bottom - top + 1)
        sx, sy, row = cursor
        if sx + tile_width > ATLAS_SIZE:
            sx, sy, row = 0, sy + row, 0
        return (sx, sy), (sx + tile_width, sy, max(row, tile_height))

    def flush():
        nonlocal x, y, shelf, width
        height = y + shelf
        atlas = Image.new('RGBA', (width, height))
        for tile, origin in tiles:
            atlas.paste(tile, origin)
        suffix = f'-p{len(pages)}' if pages else ''
        file = output / (name + suffix + '.webp')
        temporary = file.with_suffix('.tmp')
        atlas.save(temporary, format='WEBP', lossless=True, exact=True, method=2)
        temporary.replace(file)
        pages.append({'src': file.name, 'atlasWidth': width, 'atlasHeight': height})
        tiles.clear()
        x = y = shelf = width = 0

    def place(sample, bounds):
        nonlocal x, y, shelf, width
        if not bounds:
            return None
        tile = sample.crop(bounds)
        (sx, sy), (x, y, shelf) = next_position(bounds, (x, y, shelf))
        width = max(width, x)
        tiles.append((tile, (sx, sy)))
        return [sx, sy, tile.width, tile.height, bounds[0], bounds[1]]

    for frame in range(count):
        source = sources if isinstance(sources, Path) else sources[frame]
        samples = [sample_at(source, frame, state) for state in range(6)]
        base = samples[0]
        body = base.getbbox()
        if body is None:
            raise ValueError(f'Empty portrait at frame {frame}')
        mouth = [None, *(changed_bounds(base, sample) for sample in samples[1:3])]
        blink = [changed_bounds(base, sample, face=True) for sample in samples[3:]]
        bounds = [body, *mouth, *blink]

        # Reserve an entire frame on one page so eye and mouth patches share its texture.
        cursor = x, y, shelf
        for region in filter(None, bounds):
            _, cursor = next_position(region, cursor)
        if cursor[1] + cursor[2] > ATLAS_SIZE:
            flush()
            cursor = x, y, shelf
            for region in filter(None, bounds):
                _, cursor = next_position(region, cursor)
            if cursor[1] + cursor[2] > ATLAS_SIZE:
                raise ValueError(f'Portrait frame {frame} does not fit on one atlas page')
        frame_entry = {
            'body': place(base, body),
            'mouth': [place(sample, region) for sample, region in zip(samples[:3], mouth)],
            'blink': [place(sample, region) for sample, region in zip(samples[3:], blink)],
        }
        if pages:
            frame_entry['page'] = len(pages)
        frames.append(frame_entry)

    flush()
    entry = {
        'character': actor, 'variant': variant, 'expression': expression, 'action': action,
        'width': VIEWPORT[0], 'height': VIEWPORT[1], 'durationMs': duration,
        'detail': 'tight' if SIZE == TIGHT_SIZE else 'close', 'frames': frames, **pages[0],
    }
    if SIZE == TIGHT_SIZE:
        entry['crop'] = {'size': SIZE, 'left': (SIZE - VIEWPORT[0]) // 2, 'top': 0}
    if len(pages) > 1:
        entry['pages'] = pages
    return entry


def path_arg(value):
    return Path(value).resolve(strict=True)


def main():
    global SIZE, VIEWPORT, SUZUHA_CACHE_REVISION
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('helpers', 'models', 'lib', 'renderer', 'output'):
        parser.add_argument(f'--{flag}', required=True, type=path_arg)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--cue', nargs=4, metavar=('CHARACTER', 'VARIANT', 'EXPRESSION', 'ACTION'))
    source.add_argument('--catalog', type=path_arg, help='Warm the neutral close-up of every model in this catalog.')
    parser.add_argument('--tight', action='store_true', help='Sample the upper portrait viewport at solo close-up resolution.')
    parser.add_argument('--suzuha-face-v2', action='store_true', help='Use the current bridge’s atlas cache names.')
    if sys.platform != 'win32':
        parser.error('The E-mote rendering tool requires Windows')
    args = parser.parse_args()
    if args.output.drive.upper() != 'I:':
        parser.error('Output must be on the I: drive')
    if args.tight:
        SIZE, VIEWPORT = TIGHT_SIZE, TIGHT_VIEWPORT
    if args.suzuha_face_v2:
        SUZUHA_CACHE_REVISION = 'face-v2'

    # Read the existing model/timeline and arm-isolation pipeline without writing to that checkout.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(args.helpers))
    import export_performance as original

    invoke = original.invoke

    def invoke_detail(command, cwd):
        model = Path(command[1])
        model_directory = model.parent
        if has_suzuha_b_face_placeholders(model_directory.parent.name, model_directory.name):
            if args.cue and args.cue[2]:
                command[1] = smile_model(model, args.cue[2], cwd, args.lib.parent / 'PsBuild.exe', invoke)
            command = [*command, '--neutral-smile-eyebrows']
        if args.tight:
            command = [*command, '--tight-crop']
        return invoke(command, cwd)

    original.SIZE = SIZE
    original.stem = detail_stem
    original.pack_cue = pack_detail
    original.invoke = invoke_detail
    try:
        if args.cue:
            original.render_single(args, *args.cue)
            return
        catalog = json.loads(args.catalog.read_text(encoding='utf-8-sig'))
        cues = [(character['id'], variant['id'], '', '')
                for character in catalog['characters'] for variant in character['variants']]

        def warm(cue):
            manifest = args.output / (original.stem(*cue) + '.json')
            if not manifest.is_file():
                original.render_single(args, *cue)
            print(f'{cue[0]}/{cue[1]}', flush=True)

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(warm, cues))
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
