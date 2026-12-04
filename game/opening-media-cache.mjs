const cacheName = 'signal-vn-opening-media';
const downloadConcurrency = 3;

function defaultCacheStorage() {
  try {
    return globalThis.caches;
  } catch {
    // Storage access can be blocked in the host iframe.
  }
}

function countFiles(entries, saved = new Set(), available = true) {
  const status = { available, cachedCount: 0, totalCount: entries.length, cachedBytes: 0, totalBytes: 0 };
  for (const { url, bytes } of entries) {
    status.totalBytes += bytes;
    if (saved.has(url)) {
      status.cachedCount++;
      status.cachedBytes += bytes;
    }
  }
  return status;
}

async function savedUrls(cache) {
  return new Set((await cache.keys()).map(({ url }) => url));
}

async function fetchFile(fetchImpl, { url, bytes }, signal) {
  let requestSignal = signal;
  if (AbortSignal.any && AbortSignal.timeout) {
    const timeout = AbortSignal.timeout(30_000);
    requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  }
  const response = await fetchImpl(url, { mode: 'cors', credentials: 'omit', signal: requestSignal });
  if (response.status !== 200) throw new Error(`素材站返回 HTTP ${response.status}`);
  // HTTP Content-Length can describe compressed bytes. The manifest counts the complete decoded file.
  const file = await response.blob();
  if (file.size !== bytes) throw new Error('素材文件下载不完整');
  return new Response(file);
}

export function createOpeningMediaCache({ cacheStorage = defaultCacheStorage(), fetchImpl = globalThis.fetch } = {}) {
  return {
    async inspect(entries) {
      try {
        if (cacheStorage) {
          const saved = await cacheStorage.has(cacheName) ? await savedUrls(await cacheStorage.open(cacheName)) : undefined;
          return countFiles(entries, saved);
        }
      } catch {
        // The player can still use the online media when storage is unavailable.
      }
      return countFiles(entries, undefined, false);
    },

    async download(entries, { signal, onProgress } = {}) {
      signal?.throwIfAborted();
      let cache;
      let saved;
      try {
        if (!cacheStorage) throw new Error('Cache Storage unavailable');
        cache = await cacheStorage.open(cacheName);
        saved = await savedUrls(cache);
      } catch (cause) {
        throw new Error('此浏览器无法使用本地素材存储', { cause });
      }
      const missing = entries.filter(({ url }) => !saved.has(url));
      const status = countFiles(entries, saved);
      const failures = [];
      let next = 0;
      onProgress?.({ ...status });

      async function downloadNext() {
        while (!signal?.aborted && next < missing.length) {
          const entry = missing[next++];
          try {
            const file = await fetchFile(fetchImpl, entry, signal);
            signal?.throwIfAborted();
            await cache.put(entry.url, file);
          } catch (error) {
            failures.push(error);
            continue;
          }
          status.cachedCount++;
          status.cachedBytes += entry.bytes;
          onProgress?.({ ...status });
        }
      }

      await Promise.all(Array.from({ length: Math.min(downloadConcurrency, missing.length) }, downloadNext));
      signal?.throwIfAborted();
      if (failures.length) {
        const detail = failures.some(error => error?.name === 'QuotaExceededError')
          ? '浏览器可用存储空间不足'
          : failures[0]?.message;
        throw new AggregateError(failures, `有 ${failures.length} 个素材下载失败${detail ? `（${detail}）` : ''}`);
      }
      return status;
    },

    async match(url) {
      try {
        return await cacheStorage?.match(String(url), { cacheName });
      } catch {
        return undefined;
      }
    },

    async clear() {
      try {
        return await cacheStorage?.delete(cacheName) ?? false;
      } catch {
        return false;
      }
    },
  };
}

export const openingMediaCache = createOpeningMediaCache();
