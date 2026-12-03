export function playPaymentConfirmedChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 clean confirmation fifth
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.13);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.13);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.13 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.13 + 0.34);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + idx * 0.13);
      osc.stop(now + idx * 0.13 + 0.36);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 1000);
  } catch {
    // Browser audio autoplay restriction or unsupported environment
  }
}

export function notifyBrowserPaymentConfirmed(title: string, body: string): void {
  try {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch {
    // Ignore unsupported Notification contexts
  }
}
