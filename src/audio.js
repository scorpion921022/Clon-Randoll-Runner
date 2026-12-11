// Sonido 100% sintetizado con WebAudio (sin archivos: funciona sin internet).
let ctx = null, master = null, crowdGain = null, muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.6; master.connect(ctx.destination);
  // ambiente de público: ruido rosa filtrado
  const noise = noiseBuffer(3);
  const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.5;
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0.05;
  src.connect(f); f.connect(crowdGain); crowdGain.connect(master); src.start();
}
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.6; }
export function isMuted() { return muted; }

function noiseBuffer(sec) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
  const d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048;
    d[i] = (b0 + b1 + b2 + w * 0.02) * 1.6;
  }
  return b;
}

export function crowd(level, time = 0.4) {
  if (!ctx) return;
  crowdGain.gain.cancelScheduledValues(ctx.currentTime);
  crowdGain.gain.linearRampToValueAtTime(0.04 + level * 0.35, ctx.currentTime + time);
}

function burst(dur, freq, q, gain, type = 'bandpass') {
  if (!ctx) return;
  const src = ctx.createBufferSource(); src.buffer = noiseBuffer(dur + 0.05);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  src.connect(f); f.connect(g); g.connect(master); src.start();
}
function tone(freq, dur, type = 'square', gain = 0.15, when = 0, slide = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  pistol() { burst(0.35, 1800, 0.4, 1.4, 'highpass'); burst(0.6, 300, 0.5, 0.6); },
  beep(high) { tone(high ? 1320 : 880, 0.15, 'sine', 0.2); },
  step() { burst(0.04, 2500 + Math.random() * 800, 2, 0.08); },
  hurdle() { burst(0.25, 900, 1.5, 0.5); tone(220, 0.2, 'triangle', 0.15); },
  thud() { burst(0.3, 200, 0.8, 0.6); },
  sand() { burst(0.45, 500, 0.4, 0.5, 'lowpass'); },
  splash() { burst(0.6, 1200, 0.3, 0.6); },
  whistle() { tone(2100, 0.5, 'sine', 0.2, 0, 1.02); tone(2150, 0.5, 'sine', 0.12); },
  click() { tone(660, 0.06, 'square', 0.06); },
  cheer() { crowd(1, 0.2); setTimeout(() => crowd(0.15, 2.5), 1800); burst(2.2, 1100, 0.4, 0.25); },
  fanfare() {
    const n = [523, 659, 784, 1047, 784, 1047, 1319];
    n.forEach((f, i) => { tone(f, 0.28, 'sawtooth', 0.09, i * 0.13); tone(f / 2, 0.28, 'square', 0.05, i * 0.13); });
    tone(1568, 1.2, 'sawtooth', 0.08, n.length * 0.13);
  },
  record() { sfx.fanfare(); sfx.cheer(); for (let i = 0; i < 8; i++) setTimeout(() => burst(0.5, 400 + Math.random() * 400, 0.6, 0.5), 600 + i * 260); },
  podium() {
    const n = [392, 523, 659, 784, 659, 784, 1047];
    n.forEach((f, i) => tone(f, 0.45, 'triangle', 0.12, i * 0.3));
  },
};
