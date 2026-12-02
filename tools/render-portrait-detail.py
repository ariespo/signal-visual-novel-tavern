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


def has_red_smile_eyebrows(actor, variant):
    return actor == 'suzuha' and variant in ('b', 'b-4')


def detail_stem(actor, variant, expression, action):
    name = f'performance-{actor}-{variant}-{expression or "default"}-{action or "still"}'
    if has_red_smile_eyebrows(actor, variant):
        name += '-' + SUZUHA_CACHE_REVISION
    if SIZE == TIGHT_SIZE:
        name += '-tight-v1'
    return name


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
    parser.add_argument('--suzuha-cache-revision', choices=('brow-v1', 'brow-v2'), default='brow-v1')
    parser.add_argument('--suzuha-face-v2', dest='suzuha_cache_revision', action='store_const',
                        const='face-v2', help=argparse.SUPPRESS)
    if sys.platform != 'win32':
        parser.error('The E-mote rendering tool requires Windows')
    args = parser.parse_args()
    if args.output.drive.upper() != 'I:':
        parser.error('Output must be on the I: drive')
    if args.tight:
        SIZE, VIEWPORT = TIGHT_SIZE, TIGHT_VIEWPORT
    SUZUHA_CACHE_REVISION = args.suzuha_cache_revision

    # Read the existing model/timeline and arm-isolation pipeline without writing to that checkout.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(args.helpers))
    import export_performance as original

    invoke = original.invoke

    def invoke_detail(command, cwd):
        model_directory = Path(command[1]).parent
        if has_red_smile_eyebrows(model_directory.parent.name, model_directory.name):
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
