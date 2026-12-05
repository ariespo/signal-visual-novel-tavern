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
TALL_TIGHT_VIEWPORT = (4096, 2688)
VIEWPORT = (SIZE, SIZE)
ATLAS_SIZE = 4096
SUZUHA_CACHE_REVISION = 'brow-v1'
DETAIL = 'close'
STILL_QUALITY = None
COMPACT_DETAILS = ('motion', 'tight-motion', 'sharp-motion')
CROPPED_DETAILS = ('tight', 'tight-motion', 'sharp-motion')
DETAIL_SUFFIXES = {
    'close': '', 'tight': '-tight-v1', 'motion': '-motion-v2',
    'tight-motion': '-tight-motion-v2', 'sharp-motion': '-sharp-motion-v1',
}
MOTION_PAGE_WIDTHS = (2048, 2304, 2560, 2816, 3072)
TILE_HEADER = Struct('<4i')
NEUTRAL_EYEBROWS = {
    ('daru', 'ab'): '35',
    ('faris', 'b'): '20',
    ('faris', 'b-6'): '20',
    ('faris', 'b-7'): '20',
    ('faris', 'b-8'): '20',
    ('faris-father', 'a'): '30',
    ('mayuri', 'b-4'): '35',
    ('nae', 'a'): '20',
    ('nae-mad', 'a'): '30',
    ('nakabachi', 'a'): '35',
    ('ruka', 'b'): '30',
    ('ruka', 'b-6'): '30',
    ('ruka', 'b-7'): '30',
    ('ruka', 'b-8'): '30',
    ('ruka-father', 'a'): '20,30',
    ('yugo', 'ab'): '35',
    ('yugo', 'ab-2'): '35',
}


def changed_bounds(reference, sample, *, face=False):
    bounds = ImageChops.difference(reference, sample).getbbox(alpha_only=False)
    if not bounds:
        return None
    left, top, right, bottom = bounds
    limits = (SIZE * .4, SIZE * .25) if face else (SIZE // 9, SIZE // 8)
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
    suffix = '-tight-v2' if DETAIL == 'tight' and VIEWPORT == TALL_TIGHT_VIEWPORT else DETAIL_SUFFIXES[DETAIL]
    return name + suffix


def save_page(output, name, pages, width, height, tiles, *, compact):
    atlas = Image.new('RGBA', (width, height))
    for tile, origin in tiles:
        atlas.paste(tile, origin)
    suffix = f'-p{len(pages)}' if pages else ''
    file = output / (name + suffix + '.webp')
    temporary = file.with_suffix('.tmp')
    encoding = {'quality': 92 if DETAIL == 'sharp-motion' else 88} if compact else {'lossless': True, 'exact': True}
    if not compact and STILL_QUALITY is not None:
        encoding = {'quality': STILL_QUALITY, 'exact': True}
    atlas.save(temporary, format='WEBP', method=2, **encoding)
    temporary.replace(file)
    pages.append({'src': file.name, 'atlasWidth': width, 'atlasHeight': height})


def read_frame_tiles(sources, frame):
    source = sources if isinstance(sources, Path) else sources[frame]
    tiles = load_tiles(source, frame)
    if tiles[0][1] is None:
        raise ValueError(f'Empty portrait at frame {frame}')
    return tiles


def frame_metadata(coordinates, page):
    entry = {'body': coordinates[0], 'mouth': [None, *coordinates[1:3]], 'blink': coordinates[3:]}
    if page:
        entry['page'] = page
    return entry


def motion_shelves(tiles, width_limit):
    positions = []
    x = y = shelf = width = 0
    for frame, index, tile_width, tile_height in tiles:
        if tile_width > width_limit:
            return None
        if x + tile_width > width_limit:
            x, y, shelf = 0, y + shelf, 0
        positions.append((frame, index, x, y))
        x += tile_width
        width = max(width, x)
        shelf = max(shelf, tile_height)
        if y + shelf > ATLAS_SIZE:
            return None
    return width, y + shelf, positions


def motion_page_layout(batch):
    # Fit tall body tiles first so the smaller face patches fill the remaining shelf space.
    tiles = [(frame, index, tile.width + 1, tile.height + 1) for frame, patches in enumerate(batch)
             for index, (tile, _) in enumerate(patches) if tile is not None]
    regular_layout = motion_shelves(tiles, MOTION_PAGE_WIDTHS[-1])
    tiles.sort(key=lambda tile: tile[3], reverse=True)
    layouts = (motion_shelves(tiles, width) for width in MOTION_PAGE_WIDTHS)
    return min((layout for layout in (*layouts, regular_layout) if layout is not None),
               key=lambda layout: layout[0] * layout[1], default=None)


def pack_compact_detail(output, sources, name, count):
    pages, frames = [], []
    batch = []
    layout = None

    def flush():
        width, height, positions = layout
        coordinates = [[None] * len(patches) for patches in batch]
        placed = []
        for frame, index, x, y in positions:
            tile, bounds = batch[frame][index]
            coordinates[frame][index] = [x, y, tile.width, tile.height, bounds[0], bounds[1]]
            placed.append((tile, (x, y)))
        page = len(pages)
        save_page(output, name, pages, width, height, placed, compact=True)
        frames.extend(frame_metadata(entry, page) for entry in coordinates)

    for frame in range(count):
        patches = read_frame_tiles(sources, frame)
        batch.append(patches)
        candidate = motion_page_layout(batch)
        if candidate is None and len(batch) > 1:
            # Keep all tiles for one frame together and preserve the page order of the action.
            batch.pop()
            flush()
            batch = [patches]
            candidate = motion_page_layout(batch)
        if candidate is None:
            raise ValueError(f'Portrait frame {frame} does not fit on one atlas page')
        layout = candidate

    flush()
    return pages, frames


def pack_regular_detail(output, sources, name, count):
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
        save_page(output, name, pages, width, y + shelf, tiles, compact=False)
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
        frame_tiles = read_frame_tiles(sources, frame)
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
        frames.append(frame_metadata([place(*tile) for tile in frame_tiles], len(pages)))

    flush()
    return pages, frames


def pack_detail(output, sources, actor, variant, cue, count, **_):
    expression, action, duration = cue
    name = detail_stem(actor, variant, expression, action)
    compact = DETAIL in COMPACT_DETAILS
    pack = pack_compact_detail if compact else pack_regular_detail
    pages, frames = pack(output, sources, name, count)
    entry = {
        'character': actor, 'variant': variant, 'expression': expression, 'action': action,
        'width': VIEWPORT[0], 'height': VIEWPORT[1], 'durationMs': duration,
        'detail': DETAIL, 'frames': frames, **pages[0],
    }
    if compact:
        entry['frameRate'] = 30
    if DETAIL in CROPPED_DETAILS:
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
    global ATLAS_SIZE, DETAIL, SIZE, VIEWPORT, SUZUHA_CACHE_REVISION, STILL_QUALITY
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('helpers', 'models', 'lib', 'renderer', 'output'):
        parser.add_argument(f'--{flag}', required=True, type=path_arg)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--cue', nargs=4, metavar=('CHARACTER', 'VARIANT', 'EXPRESSION', 'ACTION'))
    source.add_argument('--catalog', type=path_arg, help='Warm the neutral close-up of every model in this catalog.')
    source.add_argument('--still-cues', type=path_arg, help='Batch JSON rows of [character, variant, expression, ""].')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--tight', action='store_true', help='Sample the upper portrait viewport at solo close-up resolution.')
    mode.add_argument('--detail', choices=DETAIL_SUFFIXES, default='close')
    parser.add_argument('--suzuha-cache-revision', choices=('brow-v1', 'brow-v2'), default='brow-v1')
    parser.add_argument('--still-quality', type=int, metavar='0-100', help='Use lossy WebP for the still atlas while preserving alpha.')
    parser.add_argument('--tall-tight-crop', action='store_true', help='Extend the still crop for multi-character close-ups.')
    parser.add_argument('--jobs', type=int, default=3, help='Number of concurrent batch renders.')
    parser.add_argument('--suzuha-face-v2', dest='suzuha_cache_revision', action='store_const',
                        const='face-v2', help=argparse.SUPPRESS)
    if sys.platform != 'win32':
        parser.error('The E-mote rendering tool requires Windows')
    args = parser.parse_args()
    if args.output.drive.upper() != 'I:':
        parser.error('Output must be on the I: drive')
    if args.jobs < 1 or (args.still_quality is not None and not 0 <= args.still_quality <= 100):
        parser.error('Jobs must be positive and still quality must be between 0 and 100')
    STILL_QUALITY = args.still_quality
    DETAIL = 'tight' if args.tight else args.detail
    if args.tall_tight_crop and DETAIL != 'tight':
        parser.error('The taller crop is only available for tight stills')
    compact = DETAIL in COMPACT_DETAILS
    if compact and (not args.cue or not args.cue[-1]):
        parser.error('compact motion requires an action cue')
    if DETAIL == 'tight':
        SIZE, VIEWPORT = TIGHT_SIZE, TALL_TIGHT_VIEWPORT if args.tall_tight_crop else TIGHT_VIEWPORT
    elif DETAIL == 'sharp-motion':
        SIZE, VIEWPORT = TIGHT_SIZE * 3 // 4, tuple(dimension * 3 // 4 for dimension in TIGHT_VIEWPORT)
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
        model = (model_directory.parent.name, model_directory.name)
        if has_red_smile_eyebrows(*model):
            command = [*command, '--neutral-smile-eyebrows']
        elif model in NEUTRAL_EYEBROWS:
            command = [*command, '--neutral-eyebrow=' + NEUTRAL_EYEBROWS[model]]
        if DETAIL == 'sharp-motion':
            command = [*command, '--sharp-motion']
        else:
            if DETAIL in CROPPED_DETAILS:
                command = [*command, '--tall-tight-crop' if args.tall_tight_crop else '--tight-crop']
            if compact:
                command = [*command, '--motion-30']
            elif args.still_cues:
                command = [*command, '--direct-tiles']
        return invoke(command, cwd)

    original.SIZE = SIZE
    original.stem = detail_stem
    original.pack_cue = pack_detail
    original.invoke = invoke_detail
    try:
        if args.cue:
            original.render_single(args, *args.cue)
            return
        if args.still_cues:
            cues = json.loads(args.still_cues.read_text(encoding='utf-8-sig'))
            if not isinstance(cues, list) or any(not isinstance(cue, list) or len(cue) != 4 or
                    not all(isinstance(value, str) for value in cue) or cue[3] for cue in cues):
                raise ValueError('Still cues must specify character, variant, expression and an empty action')
            cues = list(dict.fromkeys(map(tuple, cues)))
        else:
            catalog = json.loads(args.catalog.read_text(encoding='utf-8-sig'))
            cues = [(character['id'], variant['id'], '', '')
                    for character in catalog['characters'] for variant in character['variants']]

        def warm(cue):
            manifest = args.output / (original.stem(*cue) + '.json')
            if not manifest.is_file():
                try:
                    original.render_single(args, *cue)
                except (OSError, ValueError, RuntimeError) as error:
                    return f'{cue}: {error}'
            print(f'{cue[0]}/{cue[1]}/{cue[2] or "default"}', flush=True)
            return None

        with ThreadPoolExecutor(max_workers=args.jobs) as pool:
            failures = [error for error in pool.map(warm, cues) if error]
        if failures:
            raise ValueError('\n'.join(failures))
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    main()
