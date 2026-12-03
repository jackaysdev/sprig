/** An optional soft tick when a to do is checked off. Off unless turned on in account; remembered per device. */
const KEY = "sprig-sound";

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function setSoundOn(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    // Private browsing can block storage; the setting just won't stick.
  }
}

let context: AudioContext | null = null;

/** A short, soft wooden tick: two quick sine blips with a fast fade. */
export function tick() {
  if (!soundOn()) return;
  try {
    context ??= new AudioContext();
    const now = context.currentTime;
    for (const [freq, at, level] of [[880, 0, 0.09], [1320, 0.045, 0.06]] as const) {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + at);
      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(level, now + at + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.12);
      osc.connect(gain).connect(context.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.13);
    }
  } catch {
    // No audio available; stay quiet.
  }
}
