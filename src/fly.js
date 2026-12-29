// Text that flies: words gather as a heading rises into view and are blown away as it leaves.
// Real text stays in the page for readers and search engines (a hidden copy), the flying words are decoration.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function setupFly(selector, reduced) {
  const items = [];
  if (reduced) return { update() {} };
  document.querySelectorAll(selector).forEach((el) => {
    if (el.children.length) return;             // plain text only
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (!text) return;
    el.textContent = '';
    const sr = document.createElement('span'); sr.className = 'sr'; sr.textContent = text; el.appendChild(sr);
    const vis = document.createElement('span'); vis.className = 'fw-wrap'; vis.setAttribute('aria-hidden', 'true'); el.appendChild(vis);
    const words = text.split(' ').map((w, i, all) => {
      const s = document.createElement('span'); s.className = 'fw'; s.textContent = w; vis.appendChild(s);
      if (i < all.length - 1) vis.appendChild(document.createTextNode(' '));
      return {
        el: s,
        dx: (Math.random() - 0.5) * 340, dy: 60 + Math.random() * 190, rot: (Math.random() - 0.5) * 80,   // where it comes from
        ex: 90 + Math.random() * 300, ey: -(60 + Math.random() * 180), er: (Math.random() - 0.3) * 120,   // where the wind takes it
        k: Math.random(),
      };
    });
    items.push({ el, words, on: false });
  });
  const io = new IntersectionObserver((entries) => entries.forEach((e) => { const it = items.find((i) => i.el === e.target); if (it) it.on = e.isIntersecting; }), { rootMargin: '30% 0px 30% 0px' });
  items.forEach((it) => io.observe(it.el));

  return {
    update() {
      const vh = window.innerHeight;
      for (const it of items) {
        if (!it.on) continue;
        const r = it.el.getBoundingClientRect();
        const cy = r.top + r.height / 2;
        const gather = smooth(vh * 1.0, vh * 0.66, cy);     // 0 far below -> 1 in place
        const leave = smooth(vh * 0.3, vh * -0.02, cy);     // 0 in place -> 1 blown away above
        const n = it.words.length;
        it.words.forEach((w, i) => {
          const f = clamp(gather * 1.7 - (i / n) * 0.7, 0, 1);
          const s = clamp(leave * 1.5 - (1 - i / n) * 0.2 * w.k, 0, 1);
          const a = 1 - f, e = s * s;
          const x = w.dx * a * a + w.ex * e, y = w.dy * a * a + w.ey * e, rot = w.rot * a * a + w.er * e;
          const op = clamp(f * (1 - s), 0, 1);
          w.el.style.transform = op === 1 && !x && !y ? '' : `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${rot.toFixed(1)}deg)`;
          w.el.style.opacity = op === 1 ? '' : op.toFixed(2);
        });
      }
    },
  };
}

// Big word that flies in letter by letter when the line passes into a new part, then blows away.
export function setupBanner(reduced) {
  const el = document.getElementById('banner');
  let timer = 0;
  return (text) => {
    if (!el || reduced) return;
    clearTimeout(timer);
    el.textContent = ''; el.setAttribute('aria-hidden', 'true');
    const letters = [...text].map((ch) => { const s = document.createElement('span'); s.textContent = ch; el.appendChild(s); return s; });
    const n = letters.length;
    letters.forEach((s, i) => {
      s.animate([
        { transform: `translate(${(Math.random() - 0.5) * 900}px, ${(Math.random() - 0.5) * 500}px) rotate(${(Math.random() - 0.5) * 160}deg) scale(${0.4 + Math.random() * 2})`, opacity: 0, filter: 'blur(14px)' },
        { transform: 'none', opacity: 1, filter: 'blur(0)' },
      ], { duration: 900, delay: i * 45, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
    });
    timer = setTimeout(() => {
      letters.forEach((s, i) => {
        s.animate([
          { transform: 'none', opacity: 1 },
          { transform: `translate(${300 + Math.random() * 700}px, ${-(80 + Math.random() * 360)}px) rotate(${(Math.random() - 0.2) * 140}deg)`, opacity: 0, filter: 'blur(10px)' },
        ], { duration: 700, delay: i * 25, easing: 'ease-in', fill: 'forwards' });
      });
    }, 900 + n * 45 + 900);
  };
}
