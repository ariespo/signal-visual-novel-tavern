export const archivePages = 6;
export const slotsPerPage = 8;
const slotCount = archivePages * slotsPerPage;

function normalized(slot) {
  if (!slot || typeof slot.snapshot?.id !== 'string' || !Array.isArray(slot.snapshot.trail)) return null;
  return {
    snapshot: slot.snapshot,
    savedAt: typeof slot.savedAt === 'string' && Number.isFinite(Date.parse(slot.savedAt)) ? slot.savedAt : null,
    playSeconds: Number.isFinite(slot.playSeconds) && slot.playSeconds >= 0 ? Math.floor(slot.playSeconds) : null,
  };
}

export function createSaveSlots(saved, legacyManual, legacyQuick) {
  const list = (source, legacy) => {
    if (Array.isArray(source)) return Array.from({ length: slotCount }, (_, i) => normalized(source[i]));
    return Array.from({ length: slotCount }, (_, i) => i === 0 ? normalized({ snapshot: legacy }) : null);
  };
  return { manual: list(saved?.manual, legacyManual), quick: list(saved?.quick, legacyQuick) };
}

export function writeSaveSlot(archive, kind, index, snapshot, savedAt, playSeconds) {
  const slot = normalized({ snapshot, savedAt, playSeconds });
  if (!slot) return archive;
  if (kind === 'quick') return { ...archive, quick: [slot, ...archive.quick.slice(0, -1)] };
  if (kind !== 'manual' || !Number.isInteger(index) || index < 0 || index >= slotCount) return archive;
  const manual = [...archive.manual];
  manual[index] = slot;
  return { ...archive, manual };
}
