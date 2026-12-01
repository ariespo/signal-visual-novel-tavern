let base = null;

export function setMediaBase(value) {
  if (!value) return;
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('媒体地址须使用 HTTPS 或本机 HTTP');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  base = url;
}

export function assetUrl(path) {
  if (!base) return 'data:,';
  return new URL(path.slice(1), base).href;
}

export function hasMediaBase() {
  return base !== null;
}
