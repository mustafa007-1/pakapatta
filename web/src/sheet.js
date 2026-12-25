// A bottom sheet that rests at a few heights, follows the finger, and settles on a spring.
// Heights are how many pixels of the sheet show. At its tallest the content scrolls; below that, a drag moves the sheet.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const RESPONSE = 0.36, DAMPING = 0.86; // the same two numbers as SwiftUI's .spring(response:dampingFraction:)
const FLICK = 0.16; // seconds of travel added to a throw before choosing where it lands

export const tick = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* iPhones have no vibration on the web */ } };

export function createSheet(el, { stops, grab, onMove, onSettle, onDismiss }) {
  let shown = 0, speed = 0, goal = 0, frame = 0, live = false;
  const heights = () => stops().map(Math.round);
  const top = () => heights().at(-1);

  function place(v) {
    shown = v;
    el.style.transform = `translate3d(0,${(el.offsetHeight - v).toFixed(1)}px,0)`;
    onMove?.(v);
  }
  function lock() { // only the tallest stop scrolls
    const full = goal >= top() - 1;
    el.classList.toggle('full', full);
    if (!full) el.scrollTop = 0;
  }
  function to(v, { instant = false, from = speed } = {}) {
    cancelAnimationFrame(frame);
    goal = v;
    lock();
    if (instant || calm.matches) { speed = 0; place(v); onSettle?.(v); return; }
    speed = from;
    const k = (2 * Math.PI / RESPONSE) ** 2, c = 4 * Math.PI * DAMPING / RESPONSE;
    let last = performance.now();
    const step = (now) => {
      let dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      for (; dt > 0; dt -= 1 / 240) { const h = Math.min(dt, 1 / 240); speed += (-k * (shown - goal) - c * speed) * h; shown += speed * h; }
      if (Math.abs(shown - goal) < 0.4 && Math.abs(speed) < 12) { speed = 0; place(goal); onSettle?.(goal); return; }
      place(shown);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  // ---------- drag ----------
  let d = null;
  const begin = (x, y, forced) => { d = { x, y, forced, v0: shown, mode: forced ? 'drag' : null, y1: y, t1: performance.now(), v: 0 }; if (forced) cancelAnimationFrame(frame); };
  function move(x, y, e) {
    if (!d || d.mode === 'pass') return;
    const dx = x - d.x, dy = y - d.y;
    if (!d.mode) {
      if (!dx && !dy) return;
      const sideways = Math.abs(dx) > Math.abs(dy), scrolls = el.classList.contains('full') && (el.scrollTop > 0 || dy < 0);
      d.mode = sideways || scrolls ? 'pass' : 'drag';
      if (d.mode === 'pass') return;
      cancelAnimationFrame(frame);
      d.v0 = shown;
    }
    if (e.cancelable) e.preventDefault();
    const now = performance.now(), gap = (now - d.t1) / 1000;
    if (gap > 0.004) { d.v = 0.7 * (-(y - d.y1) / gap) + 0.3 * d.v; d.y1 = y; d.t1 = now; }
    let v = d.v0 - dy;
    const max = top(), min = heights()[0];
    if (v > max) v = max + (v - max) * 0.18; // past the end it resists
    if (v < min && !onDismiss) v = min - (min - v) * 0.3;
    if (Math.abs(dy) > 5) d.moved = true;
    place(v);
  }
  function end() {
    if (!d) return;
    const { mode, moved, v, t1 } = d;
    d = null;
    if (mode !== 'drag') return;
    const throwing = performance.now() - t1 > 90 ? 0 : v, aim = shown + throwing * FLICK, list = heights();
    if (moved) { el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 60); }
    if (onDismiss && aim < list[0] * 0.55) { onDismiss(); return; }
    const next = list.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a));
    if (Math.abs(next - goal) > 1) tick();
    to(next, { from: throwing });
  }
  el.addEventListener('touchstart', (e) => { if (live && e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, !!e.target.closest('.grab')); }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (live && e.touches.length === 1) move(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
  el.addEventListener('touchend', () => live && end());
  el.addEventListener('touchcancel', () => live && end());
  el.addEventListener('click', (e) => { if (el.dataset.dragged) { e.preventDefault(); e.stopPropagation(); } }, true);

  // The handle also works with a mouse, a tap and the keyboard: every height is reachable without dragging.
  const step = (dir) => {
    const list = heights(), i = list.reduce((b, h, j) => (Math.abs(h - goal) < Math.abs(list[b] - goal) ? j : b), 0);
    const next = list[i + dir];
    if (next == null) { if (dir < 0) onDismiss?.(); return; }
    to(next);
  };
  const wire = (g) => {
    g.addEventListener('pointerdown', (e) => {
      if (!live || e.pointerType === 'touch' || e.button) return;
      begin(e.clientX, e.clientY, true);
      const m = (x) => move(x.clientX, x.clientY, x), up = () => { end(); removeEventListener('pointermove', m); removeEventListener('pointerup', up); };
      addEventListener('pointermove', m); addEventListener('pointerup', up);
    });
    g.addEventListener('click', () => live && (goal >= top() - 1 ? to(heights().at(-2) ?? top()) : step(1)));
    g.addEventListener('keydown', (e) => { if (live && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } });
  };
  if (grab) wire(grab);
  return {
    wire, to, stops: heights,
    get goal() { return goal; },
    get live() { return live; },
    start(v) { live = true; el.classList.add('sheet'); goal = v; lock(); place(v); },
    stop() { live = false; cancelAnimationFrame(frame); el.classList.remove('sheet', 'full'); el.style.transform = ''; },
    // after a turn of the phone or a change of text size: same stop, new height
    refit(i) { if (live) to(heights()[Math.min(i, heights().length - 1)], { instant: true }); },
    index() { const l = heights(); return l.reduce((b, h, j) => (Math.abs(h - goal) < Math.abs(l[b] - goal) ? j : b), 0); },
  };
}

// Swipe a row to the left to save it. The same action is a button on the place itself.
export function swipeRows(box, { selector, label, commit }) {
  let s = null;
  box.addEventListener('touchstart', (e) => {
    const row = e.touches.length === 1 && e.target.closest(selector);
    s = row ? { row, li: row.parentElement, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0 } : null;
  }, { passive: true });
  box.addEventListener('touchmove', (e) => {
    if (!s || s.off) return;
    const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
    if (!s.on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx) || dx > 0) { s.off = true; return; }
      s.on = true;
      s.li.dataset.swipe = label(s.row);
    }
    if (e.cancelable) e.preventDefault();
    s.dx = Math.min(0, dx < -120 ? -120 + (dx + 120) * 0.25 : dx);
    const armed = s.dx < -84;
    if (armed !== !!s.armed) { s.armed = armed; s.li.classList.toggle('armed', armed); tick(); }
    s.row.style.transform = `translateX(${s.dx}px)`;
  }, { passive: false });
  const done = () => {
    const x = s;
    s = null;
    if (!x?.on) return;
    x.row.classList.add('back');
    x.row.style.transform = '';
    setTimeout(() => { x.row.classList.remove('back'); delete x.li.dataset.swipe; x.li.classList.remove('armed'); }, 380);
    if (x.armed) commit(x.row);
  };
  box.addEventListener('touchend', done);
  box.addEventListener('touchcancel', () => { if (s) s.armed = false; done(); });
}
