/** Called only from the sound button. Slow swells over a sustained open fifth,
    generated locally so the file build needs no samples or network access. */
export function startAmbience() {
  const context = new AudioContext();
  const master = context.createGain();
  master.connect(context.destination);
  const now = context.currentTime;
  master.gain.setValueAtTime(0, now);
  master.gain.linearRampToValueAtTime(0.035, now + 1.8);

  for (const [i, frequency] of [110, 165, 220.2, 329.6, 494].entries()) {
    const voice = context.createOscillator();
    voice.frequency.value = frequency;
    const volume = context.createGain();
    volume.gain.value = 0.6 / (1 + i);
    const swell = context.createOscillator();
    swell.frequency.value = 0.036 + i * 0.013;
    const depth = context.createGain();
    depth.gain.value = volume.gain.value * 0.8;
    swell.connect(depth).connect(volume.gain);
    voice.connect(volume).connect(master);
    voice.start();
    swell.start();
  }
  return {
    ready: context.resume(),
    stop() {
      const time = context.currentTime;
      const level = master.gain.value;
      master.gain.cancelScheduledValues(time);
      master.gain.setValueAtTime(level, time);
      master.gain.setTargetAtTime(0, time, 0.035);
      setTimeout(() => void context.close(), 200);
    },
  };
}
