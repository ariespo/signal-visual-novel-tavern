const release = 'v0.7.29';
const mode = new URL(import.meta.url).searchParams.get('mode');
const entry = mode === 'floor' ? 'tavern-entry.mjs' : 'tavern/fullscreen.mjs';

await import(`https://cdn.jsdelivr.net/gh/ariespo/signal-visual-novel-tavern@${release}/${entry}`);
