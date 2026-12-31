// Sound is synthesized with the Web Audio API: no files to load.
// Browsers only allow audio after a tap or key press, so it wakes up on the first one.

let ctx = null, master = null, noiseBuf = null, humGain = null, humFilter = null;
let enabled = true;
try { enabled = localStorage.getItem('tk-sound') !== 'off'; } catch (e) { /* storage can be blocked */ }
const listeners = new Set();

function ensure() {
  if (!enabled) return false;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startHum();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return true;
}

function noise(dest, t, dur) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  s.connect(dest); s.start(t); s.stop(t + dur + 0.05); return s;
}

// a transformer's hum: 60 Hz and its harmonics, very quiet
function startHum() {
  humGain = ctx.createGain(); humGain.gain.value = 0;
  humFilter = ctx.createBiquadFilter(); humFilter.type = 'lowpass'; humFilter.frequency.value = 500;
  humFilter.connect(humGain); humGain.connect(master);
  [[60, 'sine', 1], [120, 'sine', 0.6], [180, 'triangle', 0.25], [240, 'sine', 0.18]].forEach(([f, type, g]) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const gg = ctx.createGain(); gg.gain.value = g * 0.5; o.connect(gg); gg.connect(humFilter); o.start();
  });
}

export const audio = {
  get enabled() { return enabled; },
  get ready() { return !!ctx; },
  onChange(fn) { listeners.add(fn); },
  unlock() { ensure(); },
  set(on) {
    enabled = on;
    try { localStorage.setItem('tk-sound', on ? 'on' : 'off'); } catch (e) { /* ignore */ }
    if (on) ensure();
    if (master) master.gain.setTargetAtTime(on ? 0.55 : 0, ctx.currentTime, 0.05);
    listeners.forEach((fn) => fn(on));
  },
  // louder hum while the camera is moving fast
  hum(level) {
    if (!ctx || !humGain || !enabled) return;
    humGain.gain.setTargetAtTime(0.03 + level * 0.07, ctx.currentTime, 0.2);
    humFilter.frequency.setTargetAtTime(380 + level * 700, ctx.currentTime, 0.2);
  },
  // cards sliding past
  whoosh() {
    if (!ensure() || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(260, t); bp.frequency.exponentialRampToValueAtTime(2600, t + 0.26);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    noise(bp, t, 0.34); bp.connect(g); g.connect(master);
  },
  // power coming on: a short buzz that falls in pitch, with a crackle
  zap() {
    if (!ensure() || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(58, t + 0.4);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(3000, t); lp.frequency.exponentialRampToValueAtTime(260, t + 0.4);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.55);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3500;
    const cg = ctx.createGain(); cg.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 7; i++) { const tt = t + i * 0.045 + Math.random() * 0.02; cg.gain.setValueAtTime(0.0001, tt); cg.gain.linearRampToValueAtTime(0.22, tt + 0.004); cg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.03); }
    noise(hp, t, 0.4); hp.connect(cg); cg.connect(master);
  },
  // the breaker closing: a heavy clunk, a click, then a short buzz
  breaker() {
    if (!ensure() || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.22);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.34);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const cg = ctx.createGain(); cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.35, t + 0.004); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    noise(hp, t, 0.1); hp.connect(cg); cg.connect(master);
    setTimeout(() => audio.zap(), 90);
  },
  // a small contactor click
  tick() {
    if (!ensure() || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(380, t + 0.04);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.08);
  },
};

['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, () => audio.unlock(), { passive: true }));
