import { createScene } from './scene.js';
import { audio } from './audio.js';
import { setupFly } from './fly.js';
import { setupDecks } from './swipe.js';

const root = document.documentElement;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = window.matchMedia('(pointer: coarse)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ reveals
// Everything is real HTML first; the script only adds motion on top.
function setupReveals() {
  const h1 = document.querySelector('.hero h1');
  if (h1 && !h1.dataset.split) {
    const text = h1.textContent;
    h1.setAttribute('aria-label', text);
    h1.dataset.split = '1';
    h1.textContent = '';
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.className = 'ch'; s.setAttribute('aria-hidden', 'true');
      s.style.setProperty('--i', i);
      s.textContent = ch === ' ' ? '\u00a0' : ch;
      h1.appendChild(s);
    });
  }

  // what fades in, and in what order
  const rv = (sel, delay = 0) => document.querySelectorAll(sel).forEach((el) => { el.classList.add('rv'); el.style.setProperty('--d', delay + 's'); });
  rv('.hero .source', 0.2); rv('.hero .role', 0.9); rv('.hero .statement', 1.05); rv('.hero .actions', 1.2);
  rv('.project > div:last-child'); rv('.deck'); rv('.paper'); rv('.training > div'); rv('.skills > div');
  rv('.channel-body > *'); rv('.field-notes'); rv('.terminal .actions', 0.1);
  rv('.titleblock', 0.2);
  document.querySelectorAll('.rack li').forEach((li, i) => li.style.transitionDelay = ((i % 6) * 0.09) + 's');
  document.querySelectorAll('.roles-list li').forEach((li, i) => li.style.transitionDelay = (i * 0.07) + 's');

  // line drawings draw themselves when they come into view
  document.querySelectorAll('.drawing svg').forEach((svg) => {
    let n = 0;
    svg.querySelectorAll('path, rect, circle, ellipse, line').forEach((el) => {
      if (el.hasAttribute('stroke-dasharray') || el.classList.contains('ln-dash')) return;
      const cs = el.getAttribute('class') || '';
      const hasStroke = /\b(ln|ln-dead|ln-live|earth)\b/.test(cs) || el.hasAttribute('stroke');
      if (!hasStroke) return;
      el.setAttribute('pathLength', '1');
      el.classList.add('dl');
      el.style.setProperty('--n', n++);
    });
  });

  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      io.unobserve(e.target);
      if (e.target.matches('.readings')) countUp(e.target);
    });
  }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
  document.querySelectorAll('.rv, .drawing, .readings, .rack li, .roles-list li, .deck').forEach((el) => io.observe(el));
}

function countUp(scope) {
  scope.querySelectorAll('.reading b').forEach((b) => {
    const m = b.textContent.match(/^(\D*)(\d+)(.*)$/);
    if (!m) return;
    const [, pre, num, suf] = m, target = +num;
    if (reduced) return;
    const t0 = performance.now(), dur = 1300;
    const step = (now) => {
      const k = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(1 - k, 3);
      b.textContent = pre + Math.round(target * e) + suf;
      if (k < 1) requestAnimationFrame(step);
    };
    b.textContent = pre + '0' + suf;
    requestAnimationFrame(step);
  });
}

// ------------------------------------------------------ scroll -> distance
// Each part of the page is tied to a stretch of the line. Positions between
// them are interpolated, so the scene always matches what is being read.
const ANCHORS = [
  ['.hero', 24, -35],
  ['#readings', -35, -215],
  ['#projects .project:nth-of-type(1)', -245, -335],
  ['#projects .project:nth-of-type(2)', -335, -470],
  ['#projects .project:nth-of-type(3)', -470, -505],
  ['#experience', -505, -526],
  ['#tools', -526, -538],
  ['#roles', -538, -548],
  ['#channel', -548, -556],
  ['#credentials', -556, -564],
  ['#skills', -564, -570],
  ['#contact', -570, -588],
];
let keys = [];
function measure() {
  const sy = window.scrollY;
  keys = [];
  ANCHORS.forEach(([sel, z0, z1]) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = r.top + sy, bottom = top + r.height;
    keys.push([top, z0], [bottom, z1]);
  });
  keys.sort((a, b) => a[0] - b[0]);
}
function zForScroll() {
  const vh = window.innerHeight, max = Math.max(1, document.documentElement.scrollHeight - vh);
  const prog = clamp(window.scrollY / max, 0, 1);
  const line = window.scrollY + vh * (0.3 + 0.7 * prog);
  if (!keys.length) return 24 - prog * 670;
  if (line <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [y0, z0] = keys[i], [y1, z1] = keys[i + 1];
    if (line <= y1) return y1 === y0 ? z1 : lerp(z0, z1, (line - y0) / (y1 - y0));
  }
  return keys[keys.length - 1][1];
}

// ---------------------------------------------------------------------- HUD
const ZONES = [
  { name: 'Generation', banner: 'GENERATION' },
  { name: 'Transmission', banner: 'TRANSMISSION' },
  { name: 'Distribution', banner: 'DISTRIBUTION' },
];
function zoneInfo(z) {
  if (z > -55) return { idx: 0, volt: '60 Hz' };
  if (z > -240) return { idx: 1, volt: '132 kV' };
  if (z > -335) return { idx: 1, volt: '132 kV \u2192 13.8 kV' };
  if (z > -500) return { idx: 2, volt: '13.8 kV' };
  return { idx: 2, volt: '230 / 380 V' };
}
function setupHud(onZone) {
  const hud = document.getElementById('hud');
  const rail = document.getElementById('rail');
  if (!hud || !rail) return () => {};
  const nameEl = hud.querySelector('.zone'), voltEl = hud.querySelector('.volt');
  rail.innerHTML = ZONES.map((z, i) => `<li data-i="${i}"><i></i><span>${z.name}</span></li>`).join('');
  const dots = [...rail.children];
  let cur = -1, curVolt = '';
  return (z) => {
    const { idx, volt } = zoneInfo(z);
    if (idx !== cur) {
      const first = cur === -1;
      cur = idx;
      nameEl.textContent = ZONES[idx].name;
      dots.forEach((d, i) => { d.classList.toggle('on', i <= idx); d.classList.toggle('now', i === idx); });
      hud.classList.remove('tick'); void hud.offsetWidth; hud.classList.add('tick');
      if (!first) onZone(ZONES[idx]);
    }
    if (volt !== curVolt) { curVolt = volt; voltEl.textContent = volt; }
    rail.style.setProperty('--p', clamp((24 - z) / 670, 0, 1));
  };
}

// sound switch in the readout
function setupSound() {
  const btn = document.getElementById('snd');
  if (!btn) return;
  const label = btn.querySelector('span');
  const paint = (on) => { btn.setAttribute('aria-pressed', on ? 'true' : 'false'); label.textContent = on ? 'Sound on' : 'Sound off'; btn.classList.toggle('off', !on); };
  paint(audio.enabled);
  btn.addEventListener('click', () => { audio.set(!audio.enabled); paint(audio.enabled); if (audio.enabled) audio.tick(); });
}

// ---------------------------------------------------------- busbar spine
function setupSpine() {
  const sheet = document.querySelector('.sheet');
  const live = document.querySelector('.spine-live');
  const sections = [...document.querySelectorAll('section')];
  const update = () => {
    const rect = sheet.getBoundingClientRect();
    const front = reduced ? Infinity : window.innerHeight * 0.6 - rect.top;
    let energy = clamp(front / rect.height, 0, 1);
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) energy = 1;
    live.style.setProperty('--energy', reduced ? 1 : energy);
    live.parentNode.classList.toggle('earthed', reduced || energy >= 0.999);
    sections.forEach((s) => {
      const tapY = s.getBoundingClientRect().top + 80;
      s.classList.toggle('is-live', reduced || tapY < window.innerHeight * 0.6 || energy === 1);
    });
  };
  let ticking = false;
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { update(); ticking = false; }); } }, { passive: true });
  window.addEventListener('resize', update);
  update();
}

// ---------------------------------------------------------------- welcome gate
// The first screen: a greeting, and nothing opens until the visitor swipes right (or presses Enter).
function setupGate(bootEl, onEnter) {
  const hello = bootEl.querySelector('#hello');
  const slide = bootEl.querySelector('#slide');
  const knob = slide.querySelector('.knob');
  root.classList.add('gate', 'ready');

  // greeting: letters fly in
  const text = hello.textContent;
  hello.textContent = '';
  hello.setAttribute('aria-label', text);
  let i = 0;
  [...text].forEach((ch) => {
    if (ch === '\n') { hello.appendChild(document.createElement('br')); return; }
    const s = document.createElement('span'); s.textContent = ch; s.setAttribute('aria-hidden', 'true');
    hello.appendChild(s);
    if (ch !== ' ' && !reduced) {
      s.animate([
        { transform: `translate(${(Math.random() - 0.5) * 520}px, ${(Math.random() - 0.5) * 360}px) rotate(${(Math.random() - 0.5) * 140}deg) scale(${0.5 + Math.random() * 1.6})`, opacity: 0, filter: 'blur(10px)' },
        { transform: 'none', opacity: 1, filter: 'blur(0)' },
      ], { duration: 800, delay: 250 + i * 28, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
      i++;
    }
  });
  if (!reduced) slide.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 250 + i * 28 + 250, easing: 'ease-out', fill: 'backwards' });

  let done = false;
  const enter = () => {
    if (done) return; done = true;
    audio.unlock(); audio.breaker();
    knob.style.transform = `translateX(${slide.clientWidth - knob.clientWidth - 6}px)`;
    root.classList.remove('gate');
    bootEl.classList.add('go');
    onEnter();
  };

  // drag the knob, or swipe anywhere on the screen
  let sx = 0, dx = 0, down = false;
  const max = () => Math.max(1, slide.clientWidth - knob.clientWidth - 6);
  bootEl.addEventListener('pointerdown', (e) => { if (done) return; down = true; sx = e.clientX; dx = 0; slide.classList.add('drag'); audio.unlock(); });
  window.addEventListener('pointermove', (e) => {
    if (!down || done) return;
    dx = Math.max(0, e.clientX - sx);
    const k = Math.min(dx, max());
    knob.style.transform = `translateX(${k}px)`;
    slide.style.setProperty('--p', (k / max()).toFixed(3));
  });
  const up = () => {
    if (!down || done) return; down = false; slide.classList.remove('drag');
    if (dx > Math.min(max() * 0.7, 120)) enter();
    else { knob.style.transform = ''; slide.style.setProperty('--p', 0); }
  };
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  window.addEventListener('keydown', (e) => { if (!done && (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ')) { e.preventDefault(); enter(); } });
  slide.addEventListener('click', () => { if (dx < 6 && !done && !reduced) slide.animate([{ transform: 'none' }, { transform: 'translateX(10px)' }, { transform: 'none' }], { duration: 360 }); });
  slide.tabIndex = 0;
  slide.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
}

// --------------------------------------------------------------------- boot
function boot() {
  root.classList.add('js');
  // each piece is optional: if one fails on an old browser, the rest still runs
  const safe = (fn, fallback) => { try { return fn(); } catch (e) { console.warn(e); return fallback; } };
  safe(() => setupDecks(audio));
  safe(() => setupReveals());
  safe(() => setupSpine());
  const fly = safe(() => setupFly('.sheet section > h2, .sheet section > .section-note, .contact-line, .roles-note, .readings-note, .project h3', reduced), { update() {} });
  safe(() => setupSound());
  safe(() => document.querySelectorAll('.roles-list li').forEach((li) => li.addEventListener('pointerenter', () => audio.tick())));

  const canvas = document.getElementById('stage');
  const bootEl = document.getElementById('boot');
  let stage = null;
  try {
    const test = document.createElement('canvas');
    if (!(test.getContext('webgl2') || test.getContext('webgl'))) throw new Error('no webgl');
    stage = createScene(canvas, { reduced, coarse, narrow: window.innerWidth < 760 });
  } catch (err) {
    console.warn('3D scene unavailable, showing the static page.', err);
    root.classList.add('no-stage');
    if (bootEl) {
      root.classList.remove('no-stage'); root.classList.add('no-stage-gate');
      setupGate(bootEl, () => { root.classList.add('no-stage'); root.classList.remove('no-stage-gate'); root.classList.add('live'); setTimeout(() => bootEl.remove(), 1600); });
    } else { root.classList.add('live', 'ready'); if (bootEl) bootEl.remove(); }
    const loop2 = () => { fly.update(); requestAnimationFrame(loop2); };
    requestAnimationFrame(loop2);
    return;
  }

  if (location.hash === '#debug') window.__stage = stage;
  measure();
  const hudUpdate = setupHud(() => audio.zap());
  const size = () => { stage.resize(window.innerWidth, window.innerHeight); measure(); };
  size();
  window.addEventListener('resize', size);
  if ('ResizeObserver' in window) new ResizeObserver(() => measure()).observe(document.body);
  window.addEventListener('load', measure);

  // pointer parallax
  let tx = 0, ty = 0, px = 0, py = 0;
  window.addEventListener('pointermove', (e) => { tx = e.clientX / window.innerWidth - 0.5; ty = e.clientY / window.innerHeight - 0.5; }, { passive: true });

  // the intro: the line starts dead, then is energized
  let energy = reduced ? 1 : 0, bootT = 0, entered = false;
  if (reduced) {
    if (bootEl) setupGate(bootEl, () => { root.classList.add('live'); setTimeout(() => bootEl.remove(), 1600); });
    else root.classList.add('live', 'ready');
  } else if (bootEl) setupGate(bootEl, () => { entered = true; });
  else { entered = true; root.classList.add('ready'); }

  let z = zForScroll(), last = performance.now();
  stage.setZ(z);
  const loop = (now) => {
    requestAnimationFrame(loop);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;

    const target = zForScroll();
    const k = reduced ? 1 : 1 - Math.exp(-dt * 4.2);
    const dz = target - z;
    z += dz * k;
    px += (tx - px) * (1 - Math.exp(-dt * 3)); py += (ty - py) * (1 - Math.exp(-dt * 3));
    stage.setZ(z);
    stage.setPointer(reduced ? 0 : px, reduced ? 0 : py);
    stage.setRush(clamp(Math.abs(dz) / 70, 0, 1));
    hudUpdate(z);
    fly.update();
    audio.hum(clamp(Math.abs(dz) / 70, 0, 1));

    if (!reduced) {
      if (entered) bootT += dt;
      if (entered && bootT > 0.15) {
        const k2 = clamp((bootT - 0.15) / 2.4, 0, 1);
        energy = 1 - Math.pow(1 - k2, 3);
        if (k2 > 0.25 && !root.classList.contains('live')) root.classList.add('live');
        if (k2 >= 1 && bootEl) { bootEl.remove(); }
      }
      stage.setEnergy(energy);
    }
    stage.frame(dt);
  };
  requestAnimationFrame(loop);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
