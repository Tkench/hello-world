/*
 * RiseUp lives and collectables.
 *  - startLives(): a lives display that stays on screen through the course
 *    (a row of icons, a counter, or a draggable chip), kept on the learner's
 *    device. Lives are gained from Collectable blocks and won or lost in
 *    Win-or-lose challenges; optionally right answers earn one and wrong
 *    answers cost one. Running out (when learners start with lives) shows a
 *    message with Refill and Back-to-the-start options.
 *  - Blocks: 'lifepickup' (an item to collect, in the lesson or floating over
 *    the page) and 'lifechallenge' (a banner: the next activity wins or loses
 *    a life).
 * Talks to blocks through document events: riseup:life (collect),
 * riseup:score (from question blocks), riseup:lives (state, for blocks).
 * Needs components.js and components-more.js (progress store).
 */
(function (root, factory) {
  const deps = typeof module === 'object' && module.exports
    ? Object.assign({}, require('./components.js'), require('./components-more.js'))
    : root.RiseUp;
  const api = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RiseUp = Object.assign(root.RiseUp || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RU) {
  const TYPES = RU.TYPES;
  const el = RU._el;
  const onVisible = RU._onVisible;
  const reducedMotion = RU._reducedMotion;

  // ---------------------------------------------------------------- icons
  const ICONS = {
    heart: ['Heart', '#ef4444', '<path d="M12 21s-7.5-4.6-9.6-9.4C1 8.4 2.8 4.5 6.6 4.5c2.1 0 3.6 1.2 4.4 2.5.8-1.3 2.3-2.5 4.4-2.5 3.8 0 5.6 3.9 4.2 7.1C19.5 16.4 12 21 12 21z"/><path fill="#fff" opacity=".35" d="M7 7.2c-1.4.3-2.4 1.6-2.3 3.1.6-1.2 1.6-2 2.9-2.3z"/>'],
    star: ['Star', '#f59e0b', '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/><path fill="#fff" opacity=".35" d="M10.6 7.2l1.4-2.9.9 1.9z"/>'],
    coin: ['Coin', '#eab308', '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6"/><path fill="#fff" fill-opacity=".85" d="M11 8h2v8h-2z"/>'],
    gem: ['Gem', '#3b82f6', '<path d="M6.5 3.5h11l4 5.2L12 21 2.5 8.7z"/><path fill="#fff" opacity=".35" d="M6.5 3.5l2.6 5.2H2.5zM12 21l-2.9-12.3h5.8z"/>'],
    shield: ['Shield', '#10b981', '<path d="M12 2.5l8 3v6.2c0 4.8-3.3 8.3-8 9.8-4.7-1.5-8-5-8-9.8V5.5z"/><path fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M8.5 12l2.5 2.5 4.5-5"/>'],
    trophy: ['Trophy', '#f59e0b', '<path d="M7 3.5h10v5a5 5 0 0 1-10 0zM10.5 14h3v3.5h-3zM7.5 18h9v2.5h-9z"/><path fill="none" stroke="currentColor" stroke-width="1.8" d="M7 5.5H4v1.5a3 3 0 0 0 3 3M17 5.5h3v1.5a3 3 0 0 1-3 3"/>'],
  };
  const ICON_OPTIONS = Object.entries(ICONS).map(([k, v]) => [k, v[0]]).concat([['image', 'Your own picture']]);

  /** The collectible's look: one of the icons, or the course's own picture. */
  function iconEl(doc, look, cls) {
    const l = look || {};
    const img = l.icon === 'image' && RU.safeUrl(l.image, 'image');
    if (img) return el(doc, 'span', { class: 'ru-lf-ico ' + (cls || ''), 'aria-hidden': 'true' }, [el(doc, 'img', { src: img, alt: '', draggable: 'false' })]);
    const def = ICONS[l.icon] || ICONS.heart;
    const span = el(doc, 'span', { class: 'ru-lf-ico ' + (cls || ''), 'aria-hidden': 'true', style: 'color:' + def[1] });
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor">' + def[2] + '</svg>';
    return span;
  }
  const nameOf = (look) => {
    const l = look || {};
    if (l.icon === 'image') return (l.name || 'life').trim() || 'life';
    return (l.name || (ICONS[l.icon] || ICONS.heart)[0]).toLowerCase();
  };
  /** The course's lives settings, for blocks to match (set by the editor and the runtime). */
  const courseLook = () => RU._livesLook || {};

  // ---------------------------------------------------------------- progress
  const read = (win, key) => (RU.progress ? (RU.progress.read(win, key).lives || null) : null);
  const save = (win, key, fn) => RU.progress && RU.progress.update(win, key, (p) => { p.lives = p.lives || { count: 0, got: {}, resolved: {}, counted: {} }; fn(p.lives); });

  /** Start a course's lives again: count back to the start, nothing collected, counted or decided. */
  function resetLives(win, key, start) {
    save(win, key, (l) => { l.count = start || 0; l.got = {}; l.resolved = {}; l.counted = {}; });
  }
  /** Reset lives in every course saved in this browser (the editor's "Reset test lives"). */
  function resetAllLives(win) {
    let n = 0;
    try {
      const prefix = (RU.PROGRESS_PREFIX || 'riseup:progress:');
      for (let i = win.localStorage.length - 1; i >= 0; i--) {
        const k = win.localStorage.key(i);
        if (!k || k.indexOf(prefix) !== 0) continue;
        const p = JSON.parse(win.localStorage.getItem(k) || '{}');
        if (!p.lives) continue;
        delete p.lives;
        win.localStorage.setItem(k, JSON.stringify(p));
        n++;
      }
    } catch (e) { /* storage blocked */ }
    return n;
  }

  // ================================================================== the lives display
  function startLives(doc, cfg, opts) {
    const c = Object.assign({ enabled: false, mode: 'collect', start: 0, max: 5, icon: 'heart', image: '', name: '', display: 'row', corner: 'tr', earnRight: false, loseWrong: false, outActions: 'both', title: 'Lives' }, cfg || {});
    if (!c.enabled) return { stop() {} };
    const win = doc.defaultView;
    const key = (opts && opts.courseKey) || '';
    const still = reducedMotion(win);
    const max = Math.max(1, Math.min(20, parseInt(c.max, 10) || 5));
    const start = Math.max(0, Math.min(max, parseInt(c.start, 10) || 0));
    const losing = c.mode === 'lose';
    RU._livesLook = c;

    let state = read(win, key);
    if (!state) { save(win, key, (l) => { l.count = start; }); state = read(win, key) || { count: start, got: {}, resolved: {}, counted: {} }; }
    let count = Math.max(0, Math.min(max, Number(state.count) || 0));

    // ---------- display
    const style = el(doc, 'style', { id: 'riseup-lives-style' });
    style.textContent = HUD_CSS;
    (doc.head || doc.documentElement).appendChild(style);
    const display = c.display === 'counter' || max > 10 ? 'counter' : c.display === 'chip' ? 'chip' : 'row';
    const corner = ['tl', 'tr', 'bl', 'br'].includes(c.corner) ? c.corner : 'tr';
    const live = el(doc, 'span', { class: 'ru-lv-sr', 'aria-live': 'polite' });
    const hud = el(doc, 'div', { class: 'ru-lv ru-lv-' + display + ' ru-lv-at-' + corner, role: 'status', 'data-riseup-ignore': '' });
    doc.body.appendChild(hud);
    doc.body.appendChild(live);
    const label = () => count + ' ' + nameOf(c) + (count === 1 ? '' : 's') + (losing || display !== 'row' ? '' : ' of ' + max);

    // In Rise's Preview (authors only), a Reset button starts the lives over so the
    // course can be tried again: collectables, challenges and counted activities.
    const preview = Boolean(opts && opts.preview);
    const resetBtn = el(doc, 'button', { type: 'button', class: 'ru-lv-reset', title: 'Start the lives again (only shown in Preview)', 'aria-label': 'Reset lives (Preview only)' }, ['\u21ba Reset']);
    resetBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      resetLives(win, key, start);
      try { win.location.reload(); } catch (err) { setCount(start); }
    });
    function draw() {
      if (display === 'row') {
        hud.replaceChildren(...Array.from({ length: max }, (_, i) => iconEl(doc, c, i < count ? 'is-on' : 'is-off')));
      } else if (display === 'counter') {
        hud.replaceChildren(el(doc, 'span', { class: 'ru-lv-disc' }, [iconEl(doc, c)]), el(doc, 'span', { class: 'ru-lv-num' }, [el(doc, 'small', { text: c.title || 'Lives' }), String(count) + (losing ? '' : ' / ' + max)]));
      } else {
        hud.replaceChildren(el(doc, 'span', { class: 'ru-lv-disc' }, [iconEl(doc, c)]), el(doc, 'span', { class: 'ru-lv-num' }, [el(doc, 'small', { text: c.title || 'Lives' }),
          el(doc, 'span', { class: 'ru-lv-mini' }, Array.from({ length: max }, (_, i) => iconEl(doc, c, i < count ? 'is-on' : 'is-off')))]));
      }
      hud.setAttribute('aria-label', (c.title || 'Lives') + ': ' + label());
      if (preview) hud.appendChild(resetBtn);
      doc.dispatchEvent(new win.CustomEvent('riseup:lives', { detail: { count, max } }));
    }
    function bump(cls) { if (still) return; hud.classList.remove('is-shake', 'is-gain'); void hud.offsetWidth; hud.classList.add(cls); }
    function float(text, cls) {
      if (still) return;
      const r = hud.getBoundingClientRect();
      const d = el(doc, 'div', { class: 'ru-lv-delta ' + cls, text, 'aria-hidden': 'true', style: 'left:' + (r.left + r.width / 2 - 16) + 'px;top:' + (r.top - 8) + 'px' });
      doc.body.appendChild(d);
      win.setTimeout(() => d.remove(), 1300);
    }
    function fly(from, then) {
      if (still || !from || !from.getBoundingClientRect) return then();
      const a = from.getBoundingClientRect();
      const b = hud.getBoundingClientRect();
      const f = el(doc, 'div', { class: 'ru-lv-flyer', style: 'left:' + (a.left + a.width / 2 - 22) + 'px;top:' + (a.top + a.height / 2 - 22) + 'px' }, [iconEl(doc, c)]);
      doc.body.appendChild(f);
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
        f.style.transform = 'translate(' + (b.left + b.width / 2 - a.left - a.width / 2) + 'px,' + (b.top + b.height / 2 - a.top - a.height / 2) + 'px) scale(.55)';
        f.style.opacity = '.3';
      }));
      win.setTimeout(() => { f.remove(); then(); }, 850);
    }
    function setCount(n) { count = Math.max(0, Math.min(max, n)); save(win, key, (l) => { l.count = count; }); draw(); }
    function gain(n, from) {
      fly(from, () => {
        if (count >= max) { float('Full', 'is-plus'); live.textContent = 'Your ' + nameOf(c) + 's are full.'; return; }
        setCount(count + n);
        bump('is-gain');
        float('+' + n, 'is-plus');
        live.textContent = 'You gained a ' + nameOf(c) + '. ' + label() + '.';
      });
    }
    function lose(n) {
      if (count <= 0) return;
      setCount(count - n);
      bump('is-shake');
      float('\u2212' + n, 'is-minus');
      live.textContent = 'You lost a ' + nameOf(c) + '. ' + label() + '.';
      if (losing && count === 0) { if (still) gameOver(); else win.setTimeout(gameOver, 900); }
    }

    // ---------- out of lives
    let over = null;
    function gameOver() {
      if (over) return;
      const refill = () => { close(); setCount(start || 1); bump('is-gain'); };
      const restart = () => { close(); setCount(start || 1); win.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' }); };
      const acts = [];
      if (c.outActions !== 'restart') acts.push(el(doc, 'button', { type: 'button', class: 'ru-lv-btn', text: 'Refill and carry on', onclick: refill }));
      if (c.outActions !== 'refill') acts.push(el(doc, 'button', { type: 'button', class: 'ru-lv-btn' + (acts.length ? ' is-ghost' : ''), text: 'Back to the start of the lesson', onclick: restart }));
      over = el(doc, 'div', { class: 'ru-lv-over', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ru-lv-over-t', 'data-riseup-ignore': '' }, [
        el(doc, 'div', { class: 'ru-lv-card' }, [iconEl(doc, c, 'ru-lv-big'), el(doc, 'h2', { id: 'ru-lv-over-t', text: 'Out of ' + nameOf(c) + 's' }),
          el(doc, 'p', { text: c.outText || 'Have another look at this lesson, then try again.' }), el(doc, 'div', { class: 'ru-lv-acts' }, acts)])]);
      doc.body.appendChild(over);
      acts[0].focus();
      function close() { over.remove(); over = null; }
    }

    // ---------- rules
    const onLife = (e) => {
      const d = e.detail || {};
      if (!d.id) return;
      const s = read(win, key) || {};
      if (s.got && s.got[d.id]) return;
      save(win, key, (l) => { l.got = l.got || {}; l.got[d.id] = true; });
      gain(Math.max(1, Math.min(5, parseInt(d.amount, 10) || 1)), d.from);
      doc.dispatchEvent(new win.CustomEvent('riseup:life-collected', { detail: { id: d.id } }));
    };
    const onScore = (e) => {
      const d = e.detail || {};
      if (!d.id || !d.max) return;
      const right = d.score >= d.max;
      const s = read(win, key) || {};
      const node = doc.querySelector('[data-riseup-component="' + String(d.id).replace(/["\\]/g, '') + '"]');
      // A challenge just before this activity decides, once.
      if (node) {
        const chals = Array.from(doc.querySelectorAll('[data-riseup-chal]')).filter((ch) => ch.compareDocumentPosition(node) & 4);
        const chal = chals[chals.length - 1];
        const cid = chal && chal.getAttribute('data-riseup-chal');
        if (cid && !(s.resolved && s.resolved[cid])) {
          const stakes = chal.getAttribute('data-stakes') || 'both';
          const result = right ? (stakes !== 'lose' ? 'won' : 'kept') : (stakes !== 'win' ? 'lost' : 'missed');
          save(win, key, (l) => { l.resolved = l.resolved || {}; l.resolved[cid] = result; l.counted = l.counted || {}; l.counted[d.id] = true; });
          if (result === 'won') gain(1, chal.querySelector('.ru-lf-ico') || chal);
          if (result === 'lost') lose(1);
          doc.dispatchEvent(new win.CustomEvent('riseup:life-challenge', { detail: { id: cid, result } }));
          return;
        }
      }
      if (s.counted && s.counted[d.id]) return;
      save(win, key, (l) => { l.counted = l.counted || {}; l.counted[d.id] = true; });
      if (right && c.earnRight) gain(1, node);
      if (!right && (c.loseWrong || losing)) lose(1);
    };
    doc.addEventListener('riseup:life', onLife);
    doc.addEventListener('riseup:score', onScore);

    // ---------- the chip can be dragged, and remembers where
    let unbindDrag = () => {};
    if (display === 'chip') {
      const posKey = 'riseup:livespos:' + key;
      let x0 = 0, y0 = 0, l0 = 0, t0 = 0, moved = false;
      try { const p = JSON.parse(win.localStorage.getItem(posKey) || 'null'); if (p) { hud.style.left = p.x + 'px'; hud.style.top = p.y + 'px'; hud.classList.add('is-placed'); } } catch (e) { /* default corner */ }
      const down = (e) => { const r = hud.getBoundingClientRect(); x0 = e.clientX; y0 = e.clientY; l0 = r.left; t0 = r.top; moved = false; hud.setPointerCapture(e.pointerId); hud.classList.add('is-dragging'); };
      const move = (e) => {
        if (!hud.classList.contains('is-dragging')) return;
        const x = Math.max(4, Math.min(win.innerWidth - hud.offsetWidth - 4, l0 + e.clientX - x0));
        const y = Math.max(4, Math.min(win.innerHeight - hud.offsetHeight - 4, t0 + e.clientY - y0));
        moved = moved || Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 3;
        hud.classList.add('is-placed'); hud.style.left = x + 'px'; hud.style.top = y + 'px';
      };
      const up = () => { if (!hud.classList.contains('is-dragging')) return; hud.classList.remove('is-dragging'); if (moved) try { win.localStorage.setItem(posKey, JSON.stringify({ x: parseFloat(hud.style.left), y: parseFloat(hud.style.top) })); } catch (e) { /* not kept */ } };
      hud.addEventListener('pointerdown', down); hud.addEventListener('pointermove', move); hud.addEventListener('pointerup', up); hud.addEventListener('pointercancel', up);
      hud.title = 'Drag to move';
      unbindDrag = () => {};
    }

    draw();
    return {
      get count() { return count; },
      stop() {
        doc.removeEventListener('riseup:life', onLife);
        doc.removeEventListener('riseup:score', onScore);
        unbindDrag();
        hud.remove(); live.remove(); style.remove();
        if (over) over.remove();
      },
    };
  }

  const HUD_CSS = `
.ru-lv { position: fixed; z-index: 2147483040; display: flex; align-items: center; gap: 4px; font: 14px/1.2 var(--ru-body-font, system-ui, -apple-system, "Segoe UI", sans-serif); color: #1f2329; user-select: none; }
.ru-lv-at-tr { top: 72px; right: 18px; } .ru-lv-at-tl { top: 72px; left: 18px; } .ru-lv-at-br { bottom: 18px; right: 18px; } .ru-lv-at-bl { bottom: 18px; left: 18px; }
.ru-lv.is-placed { right: auto; bottom: auto; }
.ru-lv .ru-lf-ico { display: inline-grid; place-items: center; width: 26px; height: 26px; transition: transform .3s, filter .3s, opacity .3s; }
.ru-lv .ru-lf-ico svg, .ru-lv .ru-lf-ico img { width: 100%; height: 100%; object-fit: contain; }
.ru-lv .ru-lf-ico.is-off { filter: grayscale(1); opacity: .25; }
.ru-lv-reset { margin-left: 8px; padding: 4px 10px; border: 1px dashed #9ca3af; border-radius: 999px; background: #fff; color: #374151; font: 700 12px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif; cursor: pointer; white-space: nowrap; }
.ru-lv-reset:hover { border-style: solid; border-color: #374151; }
.ru-lv-reset:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.ru-lv-row { padding: 7px 11px; border-radius: 999px; background: #fff; box-shadow: 0 8px 24px rgba(0,0,0,.14), 0 0 0 1px rgba(0,0,0,.04); }
.ru-lv-counter { gap: 8px; padding: 6px 16px 6px 6px; border-radius: 999px; background: #1f2329; color: #fff; font-weight: 800; font-size: 18px; box-shadow: 0 10px 28px rgba(0,0,0,.25); }
.ru-lv-chip { gap: 10px; padding: 8px 14px 8px 8px; border-radius: 999px; background: #fff; font-weight: 800; box-shadow: 0 10px 30px rgba(0,0,0,.2), 0 0 0 1px rgba(0,0,0,.05); cursor: grab; touch-action: none; }
.ru-lv-chip.is-dragging { cursor: grabbing; }
.ru-lv-disc { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: rgba(127,127,127,.15); }
.ru-lv-chip .ru-lv-disc { background: var(--ru-accent, #0d9488); }
.ru-lv-num small { display: block; font-size: 11px; font-weight: 600; opacity: .65; text-transform: uppercase; letter-spacing: .08em; }
.ru-lv-mini { display: flex; gap: 2px; margin-top: 2px; }
.ru-lv-mini .ru-lf-ico { width: 15px; height: 15px; }
.ru-lv.is-shake { animation: ru-lv-shake .5s; }
.ru-lv.is-gain { animation: ru-lv-gain .6s cubic-bezier(.2,.8,.2,1.4); }
@keyframes ru-lv-shake { 20%, 60% { transform: translateX(-6px); } 40%, 80% { transform: translateX(6px); } }
@keyframes ru-lv-gain { 40% { transform: scale(1.15); } }
.ru-lv-delta { position: fixed; z-index: 2147483041; font: 800 18px/1 system-ui, sans-serif; pointer-events: none; animation: ru-lv-delta 1.2s ease forwards; }
.ru-lv-delta.is-minus { color: #ef4444; } .ru-lv-delta.is-plus { color: #16a34a; }
@keyframes ru-lv-delta { to { opacity: 0; transform: translateY(-30px); } }
.ru-lv-flyer { position: fixed; z-index: 2147483042; width: 44px; height: 44px; pointer-events: none; transition: transform .8s cubic-bezier(.5,-.3,.3,1), opacity .8s; }
.ru-lv-flyer .ru-lf-ico, .ru-lv-flyer svg, .ru-lv-flyer img { width: 100%; height: 100%; display: block; }
.ru-lv-sr { position: fixed; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.ru-lv-over { position: fixed; inset: 0; z-index: 2147483045; display: grid; place-items: center; background: rgba(15,18,24,.55); backdrop-filter: blur(3px); font: 15px/1.5 var(--ru-body-font, system-ui, sans-serif); }
.ru-lv-card { width: min(420px, calc(100% - 32px)); padding: 28px 26px 22px; border-radius: 20px; background: #fff; color: #1f2329; text-align: center; animation: ru-lv-pop .5s cubic-bezier(.34,1.56,.64,1); }
@keyframes ru-lv-pop { from { transform: scale(.85); opacity: 0; } }
.ru-lv-card .ru-lv-big { display: block; width: 68px; height: 68px; margin: 0 auto 6px; }
.ru-lv-card .ru-lv-big svg, .ru-lv-card .ru-lv-big img { width: 100%; height: 100%; }
.ru-lv-card h2 { margin: 0 0 6px; font-size: 22px; }
.ru-lv-card p { margin: 0 0 18px; color: #6b7280; }
.ru-lv-acts { display: flex; flex-direction: column; gap: 10px; align-items: center; }
.ru-lv-btn { padding: 10px 20px; border-radius: 999px; border: 0; background: #1f2329; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
.ru-lv-btn.is-ghost { background: #fff; color: #1f2329; border: 1.5px solid #e5e7eb; }
.ru-lv-btn:focus-visible { outline: 3px solid var(--ru-accent, #0d9488); outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) { .ru-lv, .ru-lv *, .ru-lv-card { animation: none !important; transition: none !important; } }
@media (max-width: 600px) { .ru-lv-at-tr, .ru-lv-at-tl { top: 64px; } .ru-lv .ru-lf-ico { width: 22px; height: 22px; } }
`;

  // ================================================================== Collectable
  const LOOK_FIELDS = [
    { key: 'icon', label: 'What to collect', type: 'select', options: [['', 'The course’s collectable (set under Lives)']].concat(ICON_OPTIONS) },
    { key: 'image', label: 'Your own picture (when What to collect is Your own picture)', type: 'image' },
  ];
  const lookFor = (d) => (d.icon ? { icon: d.icon, image: d.image, name: d.icon === 'image' ? courseLook().name : '' } : courseLook());

  TYPES.lifepickup = {
    label: 'Collectable', kind: 'interactive',
    description: 'A heart, star, coin or other item for learners to collect, in the lesson or floating over the page when they reach this point. It adds to their lives.',
    fields: [
      { key: 'placement', label: 'Where it appears', type: 'select', options: [['float', 'Floating over the page when learners reach this point'], ['inline', 'In the lesson']] },
      { key: 'side', label: 'Side of the screen (floating)', type: 'select', options: [['right', 'Right'], ['left', 'Left'], ['centre', 'Bottom centre']] },
      { key: 'text', label: 'Message', type: 'text', placeholder: 'You found a heart! Select it to collect it.' },
      { key: 'amount', label: 'Lives it gives', type: 'number', min: 1, max: 5 },
      ...LOOK_FIELDS,
    ],
    defaults: () => ({ placement: 'float', side: 'right', text: '', amount: 1, icon: '', image: '' }),
    render(doc, d, ctx) {
      const win = doc.defaultView;
      const still = Boolean(ctx && ctx.static);
      const id = (ctx && ctx.id) || 'pickup';
      const look = lookFor(d);
      const name = nameOf(look);
      const text = d.text || 'You found a ' + name + '! Select it to collect it.';
      const amount = Math.max(1, Math.min(5, parseInt(d.amount, 10) || 1));
      const floating = d.placement !== 'inline';
      const key = ctx && ctx.courseKey;
      const isGot = () => { const s = win && !still ? read(win, key) : null; return Boolean(s && s.got && s.got[id]); };

      const item = el(doc, 'button', { type: 'button', class: 'ru-lf-item', 'aria-label': 'Collect the ' + name + (amount > 1 ? ' (' + amount + ' lives)' : '') }, [iconEl(doc, look), el(doc, 'span', { class: 'ru-lf-glint', 'aria-hidden': 'true' })]);
      const msg = el(doc, 'p', { class: 'ru-lf-msg', text });
      const card = el(doc, 'div', { class: 'ru-lf-card' + (floating ? ' is-floating ru-lf-side-' + (['left', 'centre'].includes(d.side) ? d.side : 'right') : ''), 'data-riseup-pickup': id }, [item, msg]);
      const done = () => {
        card.classList.add('is-got');
        item.disabled = true;
        msg.textContent = 'Collected. Nice work!';
      };
      item.addEventListener('click', () => {
        if (card.classList.contains('is-got')) return;
        if (still) return;
        doc.dispatchEvent(new win.CustomEvent('riseup:life', { detail: { id, amount, from: item } }));
        if (!RU._livesLook || !RU._livesLook.enabled) done(); // no lives display: still feels collected
      });
      if (win && !still) doc.addEventListener('riseup:life-collected', (e) => { if (e.detail && e.detail.id === id) { done(); if (floating) win.setTimeout(() => card.classList.add('is-away'), 1200); } });
      if (isGot()) done();

      if (!floating || still) {
        // In the editor a floating collectable shows where it is, with a note.
        const wrap = el(doc, 'section', { class: 'ru-lf ru-lf-inline' }, [card]);
        if (floating && still) wrap.appendChild(el(doc, 'p', { class: 'ru-lf-note', text: 'Floats over the page (' + (d.side || 'right') + ') when learners reach this point.' }));
        if (floating && still) card.classList.remove('is-floating');
        if (!still) onVisible(win, wrap, () => wrap.classList.add('is-in'));
        else wrap.classList.add('is-in');
        return wrap;
      }

      // Floating: an invisible marker in the lesson; the item floats over the page while it is near.
      const anchor = el(doc, 'section', { class: 'ru-lf ru-lf-anchor', 'aria-hidden': 'true' });
      card.classList.add('ru-c');
      let shown = false;
      const show = (on) => {
        if (on === shown || card.classList.contains('is-away')) return;
        shown = on;
        if (on && !card.isConnected) doc.body.appendChild(card);
        card.classList.toggle('is-shown', on);
      };
      if (win && win.IntersectionObserver && !isGot()) {
        const io = new win.IntersectionObserver((es) => es.forEach((e) => show(e.isIntersecting)), { rootMargin: '0px 0px -25% 0px' });
        io.observe(anchor);
        const tidy = win.setInterval(() => {
          if (anchor.isConnected) return;
          // The lesson changed: take the floating item away too.
          if (anchor._seen) { io.disconnect(); win.clearInterval(tidy); card.remove(); }
        }, 1500);
        win.setTimeout(() => { anchor._seen = true; }, 0);
      }
      return anchor;
    },
  };

  // ================================================================== Win-or-lose challenge
  TYPES.lifechallenge = {
    label: 'Win or lose a life', kind: 'interactive',
    description: 'A banner telling learners the next activity is a challenge: get it right to win a life, wrong to lose one.',
    fields: [
      { key: 'title', label: 'Title', type: 'text', placeholder: 'Challenge ahead' },
      { key: 'text', label: 'Message', type: 'textarea' },
      { key: 'stakes', label: 'What is at stake', type: 'select', options: [['both', 'Win a life if right, lose one if wrong'], ['win', 'Win a life if right'], ['lose', 'Lose a life if wrong']] },
      ...LOOK_FIELDS,
    ],
    defaults: () => ({ title: 'Challenge ahead', text: '', stakes: 'both', icon: '', image: '' }),
    render(doc, d, ctx) {
      const win = doc.defaultView;
      const still = Boolean(ctx && ctx.static);
      const id = (ctx && ctx.id) || 'challenge';
      const look = lookFor(d);
      const name = nameOf(look);
      const stakes = ['win', 'lose'].includes(d.stakes) ? d.stakes : 'both';
      const auto = stakes === 'both' ? 'Get the next activity right to win a ' + name + '. Get it wrong and you’ll lose one.'
        : stakes === 'win' ? 'Get the next activity right to win a ' + name + '.' : 'Careful: get the next activity wrong and you’ll lose a ' + name + '.';
      const text = el(doc, 'p', { class: 'ru-lfc-text', text: d.text || auto });
      const result = el(doc, 'p', { class: 'ru-lfc-result', 'aria-live': 'polite' });
      const badges = el(doc, 'span', { class: 'ru-lfc-badges', 'aria-hidden': 'true' }, [
        stakes !== 'lose' ? el(doc, 'span', { class: 'ru-lfc-b is-win', text: '+1' }) : null,
        stakes !== 'win' ? el(doc, 'span', { class: 'ru-lfc-b is-lose', text: '\u22121' }) : null,
      ]);
      const node = el(doc, 'section', { class: 'ru-lfc', 'data-riseup-chal': id, 'data-stakes': stakes }, [
        el(doc, 'span', { class: 'ru-lfc-icon' }, [iconEl(doc, look), badges]),
        el(doc, 'div', { class: 'ru-lfc-body' }, [el(doc, 'h3', { class: 'ru-lfc-title', text: d.title || 'Challenge ahead' }), text, result]),
      ]);
      const showResult = (r) => {
        node.classList.add('is-done', 'is-' + r);
        result.textContent = r === 'won' ? 'You won a ' + name + '!' : r === 'lost' ? 'You lost a ' + name + '. Keep going!' : r === 'kept' ? 'Well done: you kept your ' + name + 's.' : 'No ' + name + ' this time.';
      };
      if (win && !still) {
        const s = read(win, ctx && ctx.courseKey);
        if (s && s.resolved && s.resolved[id]) showResult(s.resolved[id]);
        doc.addEventListener('riseup:life-challenge', (e) => { if (e.detail && e.detail.id === id) showResult(e.detail.result); });
        onVisible(win, node, () => node.classList.add('is-in'));
      } else node.classList.add('is-in');
      return node;
    },
  };

  const BLOCK_CSS = `
/* ===== Collectables and challenges ===== */
.ru-c .ru-lf-ico { display: inline-grid; place-items: center; width: 100%; height: 100%; }
.ru-c .ru-lf-ico svg, .ru-c .ru-lf-ico img { width: 100%; height: 100%; object-fit: contain; display: block; }
.ru-c .ru-lf-inline { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.ru-c .ru-lf-card { display: flex; align-items: center; gap: 16px; padding: 14px 22px 14px 14px; border-radius: 18px; background: var(--ru-card); box-shadow: 0 10px 30px rgba(0,0,0,.12), 0 0 0 1px rgba(0,0,0,.04); }
.ru-c .ru-lf-item { position: relative; flex: none; width: 64px; height: 64px; padding: 0; border: 0; background: none; cursor: pointer; animation: ru-lf-bob 2.4s ease-in-out infinite; filter: drop-shadow(0 6px 10px rgba(0,0,0,.18)); }
.ru-c .ru-lf-item:hover { transform: scale(1.1); animation-play-state: paused; }
.ru-c .ru-lf-item:focus-visible { outline: 3px solid var(--ru-accent); outline-offset: 4px; border-radius: 12px; }
.ru-c .ru-lf-glint { position: absolute; inset: -6px; border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,.7), transparent 60%); opacity: 0; animation: ru-lf-glint 2.4s ease-in-out infinite; pointer-events: none; }
@keyframes ru-lf-bob { 50% { transform: translateY(-7px) rotate(4deg); } }
@keyframes ru-lf-glint { 0%, 70%, 100% { opacity: 0; transform: scale(.6); } 80% { opacity: .9; transform: scale(1); } }
.ru-c .ru-lf-msg { margin: 0; font-weight: 700; color: var(--ru-ink); max-width: 260px; }
.ru-c .ru-lf-card.is-got .ru-lf-item { animation: none; opacity: .3; filter: grayscale(1); cursor: default; }
.ru-c .ru-lf-note { margin: 0; font-size: .8em; color: var(--ru-muted); }
.ru-c .ru-lf-inline .ru-lf-card { transform: scale(.7); opacity: 0; transition: transform .6s cubic-bezier(.34,1.56,.64,1), opacity .4s; }
.ru-c .ru-lf-inline.is-in .ru-lf-card { transform: none; opacity: 1; }
.ru-c .ru-lf-anchor { height: 1px; }
/* Floating over the page */
.ru-c.ru-lf-card.is-floating { position: fixed; z-index: 2147483030; top: 50%; max-width: min(340px, calc(100vw - 32px)); opacity: 0; pointer-events: none; transition: transform .6s cubic-bezier(.34,1.56,.64,1), opacity .4s; font: 15px/1.4 var(--ru-body-font, system-ui, sans-serif); }
.ru-c.ru-lf-side-right { right: 20px; transform: translate(120%, -50%); }
.ru-c.ru-lf-side-left { left: 20px; transform: translate(-120%, -50%); }
.ru-c.ru-lf-side-centre { left: 50%; top: auto; bottom: 24px; transform: translate(-50%, 140%); }
.ru-c.ru-lf-card.is-floating.is-shown { opacity: 1; pointer-events: auto; }
.ru-c.ru-lf-side-right.is-shown, .ru-c.ru-lf-side-left.is-shown { transform: translate(0, -50%); }
.ru-c.ru-lf-side-centre.is-shown { transform: translate(-50%, 0); }
.ru-c.ru-lf-card.is-floating.is-away { opacity: 0 !important; pointer-events: none !important; }
/* Challenge banner */
.ru-c .ru-lfc { display: flex; align-items: center; gap: 20px; padding: 20px 24px; border-radius: calc(var(--ru-radius) + 4px); background: var(--ru-card); border: 2px dashed color-mix(in srgb, var(--ru-accent) 45%, var(--ru-line)); transition: transform .6s cubic-bezier(.34,1.56,.64,1), opacity .5s; }
.ru-c .ru-lfc:not(.is-in) { transform: scale(.92); opacity: 0; }
.ru-c .ru-lfc-icon { position: relative; flex: none; width: 64px; height: 64px; animation: ru-lfc-beat 1.8s ease-in-out infinite; }
@keyframes ru-lfc-beat { 0%, 100% { transform: scale(1); } 12% { transform: scale(1.12); } 24% { transform: scale(1); } 36% { transform: scale(1.08); } }
.ru-c .ru-lfc-badges { position: absolute; right: -14px; bottom: -6px; display: flex; flex-direction: column; gap: 3px; }
.ru-c .ru-lfc-b { padding: 1px 7px; border-radius: 999px; font: 800 12px/1.5 system-ui, sans-serif; color: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.2); }
.ru-c .ru-lfc-b.is-win { background: #16a34a; } .ru-c .ru-lfc-b.is-lose { background: #ef4444; }
.ru-c .ru-lfc-title { margin: 0 0 4px; font-family: var(--ru-heading-font, inherit); font-size: 1.15em; font-weight: 800; color: var(--ru-ink); }
.ru-c .ru-lfc-text { margin: 0; color: var(--ru-muted); }
.ru-c .ru-lfc-result { margin: 6px 0 0; font-weight: 800; }
.ru-c .ru-lfc-result:empty { display: none; }
.ru-c .ru-lfc.is-done { border-style: solid; }
.ru-c .ru-lfc.is-done .ru-lfc-icon { animation: none; }
.ru-c .ru-lfc.is-won { border-color: #16a34a; } .ru-c .ru-lfc.is-won .ru-lfc-result { color: #16a34a; }
.ru-c .ru-lfc.is-lost { border-color: #ef4444; } .ru-c .ru-lfc.is-lost .ru-lfc-result { color: #ef4444; }
.ru-c .ru-lfc.is-lost .ru-lfc-icon { filter: grayscale(1); opacity: .5; }
@media (max-width: 560px) { .ru-c .ru-lfc { flex-direction: column; text-align: center; } }
@media (prefers-reduced-motion: reduce) { .ru-c .ru-lf-item, .ru-c .ru-lf-glint, .ru-c .ru-lfc-icon { animation: none !important; } .ru-c .ru-lf-card, .ru-c .ru-lfc { transition: none !important; } }
`;
  RU.COMPONENT_CSS += BLOCK_CSS;
  return { startLives, resetLives, resetAllLives, LIFE_ICONS: ICON_OPTIONS };
});
