function createOrchestra(audio) {
  let noise;
  let mix;
  let roomSend;
  let stringsWave;
  let brassWave;

  function voice({
    time, duration, hz, endHz = hz, level, attack = 0.008, sustain = 0,
    type = 'sine', wave, detune = 0, output = mix,
  }) {
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    if (wave) oscillator.setPeriodicWave(wave);
    else oscillator.type = type;
    oscillator.detune.value = detune;
    oscillator.frequency.setValueAtTime(hz, time);
    oscillator.frequency.exponentialRampToValueAtTime(endHz, time + duration);
    const gain = envelope.gain;
    gain.setValueAtTime(0.0001, time);
    gain.exponentialRampToValueAtTime(level, time + attack);
    if (sustain) {
      gain.exponentialRampToValueAtTime(level * 0.55, time + attack + sustain);
    }
    gain.exponentialRampToValueAtTime(0.0001, time + duration);
    oscillator.connect(envelope).connect(output);
    oscillator.start(time);
    oscillator.stop(time + duration);
  }

  function percussion(time, duration, startHz, endHz, level, attack) {
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const envelope = audio.createGain();
    source.buffer = noise;
    filter.type = 'bandpass';
    filter.Q.value = 0.65;
    filter.frequency.setValueAtTime(startHz, time);
    filter.frequency.exponentialRampToValueAtTime(endHz, time + duration);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(level, time + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter).connect(envelope).connect(mix);
    envelope.connect(roomSend);
    source.start(time);
    source.stop(time + duration);
  }

  function timpani(time, hz, level, duration) {
    voice({ time, duration, hz, endHz: hz * 0.93, level, attack: 0.004 });
    voice({
      time, duration: duration * 0.58, hz: hz * 1.53, endHz: hz * 1.49,
      level: level * 0.39, attack: 0.003, output: roomSend,
    });
  }

  function harp(time, hz, level) {
    voice({ time, duration: 0.31, hz, level, type: 'triangle', output: roomSend, attack: 0.003 });
    voice({ time, duration: 0.13, hz: hz * 2, level: level * 0.29, output: roomSend, attack: 0.003 });
  }

  function bell(time, hz, level) {
    voice({ time, duration: 0.75, hz, level, output: roomSend, attack: 0.012 });
    voice({
      time, duration: 0.29, hz: hz * 2.76, level: level * 0.24,
      output: roomSend, attack: 0.006,
    });
  }

  function strings(time, duration, hz, level, attack, sustain) {
    for (const detune of [-7, 7]) {
      voice({
        time, duration, hz, level, attack, sustain, detune,
        wave: stringsWave, output: roomSend,
      });
    }
  }

  function prepareMix() {
    mix = audio.createDynamicsCompressor();
    mix.threshold.value = -10;
    mix.ratio.value = 4;
    mix.attack.value = 0.003;
    const output = audio.createGain();
    output.gain.value = 0.8;
    mix.connect(output).connect(audio.destination);

    stringsWave = audio.createPeriodicWave(
      new Float32Array(9), Float32Array.of(0, 1, 0.55, 0.49, 0.21, 0.17, 0.11, 0.08, 0.06),
    );
    brassWave = audio.createPeriodicWave(
      new Float32Array(8), Float32Array.of(0, 1, 0.82, 0.48, 0.34, 0.22, 0.15, 0.09),
    );

    noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * 2.5), audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    const room = audio.createConvolver();
    const tail = audio.createBuffer(2, Math.ceil(audio.sampleRate * 0.82), audio.sampleRate);
    for (let channel = 0; channel < tail.numberOfChannels; channel++) {
      const data = tail.getChannelData(channel);
      const predelay = Math.floor(audio.sampleRate * (channel ? 0.031 : 0.021));
      for (let i = predelay; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
      }
    }
    room.buffer = tail;
    roomSend = audio.createGain();
    roomSend.gain.value = 0.48;
    roomSend.connect(mix);
    roomSend.connect(room).connect(mix);
  }

  prepareMix();
  return { voice, timpani, harp, bell, strings, percussion, brassWave };
}

const rewardSampleRate = 24000;
const rewardBeat = 0.52;
const rewardBar = rewardBeat * 4;
const rewardBars = [
  { bass: 146.83, chord: [293.66, 369.99, 440], melody: [739.99, 880, 1174.66, 987.77, 880] },
  { bass: 98, chord: [196, 246.94, 293.66], melody: [783.99, 987.77, 1174.66, 987.77, 783.99] },
  { bass: 123.47, chord: [246.94, 293.66, 369.99], melody: [739.99, 880, 987.77, 739.99, 587.33] },
  { bass: 110, chord: [220, 277.18, 329.63], melody: [659.25, 739.99, 880, 1108.73, 880] },
];

async function renderRewardLoop(audio) {
  const barFrames = Math.round(rewardBar * rewardSampleRate);
  const OfflineContext = window.OfflineAudioContext ?? window.webkitOfflineAudioContext;
  if (!OfflineContext) return null;
  const offline = new OfflineContext(2, barFrames * (rewardBars.length + 1), rewardSampleRate);
  const { voice, harp, bell, strings, percussion } = createOrchestra(offline);

  // The pre-roll puts the last bar's room tails at the front of the loop.
  const bars = [rewardBars.at(-1), ...rewardBars];
  for (const [bar, { bass, chord, melody }] of bars.entries()) {
    const time = bar * rewardBar;
    strings(time, rewardBar * 1.05, chord[0], 0.024, 0.17, 1.33);
    strings(time, rewardBar * 1.05, chord[1], 0.021, 0.19, 1.24);
    for (const [i, pitch] of [bass, bass * 1.5].entries()) {
      voice({
        time: time + i * 2 * rewardBeat, duration: 0.69, hz: pitch,
        level: 0.075, type: 'triangle', attack: 0.025, sustain: 0.18,
      });
    }
    for (const [i, pitch] of [0, 1, 2, 1, 0, 1, 2, 1].entries()) {
      harp(time + i * rewardBeat / 2, chord[pitch] * (i % 4 === 2 ? 2 : 1), 0.07);
    }
    harp(time + 3.75 * rewardBeat, chord[2] * 2, 0.054);
    for (const [i, beat] of [0.5, 1.5, 2, 2.75, 3.5].entries()) {
      bell(time + beat * rewardBeat, melody[i], 0.083);
    }
    for (const beat of [1, 3]) {
      percussion(time + rewardBeat * beat, 0.11, 5600, 2400, 0.035, 0.006);
    }
  }

  const rendered = await offline.startRendering();
  const loop = audio.createBuffer(2, barFrames * rewardBars.length, rewardSampleRate);
  for (let channel = 0; channel < loop.numberOfChannels; channel++) {
    loop.copyToChannel(rendered.getChannelData(channel).subarray(barFrames), channel);
  }
  return loop;
}

export function createOpeningAudio() {
  let audio;
  let orchestra;
  let rewardLoop;

  function playClick(openingTime, landingTime) {
    try {
      const AudioContext = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioContext) return;
      audio = new AudioContext();
      audio.resume().then(() => {
        orchestra = createOrchestra(audio);
        const time = audio.currentTime;
        orchestra.voice({ time, duration: 0.15, hz: 660, endHz: 650, level: 0.07,
          type: 'triangle', output: audio.destination });
        orchestra.voice({ time: time + 0.045, duration: 0.24, hz: 988, endHz: 970, level: 0.045,
          output: audio.destination });
        anticipate(time, openingTime);
        fallingBox(time, landingTime);
        rewardLoop = renderRewardLoop(audio).catch(() => null);
      }).catch(() => {});
    } catch {
      // The visuals still play when Web Audio is unavailable.
    }
  }

  function anticipate(time, length) {
    if (length < 0.25) return;
    const { strings, harp, timpani, percussion } = orchestra;
    // The string bed starts with Play, then harp and accelerating drums take over.
    harp(time + 0.025, 164.81, 0.068);
    for (const hz of [110, 164.81, 196, 277.18]) {
      strings(time, length, hz, 0.048, length * 0.63, length * 0.24);
    }
    for (const [i, hz] of [220, 277.18, 329.63, 392, 466.16, 554.37, 659.25, 880].entries()) {
      harp(time + length * (0.13 + i * 0.117), hz, 0.046 + i * 0.006);
    }
    for (const [i, progress] of [0.28, 0.50, 0.68, 0.79, 0.88, 0.94].entries()) {
      timpani(time + length * progress, 82.4, 0.039 + i * 0.01, 0.17);
    }
    const swell = Math.min(1.05, length * 0.64);
    percussion(time + length - swell, swell, 620, 6600, 0.24, swell * 0.88);
  }

  function fallingBox(time, landingTime) {
    const { percussion, voice } = orchestra;
    const firstRush = landingTime * 0.78;
    percussion(time, firstRush, 2600, 840, 0.12, firstRush * 0.4);
    const pass = landingTime * 0.38;
    percussion(time + landingTime - pass, pass, 1700, 260, 0.20, pass * 0.78);
    voice({
      time: time + landingTime * 0.44, duration: landingTime * 0.56,
      hz: 300, endHz: 76, level: 0.052, type: 'triangle', attack: landingTime * 0.4,
    });
  }

  function land(strength) {
    if (audio?.state !== 'running' || !orchestra) return;
    const { voice, timpani, percussion } = orchestra;
    const time = audio.currentTime;
    voice({ time, duration: 0.20, hz: 187, endHz: 71, level: 0.24 * strength,
      type: 'triangle', attack: 0.003 });
    timpani(time, 91, 0.12 * strength, 0.25);
    percussion(time, 0.17, 2400, 620, 0.20 * strength, 0.004);
  }

  function open(remaining) {
    if (audio?.state !== 'running' || !orchestra) return;
    const { voice, timpani, percussion, brassWave, strings, harp, bell } = orchestra;
    const time = audio.currentTime;
    // Reinforce the low hit with a midrange snap that survives phone speakers.
    voice({ time, duration: 0.54, hz: 117, endHz: 42, level: 0.46, attack: 0.004 });
    voice({ time, duration: 0.08, hz: 1250, endHz: 168, level: 0.15, type: 'triangle', attack: 0.003 });
    timpani(time, 146.83, 0.23, 0.38);
    percussion(time, 0.46, 5800, 380, 0.41, 0.008);
    percussion(time + 0.03, 0.66, 4200, 7900, 0.16, 0.037);

    // Low horns land with the hit; higher brass and strings sustain the chord.
    for (const [i, hz] of [73.42, 110, 146.83, 220, 293.66, 369.99, 440].entries()) {
      voice({
        time, duration: 0.97, hz, endHz: hz * 0.998, level: i < 3 ? 0.105 : 0.067,
        wave: brassWave, attack: 0.04, sustain: 0.32,
      });
    }
    for (const hz of [293.66, 369.99, 440, 587.33]) {
      strings(time + 0.028, 1.12, hz, 0.042, 0.12, 0.42);
    }
    for (const [i, hz] of [293.66, 369.99, 440, 587.33, 739.99, 880, 1174.66].entries()) {
      harp(time + 0.1 + i * 0.022, hz, 0.075);
    }
    for (const [i, hz] of [587.33, 880, 1174.66, 1760, 2349.32].entries()) {
      bell(time + 0.09 + i * 0.073, hz, 0.15 - i * 0.012);
    }
    // Carry a quiet D chord and two pickup notes into the same key as the loop.
    if (remaining > 0.7) {
      for (const pitch of [146.83, 293.66, 440]) {
        strings(time + 0.30, remaining - 0.13, pitch, 0.024, 0.18, remaining - 0.49);
      }
      harp(time + remaining * 0.74, 440, 0.059);
      harp(time + remaining * 0.88, 554.37, 0.048);
    }
  }

  function finish() {
    rewardLoop?.then(buffer => {
      if (!buffer) return;
      const music = audio.createBufferSource();
      const entry = audio.createGain();
      const time = audio.currentTime;
      entry.gain.setValueAtTime(0, time);
      entry.gain.linearRampToValueAtTime(0.85, time + 0.065);
      music.buffer = buffer;
      music.loop = true;
      music.connect(entry).connect(audio.destination);
      music.start(time);
    }).catch(() => {});
  }

  return { playClick, land, open, finish };
}
