const MIDI_TO_HZ = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// Original cosmic minimalist organ progression (Am9 -> Fmaj7#11 -> C/E -> G6sus4)
const PROGRESSION = [
  {
    bass: 33, // A1
    pad: [45, 52, 59, 60, 64], // A2 E3 B3 C4 E4
    arp: [64, 69, 71, 72, 76, 72, 71, 69],
  },
  {
    bass: 29, // F1
    pad: [41, 48, 55, 57, 64], // F2 C3 G3 A3 E4
    arp: [64, 67, 69, 72, 76, 72, 69, 67],
  },
  {
    bass: 40, // E2
    pad: [48, 55, 59, 64, 67], // C3 G3 B3 E4 G4
    arp: [64, 67, 71, 72, 79, 72, 71, 67],
  },
  {
    bass: 31, // G1
    pad: [43, 50, 57, 59, 62], // G2 D3 A3 B3 D4
    arp: [62, 67, 69, 71, 74, 71, 69, 67],
  },
];

const STEP_SEC = 0.44;
const STEPS_PER_CHORD = 16;
const LOOKAHEAD_SEC = 0.18;
const SCHEDULER_INTERVAL_MS = 60;

function createImpulseResponse(audioCtx, seconds = 3.8, decay = 2.5) {
  const rate = audioCtx.sampleRate;
  const length = Math.floor(rate * seconds);
  const impulse = audioCtx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay) * Math.min(1, i / (rate * 0.04));
      const white = Math.random() * 2 - 1;
      prev = prev * 0.62 + white * 0.38;
      data[i] = prev * env;
    }
  }
  return impulse;
}

/**
 * Procedural Web Audio API space-organ synthesizer ("Full Swell" arrangement).
 * Zero external audio assets; starts cleanly on user gesture.
 */
export function createAmbientBgm({ volume = 0.5 } = {}) {
  let ctx = null;
  let masterGain = null;
  let dryBus = null;
  let wetBus = null;
  let padFilter = null;
  let lfo = null;

  let active = false;
  let pendingStart = null;
  let cancelledBeforeStart = false;
  let masterVolume = volume;
  let stepIndex = 0;
  let nextStepTime = 0;
  let schedulerId = null;
  let padVoices = [];

  function ensureAudioGraph() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    ctx = new AudioCtx();

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.02, ctx.currentTime);
    compressor.release.setValueAtTime(0.3, ctx.currentTime);

    dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.68, ctx.currentTime);

    wetBus = ctx.createGain();
    wetBus.gain.setValueAtTime(0.58, ctx.currentTime);

    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponse(ctx, 3.8, 2.5);

    const delayL = ctx.createDelay(1.0);
    const delayR = ctx.createDelay(1.0);
    delayL.delayTime.setValueAtTime(STEP_SEC * 1.5, ctx.currentTime);
    delayR.delayTime.setValueAtTime(STEP_SEC * 2.0, ctx.currentTime);

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.setValueAtTime(0.28, ctx.currentTime);
    fbR.gain.setValueAtTime(0.26, ctx.currentTime);

    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.setValueAtTime(1400, ctx.currentTime);

    const merger = ctx.createChannelMerger(2);
    delayL.connect(fbL);
    fbL.connect(delayR);
    delayR.connect(fbR);
    fbR.connect(delayFilter);
    delayFilter.connect(delayL);

    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);

    wetBus.connect(convolver);
    wetBus.connect(delayL);
    convolver.connect(masterGain);
    merger.connect(masterGain);
    dryBus.connect(masterGain);

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(880, ctx.currentTime);
    padFilter.Q.setValueAtTime(0.9, ctx.currentTime);

    lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.frequency.setValueAtTime(0.055, ctx.currentTime);
    lfoDepth.gain.setValueAtTime(220, ctx.currentTime);
    lfo.connect(lfoDepth);
    lfoDepth.connect(padFilter.frequency);
    lfo.start();

    padFilter.connect(dryBus);
    padFilter.connect(wetBus);

    return true;
  }

  function releasePadVoices(atTime, fadeSec = 2.4) {
    const releasing = padVoices;
    padVoices = [];
    for (const voice of releasing) {
      try {
        voice.gain.gain.cancelScheduledValues(atTime);
        voice.gain.gain.setValueAtTime(Math.max(voice.gain.gain.value, 0.0001), atTime);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, atTime + fadeSec);
        voice.oscs.forEach((osc) => osc.stop(atTime + fadeSec + 0.1));
      } catch (_) {
        // Oscillator may already be stopped if playback toggled rapidly
      }
    }
  }

  function scheduleChordPad(chord, atTime) {
    releasePadVoices(atTime, 2.4);

    const bassGain = ctx.createGain();
    bassGain.gain.setValueAtTime(0.0001, atTime);
    bassGain.gain.linearRampToValueAtTime(0.24, atTime + 1.4);

    const bassSub = ctx.createOscillator();
    bassSub.type = 'triangle';
    bassSub.frequency.setValueAtTime(MIDI_TO_HZ(chord.bass), atTime);

    const bassOct = ctx.createOscillator();
    bassOct.type = 'sawtooth';
    bassOct.frequency.setValueAtTime(MIDI_TO_HZ(chord.bass + 12), atTime);

    const bassOctGain = ctx.createGain();
    bassOctGain.gain.setValueAtTime(0.28, atTime);

    bassSub.connect(bassGain);
    bassOct.connect(bassOctGain);
    bassOctGain.connect(bassGain);
    bassGain.connect(padFilter);

    bassSub.start(atTime);
    bassOct.start(atTime);
    padVoices.push({ gain: bassGain, oscs: [bassSub, bassOct] });

    chord.pad.forEach((midi, idx) => {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, atTime);
      gain.gain.linearRampToValueAtTime(0.072, atTime + 1.7);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime((idx - 2) * 0.22, atTime);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(MIDI_TO_HZ(midi), atTime);
      osc1.detune.setValueAtTime(-5.5, atTime);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(MIDI_TO_HZ(midi), atTime);
      osc2.detune.setValueAtTime(5.5, atTime);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(pan);
      pan.connect(padFilter);

      osc1.start(atTime);
      osc2.start(atTime);
      padVoices.push({ gain, oscs: [osc1, osc2] });
    });
  }

  function scheduleArpNote(midi, velocity, step, atTime) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, atTime);
    gain.gain.linearRampToValueAtTime(velocity, atTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 1.45);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2500, atTime);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.sin(step * 0.45) * 0.35, atTime);

    const fundamental = ctx.createOscillator();
    fundamental.type = 'sine';
    fundamental.frequency.setValueAtTime(MIDI_TO_HZ(midi), atTime);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(MIDI_TO_HZ(midi + 12), atTime);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.16, atTime);

    fundamental.connect(filter);
    overtone.connect(overGain);
    overGain.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(dryBus);
    pan.connect(wetBus);

    fundamental.start(atTime);
    overtone.start(atTime);
    fundamental.stop(atTime + 1.55);
    overtone.stop(atTime + 1.55);
  }

  function scheduleStep(step, atTime) {
    const chordIdx = Math.floor(step / STEPS_PER_CHORD) % PROGRESSION.length;
    const stepInChord = step % STEPS_PER_CHORD;
    const chord = PROGRESSION[chordIdx];

    if (stepInChord === 0) {
      scheduleChordPad(chord, atTime);
    }

    const arpNote = chord.arp[stepInChord % chord.arp.length];
    const accent = stepInChord % 4 === 0 ? 1.15 : 0.82;
    scheduleArpNote(arpNote, 0.075 * accent, step, atTime);

    if (stepInChord % 8 === 0) {
      scheduleArpNote(arpNote + 12, 0.032, step, atTime);
    }
  }

  function runScheduler() {
    if (!active || !ctx) return;
    while (nextStepTime < ctx.currentTime + LOOKAHEAD_SEC) {
      scheduleStep(stepIndex, nextStepTime);
      stepIndex += 1;
      nextStepTime += STEP_SEC;
    }
  }

  async function start() {
    if (active) return true;
    cancelledBeforeStart = false;
    if (pendingStart) return pendingStart;

    pendingStart = (async () => {
      if (!ensureAudioGraph()) return false;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch (_) {
          return false;
        }
      }
      if (cancelledBeforeStart || ctx.state !== 'running') {
        return false;
      }
      if (active) return true;

      active = true;
      stepIndex = 0;
      const now = ctx.currentTime;
      nextStepTime = now + 0.05;

      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(masterGain.gain.value, 0.0001), now);
      masterGain.gain.linearRampToValueAtTime(Math.max(masterVolume, 0.0001), now + 1.0);

      runScheduler();
      clearInterval(schedulerId);
      schedulerId = setInterval(runScheduler, SCHEDULER_INTERVAL_MS);
      return true;
    })();

    try {
      return await pendingStart;
    } finally {
      pendingStart = null;
    }
  }

  function stop() {
    cancelledBeforeStart = true;
    if (!active) return;
    active = false;
    clearInterval(schedulerId);
    schedulerId = null;

    if (ctx && masterGain) {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(masterGain.gain.value, 0.0001), now);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      releasePadVoices(now, 1.4);
    }
  }

  async function toggle() {
    if (active) {
      stop();
      return false;
    }
    return start();
  }

  function setVolume(nextVol) {
    masterVolume = Math.max(0, Math.min(1, nextVol));
    if (ctx && masterGain && active) {
      masterGain.gain.setTargetAtTime(Math.max(masterVolume, 0.0001), ctx.currentTime, 0.06);
    }
  }

  function dispose() {
    stop();
    if (lfo) {
      try {
        lfo.stop();
      } catch (_) {}
      lfo = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    start,
    stop,
    toggle,
    setVolume,
    dispose,
    isPlaying: () => active,
  };
}
