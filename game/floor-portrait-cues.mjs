export const portraitExpressionAliases = new Map([
  ['平常', ['普通', '平常a', '平常B', '平常b', '平常c', 'マッド平常']],
  ['害羞', ['照れる', '照れ', 'はずかしい', '恥じらい', '恥ずかしい']],
  ['惊讶', ['驚き', '驚く', '驚', '驚き00']],
  ['微笑', ['笑', '笑う', '笑顔', 'にっこり', '喜び00']],
  ['笑', ['笑う', '笑い', '微笑', '笑顔', '喜び00']],
  ['高兴', ['喜び00', '喜び', '楽しい00', '喜ぶ00', '楽しい']],
  ['生气', ['怒る', '怒', '怒り', '怒る00', 'マッド怒り']],
  ['悲伤', ['哀しい00', '哀しい', '哀しみ', '悲しい', '哀', 'しょんぼり', '落ち込む']],
  ['困倦', ['眠そう', '眠い']],
  ['慌张', ['慌てる', '慌て', '焦り', 'あせる']],
  ['脸红', ['頬染め00', '赤面', '頬染め00n']],
  ['认真', ['真剣', '真面目']],
  ['困扰', ['困る', '困る00', '困惑']],
  ['困惑', ['戸惑い', 'とまどい', '困惑']],
  ['担心', ['心配そう']],
  ['害怕', ['怯える']],
  ['哭泣', ['泣く']],
  ['快哭了', ['泣きそう']],
  ['愣住', ['呆然']],
  ['瞪视', ['睨む']],
  ['不悦', ['むっとする', '不機嫌', 'イラつく']],
  ['不耐烦', ['うんざり']],
  ['感动', ['感動']],
  ['佩服', ['感心']],
  ['撒娇', ['甘える']],
  ['憔悴', ['憔悴']],
  ['陶醉', ['うっとり']],
  ['沉思', ['うーん']],
  ['异常笑容', ['マッド笑い']],
]);

export const portraitActionAliases = new Map([
  ['点头', ['nod', 'うん', 'うなずく', 'うなずき']],
  ['摇头', ['いいえ', 'ううん', 'いやいや', '首振り', 'いやいや2']],
  ['叹气', ['ためいき', 'ため息']],
  ['受惊', ['びっくり', '驚く', 'びっくり2']],
  ['笑出声', ['笑い', '笑う']],
  ['抬头', ['仰ぎ', '見上げ']],
  ['低头', ['うつむき', '俯く']],
  ['连续点头', ['うんうん']],
  ['转向左', ['左向き']],
  ['转向右', ['右向き']],
  ['疑问', ['疑問']],
  ['失落', ['がっかり']],
  ['露出笑容', ['にっこり', 'にっこり2']],
  ['生闷气', ['ぷんぷん']],
  ['犹豫', ['戸惑い']],
  ['害羞反应', ['はじらい', 'はじらい2']],
  ['输入手机', ['携帯入力']],
]);

export function resolvePortraitCue(catalog, character, model, input, staticState) {
  const actions = catalog.characters.get(character)?.variants.get(model)?.actions;
  if (!actions) return undefined;
  const aliases = staticState ? portraitExpressionAliases : portraitActionAliases;
  for (const name of [input, ...(aliases.get(input) ?? [])]) {
    const byId = actions.get(name);
    if (byId && Boolean(byId.staticState) === staticState) return byId.id;
    for (const cue of actions.values()) {
      if (Boolean(cue.staticState) !== staticState) continue;
      if (cue.label === name || cue.label?.replace(/^表情_/u, '') === name) return cue.id;
    }
  }
}

export function resolvePortraitOverride(catalog, character, variant, expression, action) {
  if (character !== 'suzuha' || (variant !== 'b' && variant !== 'b-4') || !expression) return;
  const actions = catalog.characters.get(character)?.variants.get(variant)?.actions;
  const label = (actions?.get(expression)?.label ?? expression).replace(/^表情_/u, '');
  const joy = label === '高兴' ? '楽しい00' : label;
  if (!/^(?:楽しい|喜ぶ)0[0-2]$/u.test(joy)) return;

  // The original story uses A's complete rig for Suzuha's joyful expressions.
  const alternate = variant === 'b' ? 'a' : 'a-2';
  if (!resolvePortraitCue(catalog, character, alternate, joy, true)) return;
  const originalAction = actions?.get(action);
  return {
    variant: alternate, expression: joy,
    action: originalAction?.staticState === false ? originalAction.label ?? action : action,
  };
}
