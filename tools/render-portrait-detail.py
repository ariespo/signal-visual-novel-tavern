"""Render licensed E-mote models to high-resolution, aligned mouth and blink atlases."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from gzip import decompress
import json
from pathlib import Path
from struct import Struct
import sys

from PIL import Image, ImageChops


SIZE = 2304
TIGHT_SIZE = 7168
TIGHT_VIEWPORT = (4096, 2560)
VIEWPORT = (SIZE, SIZE)
ATLAS_SIZE = 4096
SUZUHA_CACHE_REVISION = 'brow-v1'
DETAIL = 'close'
COMPACT_DETAILS = ('motion', 'tight-motion')
DETAIL_SUFFIXES = {'close': '', 'tight': '-tight-v1', 'motion': '-motion-v1', 'tight-motion': '-tight-motion-v1'}
TILE_HEADER = Struct('<4i')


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


def load_tiles(source, frame):
    if (source / f'{frame:03}-0.tile').is_file():
        tiles = []
        for state in range(6):
            data = (source / f'{frame:03}-{state}.tile').read_bytes()
            if len(data) < TILE_HEADER.size:
                raise ValueError('Incomplete portrait tile header')
            left, top, width, height = TILE_HEADER.unpack_from(data)
            if not any((left, top, width, height)) and len(data) == TILE_HEADER.size:
                tiles.append((None, None))
                continue
            if left < 0 or top < 0 or width <= 0 or height <= 0 or left + width > VIEWPORT[0] or \
                    top + height > VIEWPORT[1] or len(data) != TILE_HEADER.size + width * height * 4:
                raise ValueError('Invalid portrait tile geometry')
            image = Image.frombytes('RGBA', (width, height), data[TILE_HEADER.size:], 'raw', 'BGRA')
            tiles.append((image, (left, top, left + width, top + height)))
        return tiles

    samples = [sample_at(source, frame, state) for state in range(6)]
    base = samples[0]
    bounds = [base.getbbox(), *(changed_bounds(base, image) for image in samples[1:3]),
              *(changed_bounds(base, image, face=True) for image in samples[3:])]
    return [(image.crop(region), region) if region else (None, None) for image, region in zip(samples, bounds)]


def has_red_smile_eyebrows(actor, variant):
    return actor == 'suzuha' and variant in ('b', 'b-4')


def detail_stem(actor, variant, expression, action):
    name = f'performance-{actor}-{variant}-{expression or "default"}-{action or "still"}'
    if has_red_smile_eyebrows(actor, variant):
        name += '-' + SUZUHA_CACHE_REVISION
    return name + DETAIL_SUFFIXES[DETAIL]


def pack_detail(output, sources, actor, variant, cue, count, **_):
    expression, action, duration = cue
    name = detail_stem(actor, variant, expression, action)
    compact = DETAIL in COMPACT_DETAILS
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
        encoding = {'quality': 88} if compact else {'lossless': True, 'exact': True}
        atlas.save(temporary, format='WEBP', method=2, **encoding)
        temporary.replace(file)
        pages.append({'src': file.name, 'atlasWidth': width, 'atlasHeight': height})
        tiles.clear()
        x = y = shelf = width = 0

    def place(tile, bounds):
        nonlocal x, y, shelf, width
        if not bounds:
            return None
        (sx, sy), (x, y, shelf) = next_position(bounds, (x, y, shelf))
        width = max(width, x)
        tiles.append((tile, (sx, sy)))
        return [sx, sy, tile.width, tile.height, bounds[0], bounds[1]]

    for frame in range(count):
        source = sources if isinstance(sources, Path) else sources[frame]
        frame_tiles = load_tiles(source, frame)
        body = frame_tiles[0]
        if body[1] is None:
            raise ValueError(f'Empty portrait at frame {frame}')
        bounds = [region for _, region in frame_tiles if region]

        # Reserve an entire frame on one page so eye and mouth patches share its texture.
        cursor = x, y, shelf
        for region in bounds:
            _, cursor = next_position(region, cursor)
        if cursor[1] + cursor[2] > ATLAS_SIZE:
            flush()
            cursor = x, y, shelf
            for region in bounds:
                _, cursor = next_position(region, cursor)
            if cursor[1] + cursor[2] > ATLAS_SIZE:
                raise ValueError(f'Portrait frame {frame} does not fit on one atlas page')
        frame_entry = {
            'body': place(*body),
            'mouth': [None, *(place(*tile) for tile in frame_tiles[1:3])],
            'blink': [place(*tile) for tile in frame_tiles[3:]],
        }
        if pages:
            frame_entry['page'] = len(pages)
        frames.append(frame_entry)

    flush()
    entry = {
        'character': actor, 'variant': variant, 'expression': expression, 'action': action,
        'width': VIEWPORT[0], 'height': VIEWPORT[1], 'durationMs': duration,
        'detail': DETAIL, 'frames': frames, **pages[0],
    }
    if compact:
        entry['frameRate'] = 30
    if DETAIL in ('tight', 'tight-motion'):
        entry['crop'] = {'size': SIZE, 'left': (SIZE - VIEWPORT[0]) // 2, 'top': 0}
    if len(pages) > 1:
        entry['pages'] = pages
    return entry


def path_arg(value):
    return Path(value).resolve(strict=True)


def use_motion_sampling(exporter):
    import motions

    exported_specs = exporter.model_specs
    arm_frames = exporter.arm_frames
    exporter.FPS = motions.FPS = 30

    # The shared exporter expresses loop bounds and arm-selection keys in
    # four-tick units. Provide equivalent keys for two-tick motion sampling.
    def motion_specs(folder):
        metadata, specs = exported_specs(folder)
        return metadata, {
            key: (row, {**timeline, 'loopBegin': timeline['loopBegin'] * 2,
                        'loopEnd': timeline['loopEnd'] * 2} if row[6] else timeline)
            for key, (row, timeline) in specs.items()
        }

    def motion_arm_frames(timeline, count, end, options, default):
        if count > 1:
            tracks = [
                {**track, 'frameList': [{**frame, 'time': frame['time'] * 2}
                                       for frame in track.get('frameList', [])]}
                for track in timeline.get('variableList', []) if track['label'] == 'arm_type'
            ]
            timeline = {**timeline, 'variableList': tracks}
        return arm_frames(timeline, count, end, options, default)

    exporter.model_specs = motion_specs
    exporter.arm_frames = motion_arm_frames


def main():
    global ATLAS_SIZE, DETAIL, SIZE, VIEWPORT, SUZUHA_CACHE_REVISION
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('helpers', 'models', 'lib', 'renderer', 'output'):
        parser.add_argument(f'--{flag}', required=True, type=path_arg)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--cue', nargs=4, metavar=('CHARACTER', 'VARIANT', 'EXPRESSION', 'ACTION'))
    source.add_argument('--catalog', type=path_arg, help='Warm the neutral close-up of every model in this catalog.')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--tight', action='store_true', help='Sample the upper portrait viewport at solo close-up resolution.')
    mode.add_argument('--detail', choices=DETAIL_SUFFIXES, default='close')
    parser.add_argument('--suzuha-cache-revision', choices=('brow-v1', 'brow-v2'), default='brow-v1')
    parser.add_argument('--suzuha-face-v2', dest='suzuha_cache_revision', action='store_const',
                        const='face-v2', help=argparse.SUPPRESS)
    if sys.platform != 'win32':
        parser.error('The E-mote rendering tool requires Windows')
    args = parser.parse_args()
    if args.output.drive.upper() != 'I:':
        parser.error('Output must be on the I: drive')
    DETAIL = 'tight' if args.tight else args.detail
    compact = DETAIL in COMPACT_DETAILS
    if compact and (not args.cue or not args.cue[-1]):
        parser.error('compact motion requires an action cue')
    if DETAIL == 'tight':
        SIZE, VIEWPORT = TIGHT_SIZE, TIGHT_VIEWPORT
    elif DETAIL == 'tight-motion':
        SIZE, VIEWPORT = TIGHT_SIZE // 2, tuple(dimension // 2 for dimension in TIGHT_VIEWPORT)
    elif DETAIL == 'motion':
        SIZE = 1536
        VIEWPORT = (SIZE, SIZE)
    if compact:
        ATLAS_SIZE = 3072
    SUZUHA_CACHE_REVISION = args.suzuha_cache_revision

    # Read the existing model/timeline and arm-isolation pipeline without writing to that checkout.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(args.helpers))
    import export_performance as original
    if compact:
        use_motion_sampling(original)

    invoke = original.invoke

    def invoke_detail(command, cwd):
        model_directory = Path(command[1]).parent
        if has_red_smile_eyebrows(model_directory.parent.name, model_directory.name):
            command = [*command, '--neutral-smile-eyebrows']
        if DETAIL in ('tight', 'tight-motion'):
            command = [*command, '--tight-crop']
        if compact:
            command = [*command, '--motion-30']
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
