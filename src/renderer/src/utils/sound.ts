let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/**
 * Plays a soft, pleasant harmonic chime using the Web Audio API (no bundled audio files).
 * - 'item': gentle two-note C5 -> E5 chime
 * - 'playlist': warm three-note C5 -> E5 -> G5 chord arpeggio
 */
export function playCompletionChime(kind: 'item' | 'playlist' = 'item'): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = kind === 'playlist' ? [523.25, 659.25, 783.99] : [523.25, 659.25];
    const spacing = 0.11;
    const duration = 0.36;

    notes.forEach((freq, idx) => {
      const start = now + idx * spacing;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.075, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    });
  } catch {
    // Ignore audio context errors on restricted environments
  }
}
