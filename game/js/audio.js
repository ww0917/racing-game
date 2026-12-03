// Ember Circuit: sound. Everything is synthesised with WebAudio — no audio
// files. An engine hum whose pitch follows speed, a filtered-noise skid, and
// short beeps for the countdown and the finish. Created on the first user
// gesture, so it never fights the browser's autoplay rules.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let skidSource = null;
  let skidGain = null;
  let skidFilter = null;
  let master = null;
  let enabled = true;

  /** Build the graph on the first gesture; safe to call more than once. */
  function ensure() {
    if (ctx !== null) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioContext();
    } catch {
      return false;
    }
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    // Engine: two detuned sawtooths through a low-pass, pitch follows speed.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineOsc2.start();

    // Skid: a looped noise buffer through a band-pass, gain follows drift.
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    skidSource = ctx.createBufferSource();
    skidSource.buffer = buffer;
    skidSource.loop = true;
    skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1100;
    skidFilter.Q.value = 1.2;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSource.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(master);
    skidSource.start();
    return true;
  }

  /** Short tone: frequency, seconds, volume, and an optional delay. */
  function beep(freq, seconds, volume, delay = 0) {
    if (ctx === null || !enabled) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + seconds + 0.05);
  }

  return {
    ensure,
    get enabled() {
      return enabled;
    },
    toggle() {
      enabled = !enabled;
      if (master !== null) master.gain.value = enabled ? 0.5 : 0;
      return enabled;
    },
    /** Engine and skid follow the player's car every frame. */
    update(speed, topSpeed, throttle, drifting) {
      if (ctx === null || !enabled) return;
      const ratio = Math.max(0, Math.min(1, speed / topSpeed));
      const freq = 55 + ratio * 165;
      engineOsc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.05);
      engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, ctx.currentTime, 0.05);
      engineGain.gain.setTargetAtTime(0.05 + throttle * 0.06 + ratio * 0.05, ctx.currentTime, 0.08);
      skidGain.gain.setTargetAtTime(drifting ? 0.14 : 0, ctx.currentTime, 0.05);
    },
    countdown(final) {
      beep(final ? 1320 : 880, final ? 0.5 : 0.22, 0.25);
    },
    lap() {
      beep(660, 0.12, 0.2);
      beep(990, 0.18, 0.2, 0.12);
    },
    finish() {
      [523, 659, 784, 1047].forEach((freq, i) => beep(freq, 0.28, 0.22, i * 0.13));
    },
  };
}
