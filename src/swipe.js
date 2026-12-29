// Swipe decks: the long write-ups become cards you drag left and right.
// The text is unchanged, only reorganized, and it works with touch, mouse drag, arrow buttons and the keyboard.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function makeDeck(cards, label, hintText) {
  const deck = document.createElement('div');
  deck.className = 'deck';
  deck.setAttribute('role', 'region'); deck.setAttribute('aria-roledescription', 'carousel'); deck.setAttribute('aria-label', label);
  const track = document.createElement('div');
  track.className = 'deck-track'; track.tabIndex = 0;
  cards.forEach((c, i) => { c.classList.add('deck-card'); c.setAttribute('role', 'group'); c.setAttribute('aria-label', `${i + 1} of ${cards.length}`); track.appendChild(c); });
  const ui = document.createElement('div'); ui.className = 'deck-ui';
  ui.innerHTML = `<span class="deck-hint" aria-hidden="true"><i class="arr l"></i><b>${hintText}</b><i class="arr r"></i></span>
    <span class="deck-dots" aria-hidden="true">${cards.map(() => '<i></i>').join('')}</span>
    <span class="deck-btns"><button type="button" class="prev" aria-label="Previous">&#8592;</button><button type="button" class="next" aria-label="Next">&#8594;</button></span>`;
  deck.append(track, ui);
  return deck;
}

function wire(deck, audio) {
  const track = deck.querySelector('.deck-track');
  const cards = [...track.children];
  const dots = [...deck.querySelectorAll('.deck-dots i')];
  const prev = deck.querySelector('.prev'), next = deck.querySelector('.next');
  let idx = 0, touched = false, raf = 0;

  const step = () => cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : track.clientWidth;
  const paint = () => {
    cards.forEach((c, i) => c.classList.toggle('on', i === idx));
    dots.forEach((d, i) => d.classList.toggle('on', i === idx));
    prev.disabled = idx === 0; next.disabled = idx === cards.length - 1;
  };
  const go = (i) => track.scrollTo({ left: clamp(i, 0, cards.length - 1) * step(), behavior: 'smooth' });
  const onScroll = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const i = clamp(Math.round(track.scrollLeft / Math.max(1, step())), 0, cards.length - 1);
      if (i !== idx) {
        idx = i; paint();
        if (!touched) { touched = true; deck.classList.add('used'); }
        audio.whoosh();
      }
    });
  };
  track.addEventListener('scroll', onScroll, { passive: true });
  prev.addEventListener('click', () => { go(idx - 1); touched = true; deck.classList.add('used'); });
  next.addEventListener('click', () => { go(idx + 1); touched = true; deck.classList.add('used'); });
  dots.forEach((d, i) => d.addEventListener('click', () => go(i)));

  // mouse drag (touch already swipes natively)
  let down = false, sx = 0, sl = 0, moved = 0;
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('a,button')) return;
    down = true; moved = 0; sx = e.clientX; sl = track.scrollLeft; track.classList.add('drag');
  });
  window.addEventListener('pointermove', (e) => { if (!down) return; moved = Math.abs(e.clientX - sx); track.scrollLeft = sl - (e.clientX - sx); });
  window.addEventListener('pointerup', (e) => {
    if (!down) return; down = false; track.classList.remove('drag');
    const dx = e.clientX - sx; const target = clamp(idx + (dx < -40 ? 1 : dx > 40 ? -1 : 0), 0, cards.length - 1);
    if (moved > 5) go(target);
  });
  paint();
}

export function setupDecks(audio) {
  // projects: problem / what I did / result, one card at a time
  document.querySelectorAll('.project').forEach((proj) => {
    const side = proj.querySelector(':scope > div:last-child');
    const dl = side && side.querySelector('dl.case');
    if (!dl) return;
    const cards = [];
    const dts = [...dl.querySelectorAll('dt')];
    dts.forEach((dt, i) => {
      const dd = dt.nextElementSibling;
      const c = document.createElement('article');
      c.innerHTML = `<small>${String(i + 1).padStart(2, '0')} / ${String(dts.length).padStart(2, '0')}</small><h4>${dt.innerHTML}</h4><p>${dd.innerHTML}</p>`;
      cards.push(c);
    });
    const title = side.querySelector('h3') ? side.querySelector('h3').textContent : 'Project';
    const deck = makeDeck(cards, `${title}: details`, 'Swipe for more');
    dl.replaceWith(deck);
    wire(deck, audio);
  });

  // experience: one card per role
  const exp = document.getElementById('experience');
  if (exp) {
    const jobs = [...exp.querySelectorAll('.job')];
    if (jobs.length) {
      const parent = jobs[0].parentNode, ref = document.createComment('deck');
      parent.insertBefore(ref, jobs[0]);
      const deck = makeDeck(jobs, 'Experience, one card per role', 'Swipe through my roles');
      parent.insertBefore(deck, ref); ref.remove();
      wire(deck, audio);
    }
  }
}
