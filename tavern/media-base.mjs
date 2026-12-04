import { hostedTavernMediaBase } from '../game/asset-url.mjs';

export const defaultTavernMediaBase = 'http://127.0.0.1:47842/';
const editorMediaBase = 'http://127.0.0.1:47843/';
const publishedMediaBase = import.meta.url.startsWith('https:') ? hostedTavernMediaBase : null;

export async function resolveTavernMediaBase(configured, request = fetch, hosted = publishedMediaBase) {
  if (configured !== defaultTavernMediaBase) return configured;
  if (hosted) return hosted;

  async function supportsEditor(base) {
    try {
      const response = await request(new URL('portrait-framing.json', base), {
        method: 'HEAD', signal: AbortSignal.timeout(1200),
      });
      return response.ok && response.headers.get('content-type')?.startsWith('application/json');
    } catch {
      return false;
    }
  }

  const [standard, alternate] = await Promise.all([
    supportsEditor(defaultTavernMediaBase), supportsEditor(editorMediaBase),
  ]);
  return !standard && alternate ? editorMediaBase : configured;
}
