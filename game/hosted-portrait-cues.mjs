// Supplemental atlases on the motion-3 media site, outside the r1 base index.
const sharpMotionCues = [
  ['faris', 'ac-4', '', 'timeline-048'],
  ['kurisu', 'c-lab-coat', 'timeline-022', 'timeline-056'],
  ['mayuri', 'b', 'timeline-015', 'timeline-048'],
  ['moeka', 'a', 'timeline-000', 'timeline-006'],
  ['ruka', 'ac-2', 'timeline-004', 'timeline-039'],
  ['ruka', 'ac-2', 'timeline-004', 'timeline-048'],
  ['ruka', 'ac-3', 'timeline-003', 'timeline-039'],
  ['suzuha', 'a', 'timeline-020', 'timeline-050'],
];

const shrineExpressions = {
  'ac-2': ['000', '002', '003', '004', '011', '014', '017', '020', '026', '029'],
  'b-6': ['000', '001', '002', '003', '010', '013', '016', '019', '027'],
};

export const hostedPortraitCues = [
  ...sharpMotionCues.map(cue => [...cue, 'sharp-motion']),
  ...Object.entries(shrineExpressions).flatMap(([variant, expressions]) => [
    ['ruka', variant, '', '', 'tight'],
    ...expressions.map(id => ['ruka', variant, `timeline-${id}`, '', 'tight']),
  ]),
];
