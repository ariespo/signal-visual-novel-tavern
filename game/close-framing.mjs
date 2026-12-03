// Eye centers in the neutral 2304 × 2304 portrait canvases, grouped by pose.
const portraitEyes = {
  daru: { ab: [1145, 235] },
  faris: { ac: [1158, 378], b: [1212, 381] },
  'faris-father': { a: [1087, 215] },
  kurisu: { c: [1216, 262], ab: [1074, 363] },
  mayuri: { ac: [1148, 258], b: [1162, 278] },
  moeka: { a: [1149, 255], b: [1131, 261] },
  nae: { a: [1169, 269] },
  'nae-mad': { a: [1169, 274] },
  nakabachi: { a: [1127, 203] },
  ruka: { ac: [1136, 239], b: [1190, 240] },
  'ruka-father': { a: [1117, 217] },
  suzuha: { a: [1120, 273], b: [1117, 232] },
  yugo: { ab: [1219, 184] },
};

const portraitSize = 2304;
const stageHeight = .93;
const portraitAspect = 9 / 16;
const defaultEyes = [1152, 260];

function portraitEyeLandmarks({ character, variant }) {
  return portraitEyes[character]?.[String(variant).split('-')[0]] ?? defaultEyes;
}

function portraitEyePosition(portrait) {
  const [eyeX, eyeY] = portraitEyeLandmarks(portrait);
  const height = stageHeight * 100 * portrait.scale;
  const facing = portrait.flip ? -1 : 1;
  return {
    x: portrait.x + (eyeX / portraitSize - .5) * height * portraitAspect * facing,
    y: (portrait.y ?? 100) + (portrait.framingY ?? 0) +
      stageHeight * (portrait.anchorOffset ?? 0) - (1 - eyeY / portraitSize) * height,
  };
}

export function occludingCloseActors(arrival, onStage) {
  if (arrival.halfBody) return [];
  const close = [...onStage].filter(actor => actor.halfBody)
    .map(actor => ({ portrait: { ...actor }, fixed: actor.fixedPosition, closeScale: actor.closeScale }));
  frameCloseActors(close);
  const face = portraitEyePosition(arrival);
  return close.filter(({ portrait }) => {
    const eyes = portraitEyePosition(portrait);
    const px = stageHeight * 100 * portrait.scale / portraitSize;
    // A conservative region around the eyes in the neutral portrait canvas.
    return Math.abs(face.x - eyes.x) < 120 * px * portraitAspect && Math.abs(face.y - eyes.y) < 150 * px;
  }).map(({ portrait }) => portrait.id);
}

export function coversCloseViewport({ y, scale, anchorOffset }, cropBottom) {
  return y + stageHeight * (anchorOffset - 100 * scale * (1 - cropBottom)) >= 100;
}

export function frameCloseActors(actors) {
  if (!actors.length) return;
  const ordered = [...actors].sort((first, second) => first.portrait.x - second.portrait.x);
  const gap = Math.min(36, 64 / Math.max(1, ordered.length - 1));
  const crowded = ordered.some(({ portrait }, index) =>
    index > 0 && portrait.x - ordered[index - 1].portrait.x < gap);
  if (crowded && ordered.every(actor => !actor.fixed)) {
    ordered.forEach(({ portrait }, index) => {
      portrait.x = 50 + gap * (index - (ordered.length - 1) / 2);
    });
  } else if (crowded && ordered.length === 2) {
    const [left, right] = ordered;
    if (!left.fixed) left.portrait.x = Math.max(5, right.portrait.x - gap);
    if (!right.fixed) right.portrait.x = Math.min(95, left.portrait.x + gap);
  }

  const solo = actors.length === 1;
  const zoom = solo ? 2.11 : actors.length === 2 ? 1.20 : 1.07;
  const eyeLine = solo ? 33 : 39;
  for (const { portrait, fixed, closeScale = 1 } of actors) {
    const pose = String(portrait.variant).split('-')[0];
    const eyes = portraitEyeLandmarks(portrait);
    // Kurisu's AB atlas uses a taller source profile than her C pose.
    const poseScale = portrait.character === 'kurisu' && pose === 'ab' ? 5500 / 5020 : 1;
    portrait.scale = Math.min(6.4, portrait.scale * zoom * poseScale) * closeScale;
    // The sprite box uses bottom-origin scaling. Offset its translation so its eyes
    // land on the chosen line even when the source canvas includes more headroom.
    portrait.anchorOffset = portrait.scale * 100 * (1 - eyes[1] / portraitSize) +
      (eyeLine - 100) / stageHeight;
    if (!fixed) {
      const facing = portrait.flip ? -1 : 1;
      const faceOffset = (eyes[0] / portraitSize - .5) * stageHeight * portraitAspect * portrait.scale * 100;
      portrait.x -= faceOffset * facing;
    }
  }
}
