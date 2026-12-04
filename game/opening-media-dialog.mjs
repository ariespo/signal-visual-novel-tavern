const megabytes = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const size = bytes => `${megabytes.format(bytes / 1_000_000)} MB`;

export function mountOpeningMediaDialog({ dialog, pack, cache, storage, canOffer, open, close }) {
  const part = name => dialog.querySelector('#opening-media-' + name);
  const text = part('status');
  const progress = part('progress');
  const download = part('download');
  const pause = part('pause');
  const clear = part('clear');
  const back = part('close');
  const promptKey = 'signal-visual-novel/media-offer/' + pack.id;
  let offered = false;
  let suggested = false;
  let state;
  let statusMessage = '';
  let downloading;
  let clearing = false;

  function render() {
    const available = state?.available;
    const complete = available && state.cachedCount === state.totalCount;
    const busy = Boolean(downloading || clearing);
    const amounts = state && `${size(state.cachedBytes)} / ${size(state.totalBytes)}`;
    download.hidden = Boolean(complete || downloading);
    download.disabled = !available || busy || Boolean(complete);
    download.textContent = state?.cachedCount ? '继续下载' : '下载开场素材';
    pause.hidden = !downloading;
    pause.disabled = downloading?.signal.aborted ?? false;
    clear.hidden = busy || !state?.cachedCount;
    back.textContent = downloading ? '边下载边玩' : suggested && !complete ? '继续在线游玩' : '返回';
    progress.hidden = !available;
    progress.max = state?.totalBytes || 1;
    progress.value = state?.cachedBytes ?? 0;
    if (!state) text.textContent = '正在检查本地素材…';
    else if (!available) text.textContent = '当前浏览器无法使用本地素材缓存，可以继续在线游玩。';
    else if (clearing) text.textContent = '正在清除本地素材…';
    else if (downloading) text.textContent = `正在下载 ${amounts}（${state.cachedCount}/${state.totalCount} 个文件）`;
    else if (statusMessage) text.textContent = statusMessage;
    else if (complete) text.textContent = `已下载 ${size(state.totalBytes)}，开场会优先使用本地素材。`;
    else if (state.cachedCount) text.textContent = `已下载 ${amounts}，可以接着下载。`;
    else text.textContent = `下载大小约 ${size(state.totalBytes)}。素材将保存在当前浏览器中。`;
  }

  async function inspect() {
    const current = await cache.inspect(pack.entries);
    if (!downloading && !clearing) {
      state = current;
      render();
    }
    return current;
  }

  async function startDownload() {
    if (!state?.available || downloading || clearing) return;
    downloading = new AbortController();
    statusMessage = '';
    render();
    try {
      state = await cache.download(pack.entries, {
        signal: downloading.signal,
        onProgress(next) {
          state = next;
          render();
        },
      });
    } catch (error) {
      statusMessage = downloading.signal.aborted ? '已暂停，已完成的文件会保留。'
        : `${error.message || '素材下载失败'}，可以重试或继续在线游玩。`;
      state = await cache.inspect(pack.entries);
    } finally {
      downloading = null;
      render();
    }
  }

  download.addEventListener('click', startDownload);
  pause.addEventListener('click', () => {
    downloading?.abort();
    render();
  });
  clear.addEventListener('click', async () => {
    if (downloading || clearing) return;
    clearing = true;
    render();
    const removed = await cache.clear();
    state = await cache.inspect(pack.entries);
    statusMessage = removed || !state.cachedCount ? '' : '清除素材失败，请稍后再试。';
    clearing = false;
    render();
  });
  back.addEventListener('click', close);
  render();

  return {
    async offer() {
      if (offered || !canOffer() || dialog.open) return;
      try {
        if (storage().getItem(promptKey)) return;
      } catch { /* The prompt still works when preferences cannot be saved. */ }
      const current = await inspect();
      if (offered || !canOffer() || dialog.open || !current.available || current.cachedCount === current.totalCount) return;
      offered = suggested = true;
      try { storage().setItem(promptKey, 'seen'); } catch { /* Show once in this page. */ }
      render();
      open();
    },
    async show(parent) {
      suggested = false;
      render();
      open(parent);
      if (!downloading && !clearing) await inspect();
    },
    abort() { downloading?.abort(); },
  };
}
