import { story, createProgress, advance, readHistory, canSkip } from './story.mjs';
import { focusSourceGroup, initTitleNavigation, mountWipeButton, setTitleButtonLabel } from './title-ui.mjs';
import { installInteractionAudio, setSourceInput } from './source-interaction.mjs';
import { installSourceGamepad } from './source-gamepad.mjs';
import { createStageCatalog } from './stage-model.mjs';
import { createStage } from './stage.mjs';
import { createEmoteRuntime } from './emote-runtime.mjs';
import { validatePortraitFraming } from './portrait-framing.mjs';
import { portraitMediaOptions } from './portrait-media.mjs';
import { buildAssetLibrary } from './asset-library.mjs';
import { initializeNativeConfigPages } from './native-config-pages.mjs';
import { addHistoryReplay, mountStoryPages } from './native-story-pages.mjs';
import { mountSourceDialogueHud } from './source-dialogue-hud.mjs';
import { dialogueCharacters, measureDialoguePages } from './dialogue-pagination.mjs';
import { createTextSpeech, sourceVoiceLevels } from './portrait-performance.mjs';
import { mountNativeTitlePages } from './native-page-shell.mjs';
import { initNativeArchivePages } from './native-archive-pages.mjs';
import { mountNativeDiscoveryPages } from './native-discovery-pages.mjs';
import { mountNativeTips } from './native-tips.mjs';
import { createSaveSlots, writeSaveSlot } from './save-slots.mjs';
import { compileFloorScript } from './floor-script.mjs';
import { createFloorGallery, floorOptions } from './floor-resources.mjs';
import { floorMusicNameCatalog } from './floor-music.mjs';
import { resolveFloorSceneImage } from './floor-scenes.mjs';
import { createBackgroundTransition } from './background-transition.mjs';
import { createStoryMusic } from './music-transition.mjs';
import { assetUrl, hasMediaBase, usesHostedMedia } from './asset-url.mjs';
import { fetchMedia, loadMediaElement } from './media-access.mjs';
import { openingMediaCache } from './opening-media-cache.mjs';
import { mountOpeningMediaDialog } from './opening-media-dialog.mjs';
import { openingMediaPack } from './opening-media-pack.mjs';
import { findPlayableTavernFloor, isTavernFloor, readLatestTavernStatData, readTavernFloor, readTavernState } from './tavern-floor.mjs';
import { createRouteWorldbookSync } from './tavern-route-worldbook.mjs';
import { createTavernReply } from './tavern-reply.mjs';
import { createTavernArchive } from './tavern-archive.mjs';
import { createTavernReader } from './tavern-reader.mjs';
import { mountPhoneStatus } from './phone-status.mjs';
import { createTavernStatusHud } from './tavern-status-hud.mjs';

const $ = (id) => document.getElementById(id);
const title = $('title');
const storyScreen = $('story');
const advanceButton = $('advance');
const choices = $('choices');
const speaker = $('speaker');
const line = $('line');
const marker = $('advance-marker');
const historyDialog = $('history-dialog');
const phoneDialog = $('phone-dialog');
const settingsDialog = $('settings-dialog');
const libraryDialog = $('extra-dialog');
const dialogParents = new WeakMap();
let confirmAction;
const stage = $('stage');
const dialogueHud = mountSourceDialogueHud({
  dialogue: advanceButton.closest('.dialogue'), line, marker, advance: advanceButton,
});

const inTavern = isTavernFloor();
const mount = document.querySelector('[data-signal-vn]');
const fullscreenTavern = inTavern && mount?.dataset.vnMode === 'fullscreen';
const tavernReply = fullscreenTavern && typeof window.sendSignalVnMessage === 'function'
  ? createTavernReply({
    choices,
    send: text => window.sendSignalVnMessage(text),
    recover: typeof window.recoverSignalVnMessage === 'function'
      ? (...args) => window.recoverSignalVnMessage(...args) : undefined,
  }) : null;
const tavernArchive = fullscreenTavern && typeof window.branchSignalVnChat === 'function'
  ? createTavernArchive({ onSelect: confirmTavernBranch }) : null;
const tavernReader = fullscreenTavern && typeof window.getSignalVnArchive === 'function'
  ? createTavernReader($('reader-dialog')) : null;
$('title-reader').hidden = $('story-reader').hidden = !tavernReader;
let currentFloor = readTavernFloor();
let gameVisible = true;
let tavernStarted = false;
let branchPending = false;
let waitingForReply = false;

function floorStorageKey(floor) {
  if (!inTavern) return 'signal-visual-novel/public/v1/';
  let seed = 0;
  const chat = typeof getSignalVnChatId === 'function' ? getSignalVnChatId() ?? '' : '';
  for (const letter of (chat ? chat + '\n' : '') + (floor?.text ?? '')) {
    seed = Math.imul(seed, 31) + letter.codePointAt(0) | 0;
  }
  return 'signal-visual-novel/tavern/' + (floor?.messageId ?? 'unknown') + '/' + seed + '/';
}

let storageKey = floorStorageKey(currentFloor);
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(storageKey + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(storageKey + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const seenData = read('seen', []);
const seen = new Set(Array.isArray(seenData) ? seenData : []);
let saves = createSaveSlots(read('saveArchive', null), read('save', null), read('quickSave', null));
let progress = createProgress();
let activeStory = story;
let floorStory = null;
let resumedAt = performance.now();
let priorPlaySeconds = 0;
const settings = {
  music: 55, effects: 65, textSpeed: 25, reduceMotion: false,
  ...read('settings', {}),
};
if (settings.textSpeed === 24) settings.textSpeed = 25;
let mode = '';
let textTimer;
let modeTimer;
let choiceTimer;
let hudHidden = false;
let noticeTimer;
let revealed = false;
let dialoguePage = null;
let upcomingDialoguePages = [];
let dialogueOffset = 0;
let audioUnlocked = false;
let stageCue = 0;
let stageVoice = null;
let stageTextSpeech = null;
let linePending = false;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const playPortraitMotion = () => !settings.reduceMotion && !reducedMotion.matches &&
  mode !== 'skip' && mode !== 'force-skip';

async function jsonOr(url, fallback) {
  if (!hasMediaBase()) return fallback;
  try {
    const response = await fetchMedia(assetUrl(url), { signal: AbortSignal.timeout(usesHostedMedia() ? 15000 : 2500) });
    return (response.ok ? await response.json() : null) ?? fallback;
  } catch {
    return fallback;
  }
}

const [upstreamMedia, floorMedia, portraits, effects, bundled, portraitPerformances,
  portraitSupply, portraitDetailSupply, emoteManifest, storedFraming] = await Promise.all([
  jsonOr('/assets.json', []), jsonOr('/floor-media.json', []),
  jsonOr('/assets/imported/characters/index.json', {}),
  jsonOr('/assets/imported/effects/index.json', {}),
  jsonOr('/stage-effects.json', {}),
  jsonOr('/portrait-performances.json', {}),
  jsonOr('/portrait-performance', {}),
  jsonOr('/portrait-performance?detail=close', {}),
  fullscreenTavern ? jsonOr('/assets/emote/manifest.json', null) : null,
  jsonOr('/portrait-framing.json', null),
]);
const mediaFiles = new Set([
  ...(Array.isArray(upstreamMedia) ? upstreamMedia : []),
  ...(Array.isArray(floorMedia) ? floorMedia : []),
]);
const catalog = createStageCatalog({
  local: [...mediaFiles], characters: portraits.characters, effects: effects.effects,
  bundledEffects: bundled.effects,
  performances: portraitPerformances.entries,
  ...portraitMediaOptions(portraitSupply, portraitDetailSupply),
});
let portraitFraming;
if (storedFraming) {
  try {
    portraitFraming = validatePortraitFraming(storedFraming);
  } catch (error) {
    console.warn(error.message);
  }
}
const floorPlaybackOptions = floorOptions(catalog, portraitFraming);
const emote = createEmoteRuntime(emoteManifest, assetUrl('/assets/emote/'));
const presentation = createStage(stage, catalog, { emote });
const background = createBackgroundTransition($('background'));

const isFloorSave = (snapshot) => snapshot?.trail?.[0] === 'floor-1';
const storyFor = (snapshot) => snapshot ? (isFloorSave(snapshot) ? floorStory : story) : floorStory ?? story;
function installFloorStory(text, previousNode) {
  if (!text) return false;
  const { graph, warnings } = compileFloorScript(text, floorPlaybackOptions, previousNode);
  if (warnings.length) console.warn('楼层播放提示', warnings);
  if (!graph['floor-1']) return false;
  if (fullscreenTavern && currentFloor?.messageId === 0 && text.includes('{{user}}')) {
    const name = window.getSignalVnPlayerName?.();
    if (typeof name === 'string' && name) {
      const expandName = value => value.replaceAll('{{user}}', () => name);
      for (const node of Object.values(graph)) {
        node.text = expandName(node.text);
        if (node.speaker) node.speaker = expandName(node.speaker);
        if (node.replyOptions) node.replyOptions = node.replyOptions.map(expandName);
      }
    }
  }
  floorStory = graph;
  const firstPortrait = Object.values(graph).find(node => node.actors?.length);
  if (firstPortrait) presentation.prepare(firstPortrait, { motion: playPortraitMotion() });
  return true;
}

async function loadFloorStory() {
  try {
    if (inTavern) return installFloorStory(readTavernFloor()?.text);
    const response = await fetch(new URL('./demo-floor.txt', import.meta.url));
    return response.ok && installFloorStory(await response.text());
  } catch (error) {
    console.warn('试玩文本载入失败', error);
    return false;
  }
}

if ([...saves.manual, ...saves.quick].some(entry => isFloorSave(entry?.snapshot))) await loadFloorStory();

function media(role, extensions) {
  const match = extensions.map((extension) => role + '.' + extension)
    .find((name) => mediaFiles.has(name));
  return match ? assetUrl('/assets/local/' + match) : '';
}

const images = ['png', 'webp', 'jpg'];
const audioFormats = ['opus', 'flac', 'ogg', 'mp3', 'wav'];
function sceneImage(scene) {
  return resolveFloorSceneImage(scene, asset => media(asset, images));
}
const tracks = new Map(floorMusicNameCatalog.map(({ id, asset }) => [id, media(asset, audioFormats)]));
const titleSound = media('title-audio', audioFormats) || media('title-music', audioFormats);
const music = new Audio();
music.crossOrigin = 'anonymous';
const storyMusic = createStoryMusic();
const voicePlayer = new Audio();
voicePlayer.crossOrigin = 'anonymous';
voicePlayer.preload = 'auto';
music.loop = true;
const systemSounds = new Map();
for (const [cue, role] of [
  ['move', 'move'], ['confirm', 'confirm'], ['cancel', 'ui-cancel'], ['error', 'ui-error'],
  ['page', 'ui-page'], ['gamestart', 'ui-gamestart'],
]) {
  const source = media(role, audioFormats);
  if (source) {
    const sound = new Audio();
    sound.crossOrigin = 'anonymous';
    sound.preload = 'auto';
    loadMediaElement(sound, source);
    systemSounds.set(cue, sound);
  }
}

function playSystemCue(cue) {
  const sound = systemSounds.get(cue);
  if (!gameVisible || !audioUnlocked || !sound?.volume) return;
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

const historyPlayer = new Audio();
historyPlayer.crossOrigin = 'anonymous';
let finishHistoryReplay;
function stopHistoryReplay() {
  historyPlayer.pause();
  finishHistoryReplay?.();
}

function playHistoryReplay(source) {
  stopHistoryReplay();
  historyPlayer.volume = settings.effects / 100;
  historyPlayer.src = source;
  return new Promise(resolve => {
    const finish = () => {
      if (finishHistoryReplay === finish) {
        historyPlayer.onended = historyPlayer.onerror = null;
        finishHistoryReplay = null;
      }
      resolve();
    };
    finishHistoryReplay = finish;
    historyPlayer.onended = historyPlayer.onerror = finish;
    historyPlayer.play().catch(finish);
  });
}
historyDialog.addEventListener('close', stopHistoryReplay);
function syncVoice() {
  if (gameVisible && stageVoice && audioUnlocked && !storyScreen.hidden && !currentDialog() &&
      mode !== 'skip' && mode !== 'force-skip') {
    if (voicePlayer.paused && !voicePlayer.ended) voicePlayer.play().catch(() => {});
  } else {
    voicePlayer.pause();
  }
}

function prepareVoice(node) {
  voicePlayer.pause();
  stageVoice = null;
  const cue = node?.voice;
  const source = cue && media(cue.audio, audioFormats);
  if (!source || !cue.actor || !Array.isArray(cue.vols)) return;
  voicePlayer.src = source;
  stageVoice = {
    ...cue,
    levels: sourceVoiceLevels(cue.vols),
    clock: () => voicePlayer.paused || voicePlayer.ended ? NaN : voicePlayer.currentTime,
  };
  syncVoice();
}

function stopTextSpeech() {
  stageTextSpeech?.stop();
  stageTextSpeech = null;
}

function titleMusicTrack() {
  return settingsDialog.open ? media('title-settings-music', audioFormats)
    : currentDialog()?.hasAttribute('data-cover-stage') ? '' : titleSound;
}

function syncAudio() {
  syncVoice();
  if (!gameVisible) {
    music.pause();
    storyMusic.stop();
    return;
  }
  if (title.hidden) {
    music.pause();
    const track = tracks.get(activeStory[progress.id].music ?? 'bgm03') ?? '';
    storyMusic.sync(track, { enabled: audioUnlocked, volume: music.volume });
    return;
  }
  storyMusic.stop();
  const track = titleMusicTrack();
  if (!audioUnlocked || !track || !music.volume) music.pause();
  if (track) loadMediaElement(music, track, () => {
    if (audioUnlocked && gameVisible && !title.hidden && music.volume && music.paused && titleMusicTrack() === track) {
      music.play().catch(() => {});
    }
  });
}

function refreshSettings() {
  $('music-volume').value = settings.music;
  $('effect-volume').value = settings.effects;
  $('text-speed').value = settings.textSpeed;
  $('reduced-motion').checked = settings.reduceMotion;
  music.volume = Number($('music-volume').value) / 100;
  for (const sound of systemSounds.values()) sound.volume = settings.effects / 100;
  document.documentElement.dataset.reducedMotion = settings.reduceMotion;
  syncAudio();
}

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  if (!title.hidden) playSystemCue('gamestart');
  if (!storyScreen.hidden) syncStage();
  $('enable-sound').hidden = true;
  syncAudio();
}
$('enable-sound').hidden = !titleSound;
$('enable-sound').addEventListener('click', unlockAudio);
document.addEventListener('pointerdown', unlockAudio, { once: true });
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' && event.key !== 'Shift') unlockAudio();
});

function setImage(element, source) {
  if (!source) {
    element.hidden = true;
    return;
  }
  element.crossOrigin = 'anonymous';
  return new Promise(resolve => loadMediaElement(element, source, () => {
    element.hidden = false;
    resolve();
  }));
}

function syncBlinkVisibility() {
  const onScreen = gameVisible && !document.hidden && !storyScreen.hidden;
  presentation.setBlinkVisible(onScreen && !linePending && !currentDialog(), { onScreen });
}

function syncStage() {
  syncBlinkVisibility();
  if (linePending) return;
  presentation.render(activeStory[progress.id], {
    cue: stageCue,
    animate: playPortraitMotion(),
    audio: gameVisible && audioUnlocked,
    volume: music.volume,
    voice: stageVoice,
    textSpeech: stageTextSpeech,
  });
}
document.addEventListener('visibilitychange', () => {
  if (storyScreen.hidden) syncBlinkVisibility();
  else syncStage();
});
reducedMotion.addEventListener('change', () => {
  if (!storyScreen.hidden) {
    background.show(sceneImage(activeStory[progress.id].scene), { animate: !settings.reduceMotion && !reducedMotion.matches });
    syncStage();
  }
});

setImage($('title-art'), new URL('../assets/title-worldline.webp', import.meta.url).href);
setImage($('title-wordmark-en'), new URL('../assets/title-wordmark-en.png', import.meta.url).href);
setImage($('title-subtitle-zh'), new URL('../assets/title-subtitle-zh.png', import.meta.url).href);
await Promise.all([...$('title-cast').querySelectorAll('img')].map(portrait => {
  const { titleCharacter, pose } = portrait.dataset;
  return setImage(portrait, catalog.characters.get(titleCharacter)?.variants.get(pose)?.still);
}));
setImage($('hud'), media('hud-dialogue', images));
initTitleNavigation(document.querySelector('.title-menu'));
for (const [id, role] of [
  ['new-game', 'title-start'], ['continue', 'title-load'], ['title-extra', 'title-extra'],
  ['title-settings', 'title-settings'], ['title-help', 'title-help'],
]) {
  if (media(role, images)) mountWipeButton($(id));
}
focusSourceGroup(choices, { vertical: true });

function notice(message) {
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  $('notice').hidden = false;
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 1600);
}

function refreshSaveButtons() {
  const hasManual = saves.manual.some(Boolean);
  const hasQuick = saves.quick.some(Boolean);
  if (fullscreenTavern) {
    const locked = waitingForReply || branchPending;
    $('new-game').disabled = locked;
    setTitleButtonLabel($('new-game'), floorStory ? '继续游戏' : '开始游戏');
    $('continue').disabled = locked || !tavernArchive || !floorStory;
  } else {
    $('continue').disabled = !hasManual && !hasQuick;
  }
  $('continue-load').disabled = $('load').disabled = !hasManual;
  $('continue-quick').disabled = $('quick-load').disabled = !hasQuick;
}

function currentDialog() {
  return document.querySelector('dialog[open]');
}

function setMode(value) {
  mode = value;
  if ((mode === 'skip' || mode === 'force-skip') && stageTextSpeech) {
    stopTextSpeech();
    syncStage();
  }
  syncVoice();
  $('auto').setAttribute('aria-pressed', String(value === 'auto'));
  $('skip').setAttribute('aria-pressed', String(value === 'skip' || value === 'force-skip'));
  scheduleMode();
}

function scheduleMode() {
  clearTimeout(modeTimer);
  if (!gameVisible || waitingForReply || linePending || dialoguePage === null || storyScreen.hidden || currentDialog()) return;
  const node = activeStory[progress.id];
  if ((isLastDialoguePage(node) && (node.choices || node.ending)) ||
      (mode === 'skip' && !canSkip(progress, seen, activeStory))) {
    mode = '';
    $('auto').setAttribute('aria-pressed', 'false');
    $('skip').setAttribute('aria-pressed', 'false');
    return;
  }
  if (mode === 'skip' || mode === 'force-skip') modeTimer = setTimeout(() => step(true), 170);
  if (mode === 'auto' && revealed) {
    modeTimer = setTimeout(() => step(true), Math.max(1250, dialoguePage.length * 65, stageTextSpeech?.remaining() ?? 0));
  }
}

function isLastDialoguePage(node) {
  return dialoguePage !== null && dialogueOffset + dialoguePage.length >= node.text.length;
}

function updateDialogueHud(node, instant = false) {
  const lastPage = isLastDialoguePage(node);
  dialogueHud.update({
    speaker: node.speaker, waiting: revealed && (!lastPage || !node.choices && !canReplyTo(node)),
    ending: lastPage && Boolean(node.ending), instant,
    visible: !hudHidden && node.hud?.visible !== false && (!canReplyTo(node) || Boolean(node.text)),
  });
}

function revealLine() {
  const node = activeStory[progress.id];
  const lastPage = isLastDialoguePage(node);
  const replyReady = lastPage && canReplyTo(node);
  clearInterval(textTimer);
  line.textContent = dialoguePage;
  $('spoken-dialogue').textContent = node.speaker ? node.speaker + '：' + dialoguePage : dialoguePage;
  const endLabel = replyReady ? '选择或输入下一步' : fullscreenTavern ? '等待下一条回复' : '返回标题';
  advanceButton.setAttribute('aria-label', lastPage ? (node.ending ? endLabel : '继续对话') : '继续阅读本段');
  marker.textContent = !lastPage ? '↵' : node.ending && !replyReady ? endLabel + (fullscreenTavern ? '' : ' ↵') : '';
  revealed = true;
  updateDialogueHud(node);
  if (lastPage && !seen.has(progress.id)) {
    seen.add(progress.id);
    write('seen', [...seen]);
  }
  const hasReplyOptions = replyReady && Boolean(node.replyOptions?.length);
  choices.hidden = !lastPage || (!node.choices && !hasReplyOptions);
  if (replyReady) tavernReply.show({ hasOptions: hasReplyOptions });
  else tavernReply?.hide();
  if (!choices.hidden) {
    choices.dataset.choiceState = 'show';
  }
  if (!choices.hidden || replyReady) {
    advanceButton.tabIndex = -1;
    if (document.activeElement === advanceButton) advanceButton.blur();
  }
  scheduleMode();
}

function typeDialoguePage(instant, previousText = '') {
  clearInterval(textTimer);
  clearTimeout(modeTimer);
  if (instant || dialoguePage.length <= previousText.length || !settings.textSpeed || mode === 'skip' || mode === 'force-skip') {
    revealLine();
    return;
  }
  const typed = document.createTextNode(previousText);
  line.replaceChildren(typed);
  const characters = dialogueCharacters(dialoguePage.slice(previousText.length));
  textTimer = setInterval(() => {
    typed.appendData(characters.next().value);
    if (typed.length === dialoguePage.length) revealLine();
  }, settings.textSpeed);
}

function startDialoguePage(instant = false) {
  const node = activeStory[progress.id];
  revealed = false;
  dialoguePage = null;
  marker.textContent = '';
  advanceButton.tabIndex = 0;
  advanceButton.setAttribute('aria-label', '显示本页完整文本');
  updateDialogueHud(node, instant || Boolean(node.hud?.instant));
  if (!upcomingDialoguePages.length) {
    upcomingDialoguePages = measureDialoguePages(line, advanceButton, node.text.slice(dialogueOffset));
  }
  dialoguePage = upcomingDialoguePages.shift();
  stopTextSpeech();
  if (!instant && mode !== 'skip' && mode !== 'force-skip' && node.speaker && node.focus && !stageVoice && dialoguePage) {
    stageTextSpeech = createTextSpeech(node.focus, dialoguePage);
    stageTextSpeech.pause(!gameVisible || Boolean(currentDialog()));
  }
  syncStage();
  typeDialoguePage(instant);
}

function refitDialoguePage() {
  if (!gameVisible || storyScreen.hidden || !advanceButton.clientWidth || waitingForReply ||
      linePending || choiceTimer || dialoguePage === null) return;
  const node = activeStory[progress.id];
  const [resizedPage, ...upcoming] = measureDialoguePages(line, advanceButton, node.text.slice(dialogueOffset));
  upcomingDialoguePages = upcoming;
  if (resizedPage === dialoguePage) return;
  dialoguePage = resizedPage;
  advanceButton.tabIndex = 0;
  typeDialoguePage(revealed, line.textContent.slice(0, resizedPage.length));
}

new ResizeObserver(refitDialoguePage).observe(advanceButton);
document.fonts?.addEventListener('loadingdone', refitDialoguePage);

function canReplyTo(node) {
  return Boolean(tavernReply && activeStory === floorStory && node.ending);
}

function choiceButton(text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'env-choice';
  const artwork = document.createElement('span');
  artwork.className = 'env-choice-art';
  artwork.setAttribute('aria-hidden', 'true');
  const glow = document.createElement('span');
  glow.className = 'env-choice-glow';
  artwork.append(glow);
  const label = document.createElement('span');
  label.className = 'env-choice-label';
  label.textContent = text;
  button.append(artwork, label);
  return button;
}

async function renderLine(instant = false, offset = 0) {
  clearTimeout(choiceTimer);
  choiceTimer = undefined;
  delete storyScreen.dataset.choicePending;
  clearInterval(textTimer);
  clearTimeout(modeTimer);
  stopTextSpeech();
  const node = activeStory[progress.id];
  dialoguePage = null;
  upcomingDialoguePages = [];
  dialogueOffset = Number.isInteger(offset) && offset >= 0 && offset < node.text.length ? offset : 0;
  const cue = ++stageCue;
  tavernReply?.hide();
  choices.hidden = true;
  revealed = false;
  if (mode === 'skip' && !canSkip(progress, seen, activeStory)) setMode('');
  const image = sceneImage(node.scene);
  if (!background.ready(image)) {
    presentation.prepare(node, { motion: playPortraitMotion() });
    linePending = true;
    syncBlinkVisibility();
    await background.show(image, { animate: !instant && !settings.reduceMotion && !reducedMotion.matches });
    if (cue !== stageCue || storyScreen.hidden) return;
  }
  linePending = false;
  stage.dataset.scene = node.scene;
  const speaking = !instant && mode !== 'skip' && mode !== 'force-skip' && node;
  prepareVoice(speaking || null);
  syncAudio();
  speaker.textContent = node.speaker || '';
  speaker.hidden = !node.speaker;
  delete choices.dataset.choiceState;
  choices.replaceChildren();
  for (const [index, choice] of (node.choices || []).entries()) {
    const button = choiceButton(choice.label);
    if (seen.has(choice.next)) button.dataset.read = '';
    button.addEventListener('click', () => {
      if (choiceTimer) return;
      button.dataset.committed = '';
      choices.dataset.choiceState = 'hide';
      storyScreen.dataset.choicePending = '';
      for (const option of choices.querySelectorAll('button')) {
        if (option !== button) option.disabled = true;
      }
      button.dataset.sourcePressSound = 'none';
      const commit = () => {
        progress = advance(progress, index, activeStory);
        renderLine();
        advanceButton.focus();
      };
      if (settings.reduceMotion || reducedMotion.matches) commit();
      // The source plays the button's press and the parent hide concurrently.
      else choiceTimer = setTimeout(commit, 15 * 1000 / 60);
    });
    choices.append(button);
  }
  if (canReplyTo(node)) {
    for (const option of node.replyOptions ?? []) {
      const button = choiceButton(option);
      button.addEventListener('click', () => tavernReply.choose(option));
      choices.append(button);
    }
  }
  startDialoguePage(instant);
  if (node.next && speaking) presentation.prepare(activeStory[node.next], { motion: playPortraitMotion() });
}

function setDialogueHidden(hidden) {
  hudHidden = hidden;
  updateDialogueHud(activeStory[progress.id]);
}

function step(fromTimer = false) {
  if (!gameVisible || waitingForReply || choiceTimer || linePending || dialoguePage === null) return;
  if (hudHidden && !fromTimer) {
    setDialogueHidden(false);
    return;
  }
  const node = activeStory[progress.id];
  if (!revealed) {
    revealLine();
    return;
  }
  if (!isLastDialoguePage(node)) {
    dialogueOffset += dialoguePage.length;
    startDialoguePage();
    return;
  }
  if (node.ending) {
    if (fullscreenTavern) return;
    showTitle();
    return;
  }
  if (node.choices) return;
  progress = advance(progress, undefined, activeStory);
  renderLine();
}

function showStory(snapshot = null, playSeconds = 0, { keepDialog = false, keepStage = false } = {}) {
  if (!keepDialog) currentDialog()?.close();
  setMode('');
  activeStory = storyFor(snapshot);
  progress = createProgress(snapshot, activeStory);
  if (!keepStage) background.reset();
  linePending = false;
  hudHidden = false;
  priorPlaySeconds = playSeconds || 0;
  resumedAt = performance.now();
  if (fullscreenTavern) tavernStarted = true;
  title.hidden = true;
  storyScreen.hidden = false;
  refreshSettings();
  renderLine(Boolean(snapshot), progress.id === snapshot?.id ? snapshot.dialogueOffset : 0).then(() => {
    if (!storyScreen.hidden && !currentDialog() && choices.hidden && advanceButton.tabIndex >= 0) advanceButton.focus();
  });
}

async function startNewStory() {
  const start = $('new-game');
  if (start.hasAttribute('aria-busy')) return;
  start.setAttribute('aria-busy', 'true');
  window.refreshSignalVnFloor?.();
  const loaded = await loadFloorStory();
  start.removeAttribute('aria-busy');
  if (title.hidden || currentDialog()) return;
  if (inTavern && !loaded) {
    notice('这个楼层没有可播放的演出文本');
    return;
  }
  showStory();
  if (!loaded) notice(floorStory ? '试玩文本读取失败，已打开上次载入的版本' : '试玩文本读取失败，已打开备用剧情');
}

function continueTavernStory() {
  if (waitingForReply || branchPending || window.isSignalVnMessageBusy?.()) return;
  window.refreshSignalVnFloor?.();
  if (title.hidden || currentDialog()) return;
  if (floorStory) showStory();
  else waitForFirstTavernReply();
}

function showTitle() {
  clearTimeout(choiceTimer);
  choiceTimer = undefined;
  delete storyScreen.dataset.choicePending;
  currentDialog()?.close();
  setMode('');
  clearInterval(textTimer);
  clearTimeout(modeTimer);
  storyScreen.hidden = true;
  background.reset();
  linePending = false;
  stopTextSpeech();
  prepareVoice(null);
  presentation.render({}, { cue: ++stageCue });
  title.hidden = false;
  tavernStarted = false;
  tavernReply?.hide();
  refreshSettings();
  $('new-game').focus();
  void openingMedia?.offer();
}

function waitForFirstTavernReply() {
  if (!storyScreen.hidden) showTitle();
  tavernStarted = true;
  tavernReply?.show({ target: title });
}

function useButton(id, action) {
  const control = $(id);
  control.addEventListener('click', () => {
    if ((!choiceTimer && !waitingForReply) || !storyScreen.contains(control)) action();
  });
}
function openDialog(dialog, parent = null) {
  currentDialog()?.close();
  dialogParents.set(dialog, parent);
  dialog.showModal();
  refreshDialogState();
}

function returnFromDialog(dialog) {
  const parent = dialogParents.get(dialog);
  if (parent) openDialog(parent, dialogParents.get(parent));
  else dialog.close();
  if (dialog === tavernReader?.dialog && parent) $('story-reader').focus();
  refreshDialogState();
}

function askConfirmation(text, action, parent) {
  $('confirm-text').textContent = text;
  confirmAction = action;
  openDialog($('confirm-dialog'), parent);
}

function refreshDialogState() {
  $('system').setAttribute('aria-expanded', String($('system-dialog').open));
  $('phone').setAttribute('aria-expanded', String(phoneDialog.open));
  syncAudio();
  syncBlinkVisibility();
  if (stageTextSpeech) {
    stageTextSpeech.pause(!gameVisible || Boolean(currentDialog()));
    syncStage();
  }
  scheduleMode();
}

function saveTo(kind, index) {
  const elapsed = priorPlaySeconds + (performance.now() - resumedAt) / 1000;
  const snapshot = dialogueOffset ? { ...progress, dialogueOffset } : progress;
  const next = writeSaveSlot(saves, kind, index, snapshot, new Date().toISOString(), elapsed);
  if (!write('saveArchive', next)) {
    currentDialog()?.close();
    playSystemCue('error');
    notice('存档失败');
    return;
  }
  saves = next;
  refreshSaveButtons();
  currentDialog()?.close();
  notice(kind === 'quick' ? '已快速存档' : '已存档');
}

function showArchive(kind) {
  const parent = currentDialog();
  archive.render(kind, kind === 'quick' ? saves.quick : saves.manual);
  openDialog($(kind + '-dialog'), parent);
}

function showTavernReader(parent = null) {
  if (!tavernReader || waitingForReply || branchPending) return;
  const entries = window.getSignalVnArchive()?.entries;
  tavernReader.render(entries, parent ? currentFloor?.messageId : undefined);
  openDialog(tavernReader.dialog, parent);
  tavernReader.focus();
}

function showTavernArchive() {
  if (!tavernArchive || waitingForReply || branchPending || window.isSignalVnMessageBusy?.()) return;
  const index = window.getSignalVnArchive?.();
  if (!index?.chatId || !index.entries.length) {
    window.refreshSignalVnFloor?.();
    notice('当前聊天没有可播放的 AI 楼层。');
    return;
  }
  tavernArchive.render(index);
  tavernArchive.setError('');
  openDialog(tavernArchive.dialog);
}

function confirmTavernBranch(entry) {
  if (branchPending || currentDialog() !== tavernArchive.dialog) return;
  askConfirmation('确认从该时间线继续游戏吗？', () => enterTavernBranch(entry), tavernArchive.dialog);
}

async function enterTavernBranch({ chatId, messageId, text }) {
  if (branchPending) return;
  branchPending = true;
  tavernStarted = false;
  tavernArchive.setBusy(true);
  refreshSaveButtons();
  openDialog(tavernArchive.dialog);
  try {
    const { newChatId } = await window.branchSignalVnChat(chatId, messageId, text);
    if (window.getSignalVnChatId?.() !== newChatId) throw new Error('当前聊天已切换，请重新选择楼层。');
    const selected = readTavernFloor();
    if (selected?.messageId === messageId && installFloorStory(selected.text)) {
      showStory();
    } else {
      showTitle();
      waitForFirstTavernReply();
      notice('已进入新分支。该楼层没有可播放的演出文本。');
    }
  } catch (error) {
    const index = window.getSignalVnArchive?.();
    if (index) tavernArchive.render(index);
    tavernArchive.setError(error?.message || '无法创建聊天分支，请重试。');
  } finally {
    branchPending = false;
    tavernArchive.setBusy(false);
    refreshSaveButtons();
  }
}

async function selectSaveSlot(kind, index) {
  const entry = (kind === 'quick' ? saves.quick : saves.manual)[index];
  if (kind === 'save') {
    if (entry) askConfirmation('覆盖这个存档？', () => saveTo('manual', index), $('save-dialog'));
    else saveTo('manual', index);
  } else if (entry) {
    if (isFloorSave(entry.snapshot) && !floorStory) {
      const openingDialog = currentDialog();
      const loaded = await loadFloorStory();
      if (currentDialog() !== openingDialog) return;
      if (!loaded) {
        notice('暂时无法读取试玩文本，存档仍然保留');
        return;
      }
    }
    showStory(entry.snapshot, entry.playSeconds);
    notice(kind === 'quick' ? '已快速读档' : '已读档');
  }
}

function listsTo(element, entries) {
  element.replaceChildren(...entries.map(({ speaker: name, text }) => {
    const item = document.createElement('li');
    item.textContent = name ? name + '：' + text : text;
    return item;
  }));
}

function visibleHistory() {
  const read = revealed && isLastDialoguePage(activeStory[progress.id]);
  return readHistory(progress, activeStory).slice(0, read ? undefined : -1);
}

const floorGallery = inTavern ? createFloorGallery(tracks, sceneImage) : null;
const galleryScenes = floorGallery?.scenes ?? [
  ['background-lab', '设备室'],
  ['background-rooftop', '天台（白天）'],
  ['event-photo', '事件 CG'],
  ['background-rooftop-evening', '天台（黄昏）'],
  ['background-rooftop-night', '天台（夜间）'],
].map(([role, label]) => ({ label, src: media(role, images) }));
for (const { label, src } of galleryScenes) {
  if (!src) continue;
  const figure = document.createElement('figure');
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.alt = '';
  image.loading = 'lazy';
  image.src = src;
  const caption = document.createElement('figcaption');
  caption.textContent = label;
  figure.append(image, caption);
  $('gallery').append(figure);
}

mountNativeTitlePages();
initializeNativeConfigPages();
mountStoryPages({ channelPhone: !inTavern });
const refreshPhoneStatus = inTavern ? mountPhoneStatus(phoneDialog, readLatestTavernStatData) : null;
mountNativeTips();
const discovery = mountNativeDiscoveryPages();

buildAssetLibrary($('asset-library'), catalog);
const archive = initNativeArchivePages({
  onSlot: selectSaveSlot,
  describe(snapshot) {
    const graph = storyFor(snapshot);
    if (!graph) return { label: '试玩文本暂不可用', image: '' };
    const node = graph[createProgress(snapshot, graph).id];
    return {
      label: node.speaker ? node.speaker + '　' + node.text : node.text,
      image: sceneImage(node.scene),
    };
  },
  floorGallery: Boolean(floorGallery),
  tracks: floorGallery?.tracks ?? [
    { label: '标题音乐', src: titleSound },
    { label: 'BGM02NL', src: media('title-music', audioFormats) },
    { label: '标题设置', src: media('title-settings-music', audioFormats) },
    { label: '剧情音乐', src: media('scene-music', audioFormats) },
    { label: 'BGM09', src: tracks.get('bgm09') },
  ].filter(({ src }) => src),
  films: [...catalog.effects.values()].filter(({ video }) => video),
  onPlayback() {
    syncAudio();
    return music.volume;
  },
});
archive.catalogButton?.addEventListener('click', () => openDialog($('catalog-dialog'), libraryDialog));

useButton('new-game', fullscreenTavern ? continueTavernStory : startNewStory);
useButton('continue', () => fullscreenTavern ? showTavernArchive() : openDialog($('continue-dialog')));
useButton('title-reader', () => showTavernReader());
useButton('story-reader', () => showTavernReader($('system-dialog')));
const openingMediaDialog = $('opening-media-dialog');
const openingMedia = inTavern && usesHostedMedia() ? mountOpeningMediaDialog({
  dialog: openingMediaDialog,
  pack: openingMediaPack,
  cache: openingMediaCache,
  storage: () => localStorage,
  canOffer: () => fullscreenTavern && !mount.hasAttribute('data-vn-loading') && gameVisible && !title.hidden &&
    !currentDialog() && !tavernStarted && !waitingForReply,
  open: parent => openDialog(openingMediaDialog, parent),
  close: () => returnFromDialog(openingMediaDialog),
}) : null;
if (openingMedia) {
  $('title-opening-media').hidden = $('story-opening-media').hidden = false;
  useButton('title-opening-media', () => openingMedia.show());
  useButton('story-opening-media', () => openingMedia.show($('system-dialog')));
  addEventListener('signal-vn-ready', () => { void openingMedia.offer(); }, { once: true });
  addEventListener('pagehide', () => openingMedia.abort(), { once: true });
}
useButton('continue-load', () => showArchive('load'));
useButton('continue-quick', () => showArchive('quick'));
useButton('title-extra', () => openDialog(floorGallery ? libraryDialog : $('extra-menu-dialog')));
useButton('extra-library', () => openDialog(libraryDialog, $('extra-menu-dialog')));
useButton('extra-observer', () => {
  discovery.refresh(seen);
  openDialog($('observer-dialog'), $('extra-menu-dialog'));
});
useButton('extra-clearlist', () => {
  discovery.refresh(seen);
  openDialog($('clearlist-dialog'), $('extra-menu-dialog'));
});
useButton('extra-tips', () => openDialog($('tips-dialog'), currentDialog() === $('extra-menu-dialog') ? $('extra-menu-dialog') : null));
useButton('title-help', () => openDialog($('help-dialog')));
useButton('story-help', () => openDialog($('help-dialog'), $('system-dialog')));
function toggleFullscreen() {
  const change = document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.();
  change?.catch(() => notice('无法切换全屏'));
}
useButton('story-fullscreen', toggleFullscreen);
useButton('back-title', () => askConfirmation('要返回标题画面吗？', showTitle, $('system-dialog')));
useButton('confirm-yes', () => confirmAction?.());
$('confirm-no').dataset.sourcePressSound = 'cancel';
useButton('confirm-no', () => returnFromDialog($('confirm-dialog')));
useButton('advance', step);
useButton('system', () => openDialog($('system-dialog')));
useButton('load', () => showArchive('load'));
useButton('quick-load', () => showArchive('quick'));
useButton('save', () => showArchive('save'));
useButton('quick-save', () => saveTo('quick', 0));
useButton('history', () => {
  const list = $('history-list');
  listsTo(list, visibleHistory());
  for (const [index, item] of [...list.children].entries()) {
    const audio = activeStory[progress.trail[index]]?.voice?.audio;
    const source = audio && media(audio, audioFormats);
    if (source) addHistoryReplay(item, () => playHistoryReplay(source));
  }
  openDialog(historyDialog, currentDialog() === $('system-dialog') ? $('system-dialog') : null);
});
$('phone').dataset.sourcePressSound = 'none';
useButton('phone', () => {
  if (mode === 'skip' || mode === 'force-skip') {
    playSystemCue('error');
    return;
  }
  playSystemCue('confirm');
  if (refreshPhoneStatus) refreshPhoneStatus();
  else {
    const messages = visibleHistory().filter(({ speaker: name }) => name === '扬声器');
    $('phone-empty').hidden = messages.length > 0;
    listsTo($('phone-list'), messages);
  }
  openDialog(phoneDialog);
});
useButton('auto', () => setMode(mode === 'auto' ? '' : 'auto'));
$('skip').dataset.sourcePressSound = 'none';
useButton('skip', () => {
  playSystemCue(mode === 'skip' || canSkip(progress, seen, activeStory) ? 'confirm' : 'error');
  if (mode === 'skip') {
    setMode('');
  } else if (canSkip(progress, seen, activeStory)) {
    setMode('skip');
  } else {
    notice('到达未读台词或剧情选项');
  }
});
for (const id of ['title-settings', 'story-settings']) {
  useButton(id, () => openDialog(settingsDialog, id === 'story-settings' ? $('system-dialog') : null));
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    playSystemCue('cancel');
    returnFromDialog(dialog);
  });
  dialog.addEventListener('submit', event => {
    if (event.target.getAttribute('method') !== 'dialog') return;
    event.preventDefault();
    returnFromDialog(dialog);
  });
  dialog.addEventListener('close', refreshDialogState);
}
for (const id of ['music-volume', 'effect-volume', 'text-speed', 'reduced-motion']) {
  $(id).addEventListener('input', () => {
    settings.music = Number($('music-volume').value);
    settings.effects = Number($('effect-volume').value);
    settings.textSpeed = Number($('text-speed').value);
    settings.reduceMotion = $('reduced-motion').checked;
    write('settings', settings);
    refreshSettings();
    if (!storyScreen.hidden) {
      if (id === 'reduced-motion') {
        background.show(sceneImage(activeStory[progress.id].scene), { animate: !settings.reduceMotion && !reducedMotion.matches });
      }
      syncStage();
    }
  });
}
installInteractionAudio(document, { play: playSystemCue, unlock: unlockAudio });

const stageSurface = storyScreen.querySelector('.story-stage');
stageSurface.addEventListener('click', event => {
  if (!currentDialog() && !tavernReply?.contains(event.target) && !event.target.closest('button, input, select, dialog')) step();
});
stageSurface.addEventListener('auxclick', event => {
  if (waitingForReply || event.button !== 1 || currentDialog() || tavernReply?.contains(event.target)) return;
  event.preventDefault();
  $('phone').click();
});
stageSurface.addEventListener('wheel', event => {
  if (waitingForReply || event.ctrlKey || event.deltaY >= 0 || currentDialog() || tavernReply?.contains(event.target)) return;
  event.preventDefault();
  $('history').click();
}, { passive: false });
function requestDialogBack(dialog) {
  const scope = dialog.querySelector('.archive-viewer:not([hidden])') ?? dialog;
  const active = scope.contains(document.activeElement) ? document.activeElement : scope;
  const unhandled = active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  if (unhandled) dialog.requestClose();
}
document.addEventListener('contextmenu', event => {
  const dialog = currentDialog();
  if (dialog) {
    event.preventDefault();
    requestDialogBack(dialog);
  } else if (!waitingForReply && !storyScreen.hidden && stageSurface.contains(event.target) && !tavernReply?.contains(event.target)) {
    event.preventDefault();
    setDialogueHidden(!hudHidden);
  }
});

const storyKeys = {
  '1': 'system', F2: 'history', Insert: 'history', F3: 'auto', Delete: 'auto', F4: 'extra-tips',
  F8: 'quick-save', F11: 'story-fullscreen', e: 'skip', z: 'phone', c: 'phone',
};
let forceSkipKey;
let modeBeforeForce = '';
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || choiceTimer || storyScreen.hidden || currentDialog() ||
      event.altKey || event.metaKey || tavernReply?.contains(event.target)) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (waitingForReply && key !== 'Escape') return;
  if (key === 'q' || key === 'Control') {
    if (!forceSkipKey && !choiceTimer) {
      forceSkipKey = key;
      modeBeforeForce = mode;
      setMode('force-skip');
    }
    event.preventDefault();
    return;
  }
  if (event.ctrlKey) return;
  if (!choices.hidden && !tavernReply?.contains(choices) && !choices.contains(event.target) &&
      ['ArrowUp', 'ArrowDown', 'Tab'].includes(key)) {
    const options = [...choices.querySelectorAll('button:enabled')];
    options.at(key === 'ArrowUp' || event.shiftKey ? -1 : 0)?.focus();
    event.preventDefault();
    return;
  }
  const target = storyKeys[key];
  if (target && !event.repeat) {
    event.preventDefault();
    $(target).click();
  } else if ((key === 'Backspace' || key === 'x') && !event.repeat) {
    event.preventDefault();
    setDialogueHidden(!hudHidden);
  } else if (key === 'Escape' && !event.repeat) {
    event.preventDefault();
    askConfirmation('要返回标题画面吗？', showTitle, null);
  } else if (['Enter', ' '].includes(key)) {
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    if (event.target.closest('button, input, select')) return;
    event.preventDefault();
    advanceButton.click();
  }
});
function releaseForceSkip() {
  if (!forceSkipKey) return;
  forceSkipKey = null;
  if (mode === 'force-skip') setMode(modeBeforeForce);
}
document.addEventListener('keyup', event => {
  if (event.key.toLowerCase() === forceSkipKey?.toLowerCase()) releaseForceSkip();
});
window.addEventListener('blur', releaseForceSkip);

function sendControllerInput(key, type) {
  const dialog = currentDialog();
  const preview = dialog?.querySelector('.archive-viewer:not([hidden])');
  const scope = preview || dialog || (!title.hidden ? (tavernReply ? title : title.querySelector('.title-menu')) : storyScreen);
  const targets = [...scope.querySelectorAll('button:enabled, input:enabled, select:enabled, textarea:enabled, .tavern-phone #phone-list, #reader-lines')]
    .filter(control => control.getClientRects().length && !control.closest('[inert]'));
  setSourceInput(document, 'gamepad');
  const control = targets.includes(document.activeElement) ? document.activeElement : null;
  if (type === 'keyup') {
    (control || scope).dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    return;
  }
  if (key === 'Backspace' && dialog) {
    requestDialogBack(dialog);
    return;
  }
  const handled = !(control || scope).dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
  if (handled) return;
  if (key === 'Enter') {
    if (control?.matches('button, input[type="checkbox"]')) control.click();
    else if (!control && (dialog || !title.hidden)) targets[0]?.focus();
    return;
  }
  if (!key.startsWith('Arrow')) return;
  if (control?.type === 'range') {
    if (key === 'ArrowRight' || key === 'ArrowUp') control.stepUp();
    else control.stepDown();
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if ((control?.id === 'phone-list' || control?.id === 'reader-lines') && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const previous = control.scrollTop;
    control.scrollTop += (key === 'ArrowUp' ? -1 : 1) * control.clientHeight * .7;
    if (control.scrollTop !== previous) return;
  }
  const direction = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1;
  const index = targets.indexOf(control);
  if (targets.length) targets[(Math.max(index, 0) + (index < 0 ? 0 : direction) + targets.length) % targets.length].focus();
}
installSourceGamepad(sendControllerInput);

refreshSaveButtons();
refreshSettings();

if (inTavern) {
  const status = createTavernStatusHud();
  $('stage').after(status.element);

  function refreshTavernStatus() {
    status.update(readTavernState(currentFloor?.messageId)?.stat_data);
    if (phoneDialog.open) refreshPhoneStatus();
  }

  if (fullscreenTavern) {
    let displayedFloor = undefined;
    let replyChatId = window.getSignalVnChatId?.();
    function syncReplyWaiting(busy) {
      waitingForReply = busy;
      tavernReply?.setPending(busy);
      for (const id of ['advance', 'system', 'auto', 'skip', 'phone', 'title-reader', 'story-reader']) $(id).disabled = busy;
      refreshSaveButtons();
      if (tavernStarted && !storyScreen.hidden) {
        const node = activeStory[progress.id];
        const canReply = canReplyTo(node) && revealed && isLastDialoguePage(node);
        if (busy) tavernReply?.show({ hasOptions: canReply && !choices.hidden });
        else if (!canReply) tavernReply?.hide();
      }
      if (!busy) refitDialoguePage();
      scheduleMode();
    }
    function refreshFullscreen(event) {
      const next = readTavernFloor();
      const nextChatId = window.getSignalVnChatId?.();
      const sameChat = replyChatId === nextChatId;
      if (!sameChat) {
        replyChatId = nextChatId;
        tavernReply?.resetDraft();
        if (!branchPending) showTitle();
      }
      if (event?.detail?.reset || displayedFloor === undefined ||
          displayedFloor?.messageId !== next?.messageId || displayedFloor?.text !== next?.text) {
        const previousNode = sameChat && !event?.detail?.reset && !storyScreen.hidden &&
          activeStory === floorStory && next?.messageId > displayedFloor?.messageId
          ? activeStory[progress.id] : undefined;
        const elapsed = previousNode ? priorPlaySeconds + (performance.now() - resumedAt) / 1000 : 0;
        currentFloor = displayedFloor = next;
        storageKey = floorStorageKey(next);
        seen.clear();
        const savedSeen = read('seen', []);
        if (Array.isArray(savedSeen)) savedSeen.forEach(id => seen.add(id));
        saves = createSaveSlots(read('saveArchive', null), read('save', null), read('quickSave', null));
        floorStory = null;
        installFloorStory(next?.text, previousNode);
        if (tavernStarted && !branchPending) {
          if (floorStory) {
            const keepDialog = phoneDialog.open || tavernReader?.dialog.open;
            showStory(null, elapsed, { keepDialog, keepStage: Boolean(previousNode) });
          } else waitForFirstTavernReply();
        }
      }
      refreshSaveButtons();
      refreshTavernStatus();
    }

    syncReplyWaiting(window.isSignalVnMessageBusy?.() === true);
    addEventListener('signal-vn-submit-state', event => syncReplyWaiting(event.detail?.busy === true));
    addEventListener('signal-vn-floor-change', refreshFullscreen);
    addEventListener('signal-vn-open-title', showTitle);
    addEventListener('signal-vn-visibility', event => {
      gameVisible = event.detail?.visible !== false;
      if (!gameVisible) {
        stopHistoryReplay();
        archive.stopPlayback();
        for (const sound of systemSounds.values()) sound.pause();
      }
      stageTextSpeech?.pause(!gameVisible || Boolean(currentDialog()));
      if (!storyScreen.hidden) syncStage();
      syncAudio();
      if (gameVisible) refitDialoguePage();
      scheduleMode();
    });
    refreshFullscreen();
  } else {
    const inlineRouteWorldbook = createRouteWorldbookSync();
    function syncInlineRouteWorldbook() {
      if (!currentFloor?.text || typeof getChatMessages !== 'function') return;
      try {
        if (typeof getLastMessageId === 'function') {
          const last = getLastMessageId();
          if (!Number.isSafeInteger(last) || last < 0) return;
          for (let end = last; end >= 0; end -= 50) {
            const start = Math.max(0, end - 49);
            const range = start === end ? end : `${start}-${end}`;
            const latest = findPlayableTavernFloor(getChatMessages(range, { role: 'assistant' }));
            if (latest) {
              if (latest.messageId === currentFloor.messageId) void inlineRouteWorldbook.sync(latest);
              return;
            }
          }
          return;
        }
        const row = getChatMessages(currentFloor.messageId)?.[0];
        if (row && compileFloorScript(currentFloor.text, floorPlaybackOptions).graph['floor-1']) {
          void inlineRouteWorldbook.sync({ messageId: currentFloor.messageId, text: currentFloor.text, message: row.message });
        }
      } catch {
        // Ignore transient host chat transitions.
      }
    }
    function syncInlineFloorState() {
      currentFloor = readTavernFloor() ?? currentFloor;
      refreshTavernStatus();
      syncInlineRouteWorldbook();
    }
    if (typeof eventOn === 'function') {
      const subscribe = (name, callback) => {
        if (!name) return;
        const subscription = eventOn(name, callback);
        if (subscription?.stop) addEventListener('pagehide', () => subscription.stop(), { once: true });
      };
      const events = globalThis.tavern_events ?? {};
      for (const event of [events.MESSAGE_UPDATED, events.MESSAGE_SWIPED, events.MESSAGE_RECEIVED,
        events.MESSAGE_SENT, events.USER_MESSAGE_RENDERED, events.CHARACTER_MESSAGE_RENDERED,
        events.MESSAGE_EDITED, events.MESSAGE_DELETED, events.GENERATION_ENDED, events.CHAT_CHANGED]) {
        subscribe(event, syncInlineFloorState);
      }
      let mvuTimer;
      function refreshAfterMvuUpdate() {
        syncInlineFloorState();
        clearTimeout(mvuTimer);
        mvuTimer = setTimeout(syncInlineFloorState, 150);
      }
      function attachMvuStatus() {
        const events = globalThis.Mvu?.events;
        subscribe(events?.VARIABLE_INITIALIZED, refreshAfterMvuUpdate);
        subscribe(events?.VARIABLE_UPDATE_ENDED, refreshAfterMvuUpdate);
        syncInlineFloorState();
      }
      if (globalThis.Mvu) attachMvuStatus();
      else if (typeof waitGlobalInitialized === 'function') {
        Promise.resolve(waitGlobalInitialized('Mvu')).then(attachMvuStatus, () => {});
      }
      addEventListener('pagehide', () => {
        clearTimeout(mvuTimer);
        inlineRouteWorldbook.dispose();
      }, { once: true });
    }
    syncInlineFloorState();
    if (await loadFloorStory()) showStory();
  }
}
