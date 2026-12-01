import { assetUrl } from './asset-url.mjs';
const width = 1920;
const height = 1080;

function cell(page, atlas, icon, x, y, originX, originY, cellWidth, cellHeight, scale = 1, opacity = 1) {
  return {
    src: assetUrl(`/assets/local/page-${page}-${atlas}-${icon}.png`),
    bounds: [width / 2 + x - originX * scale, height / 2 + y - originY * scale,
      cellWidth * scale, cellHeight * scale],
    opacity,
  };
}

const config = (...args) => cell('config', 0, ...args);
const guide = (...args) => cell('help', ...args);
const artGlyph = (...args) => cell('config', 1, ...args);

function gauge(y, x = 241, type = 'volume') {
  const labels = type === 'text'
    ? [config('0008', x - 25, y - 7, 42, 9, 83, 18), config('0002', x + 558, y - 7, 38, 9, 75, 18)]
    : [config('0004', x - 41, y - 7, 26, 9, 52, 18), config('0003', x + 569, y - 7, 33, 9, 66, 18)];
  return [
    config('0021', x, y, 634, 41, 1267, 81),
    ...labels,
    ...(type === 'unavailable' ? [config('0015', x + 266, y - 7, 347, 11, 694, 22)] : []),
  ];
}

const simplify = (...args) => cell('config', 2, ...args);

// CONFIG2/CONFIG3 normal share the same backdrop and gear anchors.
export const settings = {
  width, height,
  layers: [
    config('0016', 0, 0, 960, 540, 1920, 1080),
    config('0040', -19, -360, 940, 180, 1835, 328),
    config('0058', -887, -90, 199, 199, 398, 398, 1, 128 / 255),
    config('0062', -817, 237, 134, 135, 268, 269, .8, 128 / 255),
    config('0066', -692, 106, 90, 90, 180, 180, 1, 128 / 255),
    config('0070', -853, 396, 84, 85, 168, 169, 1, 128 / 255),
    config('0019', -725, 12, 235, 278, 470, 555),
    config('0017', -722, 2, 238, 305, 475, 609),
    config('0047', -824, -344, 136, 133, 255, 281),
    config('0049', -684, 304, 136, 138, 261, 283),
    config('0140', 423, 474, 476, 38, 953, 76),
  ],
  controls: {
    '.dialog-heading form': [1729, 976, 130, 64],
    '.setting:has(#music-volume)': [1083, 328.5, 766, 72],
    '.setting:has(#effect-volume)': [1083, 432.5, 766, 72],
    '.setting:has(#text-speed)': [1083, 225.5, 766, 72],
    '.setting:has(#reduced-motion)': [585, 437, 1029, 62],
  },
  reset: {
    bounds: [8, 1040, 122, 32],
    states: ['0006', '0007', '0005'].map((icon) => config(icon).src),
  },
  tabs: [
    {
      name: '基本', bounds: [142, 112, 89, 56],
      icon: config('0000', -774, -400, 21, 21, 42, 42),
      focusIcon: config('0001', -774, -400, 21, 21, 42, 42),
      fullscreen: [
        {
          name: '窗口化', bounds: [1124, 651, 306, 58], enabled: false, marker: [197, 139],
          normal: simplify('0088', 302, 140, 74, 25, 147, 49),
          selected: simplify('0092', 302, 140, 74, 25, 147, 49),
        },
        {
          name: '全屏', bounds: [1432, 651, 394, 58], enabled: true, marker: [508, 139],
          normal: config('0104', 586, 140, 50, 25, 99, 49),
          selected: config('0108', 586, 140, 50, 25, 99, 49),
        },
      ],
      layers: [
        config('0114', 680, -432, 218, 41, 434, 84),
        config('0118', -214, -276, 147, 25, 294, 49),
        config('0100', -38, -172, 326, 25, 651, 49),
        config('0084', -159, -68, 208, 25, 416, 49),
        config('0120', -152, 37, 217, 28, 433, 55),
        config('0112', -265, 140, 100, 25, 200, 49),
        config('0096', -239, 244, 124, 25, 247, 49),
        ...[-238, -134, -30, 74, 178, 282].map((y) => config('0022', 241, y, 634, 6, 1267, 12)),
      ],
    },
    {
      name: '声音', bounds: [290, 756, 92, 56],
      icon: config('0009', -627, 244, 25, 20, 49, 39),
      focusIcon: config('0010', -627, 244, 25, 20, 49, 39),
      controls: ['.setting:has(#music-volume)', '.setting:has(#effect-volume)'],
      layers: [
        config('0188', 620, -432, 278, 41, 554, 84),
        ...gauge(-168.5), ...gauge(-64.5),
        artGlyph('0174', -187, -173, 97, 25, 194, 49),
        artGlyph('0182', -216, -70, 75, 25, 150, 49),
      ],
    },
    {
      name: '文字', bounds: [55, 227, 80, 56],
      icon: config('0011', -868, -286, 20, 20, 39, 40),
      focusIcon: config('0012', -868, -286, 20, 20, 39, 40),
      controls: ['.setting:has(#text-speed)', '.setting:has(#reduced-motion)'],
      layers: [
        config('0150', 620, -432, 278, 41, 554, 84),
        ...gauge(-271.5, 241, 'text'),
        config('0022', 241, -30, 634, 6, 1267, 12),
        artGlyph('0154', -193, -276, 92, 25, 183, 49),
      ],
    },
    {
      name: '语音', bounds: [188, 873, 100, 56],
      icon: config('0013', -723, 363, 21, 20, 42, 40),
      focusIcon: config('0014', -723, 363, 21, 20, 42, 40),
      message: { text: '语音音轨尚未接入。', bounds: [575, 929, 725, 62] },
      layers: [
        config('0222', 500, -432, 401, 41, 797, 84),
        config('0055', 943, 0, 21, 540, 41, 1080),
        ...[-274, -170, -66, 38, 142, 246, 350].flatMap((row) =>
          gauge(row + 41, 448, 'unavailable').map((layer) => ({ ...layer, opacity: .55 }))),
      ],
    },
  ],
};

// HELP normal uses the two states of help_steam's discrete page parameter.
export const help = {
  width, height,
  layers: [
    guide(0, '0000', 0, 0, 960, 540, 1920, 1080),
    guide(0, '0051', -746, 478, 191, 37, 382, 74),
    guide(0, '0044', 840, 472, 90, 38, 180, 76),
  ],
  controls: {
    '.dialog-heading form': [1710, 973, 180, 76],
    ul: [103, 907, 1680, 65],
  },
  tabs: [
    {
      name: '键盘', bounds: [23, 980, 190, 75],
      layers: [
        guide(1, '0003', 4, 46, 853, 335, 1706, 669),
        guide(0, '0050', -793, 468, 22, 6, 44, 12),
      ],
    },
    {
      name: '手柄', bounds: [213, 980, 192, 75],
      layers: [
        guide(2, '0027', -6, 0, 674, 302, 1293, 680),
        guide(0, '0050', -704, 468, 22, 6, 44, 12),
      ],
    },
  ],
};
