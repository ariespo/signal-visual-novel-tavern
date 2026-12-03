export const portraitDistances = Object.freeze(['远', '中', '近']);
export const portraitFramingLimits = Object.freeze({ minScale: .65, maxScale: 1.35, maxOffset: 35 });

const roleId = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export function validatePortraitFraming(value) {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.roles) ||
      Object.keys(value).some(key => key !== 'version' && key !== 'roles')) {
    throw new Error('立绘构图配置格式无效');
  }
  const entries = Object.entries(value.roles);
  if (entries.length > 50) throw new Error('立绘构图配置中的角色过多');
  const roles = [];
  for (const [id, shots] of entries) {
    if (id.length > 40 || !roleId.test(id) || !isRecord(shots)) throw new Error('角色配置无效');
    const adjusted = [];
    for (const [distance, shot] of Object.entries(shots)) {
      if (!portraitDistances.includes(distance) || !isRecord(shot) ||
          Object.keys(shot).some(key => key !== 'scale' && key !== 'y')) throw new Error('景别配置无效');
      const { scale = 1, y = 0 } = shot;
      const { minScale, maxScale, maxOffset } = portraitFramingLimits;
      if (!within(scale, minScale, maxScale) || !within(y, -maxOffset, maxOffset)) throw new Error('构图数值超出范围');
      if (scale !== 1 || y !== 0) adjusted.push([distance, { scale, y }]);
    }
    if (adjusted.length) roles.push([id, Object.fromEntries(adjusted)]);
  }
  return { version: 1, roles: Object.fromEntries(roles) };
}
