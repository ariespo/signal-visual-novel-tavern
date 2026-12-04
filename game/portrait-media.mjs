import { assetUrl, usesHostedMedia } from './asset-url.mjs';
import { fetchMedia } from './media-access.mjs';

export function portraitMediaOptions(portraitSupply, detailSupply) {
  return {
    detailAvailable: detailSupply.available === true,
    tightDetailAvailable: detailSupply.tight === true,
    motionDetailAvailable: detailSupply.motion === true,
    sharpMotionAvailable: usesHostedMedia() || detailSupply.sharpMotion === true,
    loadPerformance: portraitSupply.available || detailSupply.available ? async (character, variant, expression, action, detail) => {
      if (!(detail ? detailSupply.available : portraitSupply.available)) return null;
      const query = new URLSearchParams({ character, variant, expression, action });
      if (detail) query.set('detail', detail);
      const response = await fetchMedia(assetUrl('/portrait-performance?' + query), { signal: AbortSignal.timeout(120_000) });
      if (response.status === 400) return null;
      if (!response.ok) throw new Error('Portrait performance unavailable');
      return response.json();
    } : undefined,
  };
}
