/*
 * RiseUp blocks, part 5: dividers. Page dividers (12 styles), button dividers
 * (10 styles, clickable) and scroll-down dividers (20 styles). They animate on
 * when learners reach them, keep a gentle animation going while they are on
 * screen, and stop for good once learners have scrolled past. Learners who ask
 * for reduced motion see them still, with the cue always visible.
 * Load after components.js.
 */
(function (root, factory) {
  const deps = typeof module === 'object' && module.exports ? require('./components.js') : root.RiseUp;
  const api = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RiseUp = Object.assign(root.RiseUp || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (RU) {
  const TYPES = RU.TYPES;
  const el = RU._el;
  const onVisible = RU._onVisible;
  const reducedMotion = RU._reducedMotion;
  const safeColor = RU._safeColor;
  const svgNS = 'http://www.w3.org/2000/svg';

  /** Artwork drawn twice, side by side, so it can drift endlessly without a gap. */
  const twice = (shapes) => '<g>' + shapes + '</g><g transform="translate(1200 0)">' + shapes + '</g>';

  /** An element from SVG markup that RiseUp writes itself. */
  function svg(doc, markup, cls) {
    const span = el(doc, 'span', { class: cls || 'ru-dvx-svg', 'aria-hidden': 'true' });
    span.innerHTML = markup;
    return span;
  }

  /**
   * Animate on when reached; keep moving while on screen; stop for good once
   * the learner has scrolled past (the block is above the screen).
   */
  function liven(win, node, still) {
    if (still || !win || !win.IntersectionObserver) { node.classList.add('is-in', 'is-still'); return; }
    onVisible(win, node, () => node.classList.add('is-in'));
    const io = new win.IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) node.classList.add('is-live');
        else {
          node.classList.remove('is-live');
          if (e.boundingClientRect.bottom < 0 && node.classList.contains('is-in')) { node.classList.add('is-past'); io.disconnect(); }
        }
      }
    }, { threshold: 0 });
    io.observe(node);
  }

  /** Smoothly take the learner to the next block after this one. */
  function scrollOn(doc, node) {
    const win = doc.defaultView;
    const behavior = reducedMotion(win) ? 'auto' : 'smooth';
    const here = node.closest('[data-block-id], .block-wrapper, .blocks-renderer__item, section.blocks-lesson > *') || node.closest('.ru-c') || node;
    let next = here.nextElementSibling;
    while (next && (!next.getClientRects().length || next.getAttribute('aria-hidden') === 'true')) next = next.nextElementSibling;
    if (next && next.scrollIntoView) next.scrollIntoView({ behavior, block: 'start' });
    else if (win && win.scrollBy) win.scrollBy({ top: win.innerHeight * 0.8, behavior });
  }

  /** Colour settings shared by all dividers, as CSS variables. */
  const COLOUR_FIELDS = [
    { key: 'color1', label: 'Main colour (blank for the course colour)', type: 'color' },
    { key: 'color2', label: 'Second colour (blank for the text colour)', type: 'color' },
  ];
  function colourVars(d) {
    const out = [];
    const a = safeColor(d.color1);
    const b = safeColor(d.color2);
    if (a) out.push('--dv-a:' + a, '--dv-a-ink:' + RU.inkFor(a));
    if (b) out.push('--dv-b:' + b, '--dv-b-ink:' + RU.inkFor(b));
    return out.join(';');
  }

  // ---------------------------------------------------------------- side lines
  /** A line either side of the centre piece, in one of several looks. */
  function side(doc, look, dir) {
    const s = el(doc, 'span', { class: 'ru-dvx-side ru-dvx-side-' + dir + ' ru-dvx-l-' + look, 'aria-hidden': 'true' });
    if (look === 'dotsgrow') for (let k = 0; k < 9; k++) s.appendChild(el(doc, 'i', { style: '--k:' + (dir === 'l' ? k : 8 - k) }));
    if (look === 'dashdot') s.append(...(dir === 'l' ? [el(doc, 'i', { class: 'ru-dvx-dd-dash' }), el(doc, 'i', { class: 'ru-dvx-dd-dots' })] : [el(doc, 'i', { class: 'ru-dvx-dd-dots' }), el(doc, 'i', { class: 'ru-dvx-dd-dash' })]));
    return s;
  }
  const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l7 7 7-7"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15M6 13l6 6 6-6"/></svg>';
  const RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';

  // ================================================================== Page dividers
  const PAGE_STYLES = [['rule', 'Minimal rule'], ['wave', 'Soft wave'], ['angle', 'Angular cut'], ['band', 'Gradient band'], ['dots', 'Dotted trail'],
    ['marker', 'Section marker'], ['organic', 'Organic shapes'], ['steps', 'Progress steps'], ['stitch', 'Dashed stitch'], ['bookend', 'Bookend accent'],
    ['flourish', 'Flourish'], ['diamond', 'Geometric diamonds']];

  TYPES.pagediv = {
    label: 'Page divider', kind: 'template',
    description: 'A divider between sections, in twelve styles, that animates on and moves gently while on screen.',
    fields: [
      { key: 'style', label: 'Style', type: 'select', options: PAGE_STYLES },
      { key: 'text', label: 'Label (Section marker)', type: 'text', placeholder: 'SECTION 02' },
      { key: 'steps', label: 'Number of steps (Progress steps)', type: 'number', min: 2, max: 8 },
      { key: 'current', label: 'Current step (Progress steps)', type: 'number', min: 1, max: 8 },
      { key: 'size', label: 'Height', type: 'select', options: [['medium', 'Medium'], ['small', 'Small'], ['large', 'Large']] },
      ...COLOUR_FIELDS,
    ],
    defaults: () => ({ style: 'rule', text: 'SECTION 02', steps: 4, current: 2, size: 'medium', color1: '', color2: '' }),
    render(doc, d, ctx) {
      const win = doc.defaultView;
      const style = PAGE_STYLES.some(([k]) => k === d.style) ? d.style : 'rule';
      const kids = [];
      if (style === 'rule') kids.push(side(doc, 'solid', 'l'), el(doc, 'span', { class: 'ru-dvx-dot', 'aria-hidden': 'true' }), side(doc, 'solid', 'r'));
      else if (style === 'wave') kids.push(svg(doc, '<svg viewBox="0 0 1200 60" preserveAspectRatio="none"><g class="ru-dvx-drift">' + twice('<path d="M0 34 C150 4 300 4 450 30 S750 58 900 30 S1150 6 1200 34 L1200 60 L0 60Z" class="ru-dvx-wv1"/><path d="M0 40 C200 20 350 56 600 38 S1000 24 1200 40 L1200 60 L0 60Z" class="ru-dvx-wv2"/>') + '</g></svg>', 'ru-dvx-svg ru-dvx-full'));
      else if (style === 'angle') kids.push(svg(doc, '<svg viewBox="0 0 1200 60" preserveAspectRatio="none"><polygon points="0,6 760,60 0,60" class="ru-dvx-fb"/><polygon class="ru-dvx-fa ru-dvx-tilt" points="460,60 1200,0 1200,60"/></svg>', 'ru-dvx-svg ru-dvx-full'));
      else if (style === 'band') kids.push(el(doc, 'span', { class: 'ru-dvx-band', 'aria-hidden': 'true' }));
      else if (style === 'dots') {
        const row = el(doc, 'span', { class: 'ru-dvx-dotrow', 'aria-hidden': 'true' });
        for (let k = 0; k < 21; k++) { const far = Math.abs(k - 10); row.appendChild(el(doc, 'i', { style: '--s:' + (1 - far * 0.075).toFixed(2) + ';--k:' + k })); }
        kids.push(row);
      } else if (style === 'marker') kids.push(side(doc, 'solid-b', 'l'), el(doc, 'span', { class: 'ru-dvx-pill', text: d.text || 'SECTION' }), side(doc, 'solid-b', 'r'));
      else if (style === 'organic') kids.push(svg(doc, '<svg viewBox="0 0 1200 70" preserveAspectRatio="none"><g class="ru-dvx-drift">' + twice('<path class="ru-dvx-org1" d="M0 70 C80 10 220 10 330 50 S520 70 600 70 L0 70Z M640 70 C760 40 900 0 1040 20 S1200 50 1200 70Z"/><path class="ru-dvx-org2" d="M260 70 C380 0 560 -4 700 36 S860 70 920 70Z"/>') + '</g></svg>', 'ru-dvx-svg ru-dvx-full'));
      else if (style === 'steps') {
        const n = Math.max(2, Math.min(8, parseInt(d.steps, 10) || 4));
        const cur = Math.max(1, Math.min(n, parseInt(d.current, 10) || 1));
        const row = el(doc, 'span', { class: 'ru-dvx-steps', 'aria-label': 'Step ' + cur + ' of ' + n, role: 'img' });
        for (let k = 1; k <= n; k++) {
          if (k > 1) row.appendChild(el(doc, 'span', { class: 'ru-dvx-steps-line' + (k <= cur ? ' is-done' : ''), style: '--k:' + k }));
          row.appendChild(el(doc, 'span', { class: 'ru-dvx-step' + (k < cur ? ' is-done' : k === cur ? ' is-now' : ''), style: '--k:' + k, text: String(k) }));
        }
        kids.push(row);
      } else if (style === 'stitch') kids.push(el(doc, 'span', { class: 'ru-dvx-stitch', 'aria-hidden': 'true' }, [el(doc, 'i'), el(doc, 'i')]));
      else if (style === 'bookend') kids.push(el(doc, 'span', { class: 'ru-dvx-bookend', 'aria-hidden': 'true' }, [el(doc, 'i'), el(doc, 'b'), el(doc, 'i')]));
      else if (style === 'flourish') kids.push(side(doc, 'fade', 'l'), svg(doc, '<svg viewBox="0 0 160 40" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path class="ru-dvx-draw" pathLength="1" d="M80 20 C70 6 52 6 50 18 C48 28 62 30 64 22 C66 15 56 14 56 20 M80 20 C90 6 108 6 110 18 C112 28 98 30 96 22 C94 15 104 14 104 20 M50 18 C36 30 20 22 6 20 M110 18 C124 30 140 22 154 20"/><path class="ru-dvx-draw ru-dvx-heart" pathLength="1" d="M80 30 l-5 -6 a3.5 3.5 0 0 1 5 -4 a3.5 3.5 0 0 1 5 4z" fill="currentColor"/></svg>', 'ru-dvx-svg ru-dvx-orn'), side(doc, 'fade', 'r'));
      else if (style === 'diamond') kids.push(svg(doc, '<svg viewBox="0 0 24 24"><path d="M2 12l10-6 10 6-10 6z" fill="none" stroke="currentColor" stroke-width="2"/></svg>', 'ru-dvx-svg ru-dvx-end'), side(doc, 'thin', 'l'),
        svg(doc, '<svg viewBox="0 0 60 24"><g class="ru-dvx-spin"><path d="M30 2l10 10-10 10-10-10z" fill="currentColor"/></g><path d="M8 12l6-5 6 5-6 5zM40 12l6-5 6 5-6 5z" fill="none" stroke="currentColor" stroke-width="2"/></svg>', 'ru-dvx-svg ru-dvx-gem'),
        side(doc, 'thin', 'r'), svg(doc, '<svg viewBox="0 0 24 24"><path d="M2 12l10-6 10 6-10 6z" fill="none" stroke="currentColor" stroke-width="2"/></svg>', 'ru-dvx-svg ru-dvx-end'));
      const node = el(doc, 'div', { class: 'ru-dvx ru-dvx-page ru-dvx-p-' + style + ' ru-dvx-' + (['small', 'large'].includes(d.size) ? d.size : 'medium'), role: style === 'steps' ? null : 'separator', style: colourVars(d) || null }, kids);
      liven(win, node, reducedMotion(win) || Boolean(ctx && ctx.static));
      return node;
    },
  };

  // ================================================================== Button dividers
  const BUTTON_STYLES = [['pill', 'Solid pill'], ['outline', 'Outline'], ['soft', 'Soft fill'], ['square', 'Square edge'], ['gradient', 'Gradient'],
    ['split', 'Split arrow'], ['card', 'Floating card'], ['linebreak', 'Line break'], ['chevron', 'Chevron'], ['double', 'Double border']];

  TYPES.btndiv = {
    label: 'Button divider', kind: 'template',
    description: 'A divider with a button in the middle, in ten styles. Selecting it takes learners down to the next block, or opens a link.',
    fields: [
      { key: 'style', label: 'Style', type: 'select', options: BUTTON_STYLES },
      { key: 'label', label: 'Button text', type: 'text', placeholder: 'Continue' },
      { key: 'action', label: 'When selected', type: 'select', options: [['next', 'Scroll down to the next block'], ['link', 'Open a web link']] },
      { key: 'url', label: 'Web link (when selected opens a link)', type: 'text', placeholder: 'https://' },
      ...COLOUR_FIELDS,
    ],
    defaults: () => ({ style: 'pill', label: 'Continue', action: 'next', url: '', color1: '', color2: '' }),
    render(doc, d, ctx) {
      const win = doc.defaultView;
      const style = BUTTON_STYLES.some(([k]) => k === d.style) ? d.style : 'pill';
      const label = d.label || 'Continue';
      const url = d.action === 'link' ? RU.safeUrl(d.url, 'link') : '';
      const arrow = ['split', 'linebreak', 'double'].includes(style);
      const inner = [el(doc, 'span', { class: 'ru-dvx-btn-text', text: label }), arrow ? svg(doc, RIGHT, 'ru-dvx-btn-arrow') : null];
      const btn = url
        ? el(doc, 'a', { class: 'ru-dvx-btn', href: url, target: '_blank', rel: 'noopener' }, inner)
        : el(doc, 'button', { type: 'button', class: 'ru-dvx-btn', 'aria-label': label + ' (go to the next part)' }, inner);
      if (!url) btn.addEventListener('click', () => scrollOn(doc, btn));
      const node = el(doc, 'div', { class: 'ru-dvx ru-dvx-button ru-dvx-b-' + style, style: colourVars(d) || null }, [side(doc, style === 'linebreak' ? 'solid' : 'thin', 'l'), btn, side(doc, style === 'linebreak' ? 'solid' : 'thin', 'r')]);
      liven(win, node, reducedMotion(win) || Boolean(ctx && ctx.static));
      return node;
    },
  };

  // ================================================================== Scroll-down dividers
  // Each style: the lines either side, the centre cue, and where the text sits.
  const SCROLL_STYLES = {
    chevron: ['Bouncing chevron', 'solid', 'chevron', 'above'],
    cascade: ['Cascading arrows', 'solid-b', 'cascade', 'above'],
    mouse: ['Mouse wheel', 'thin', 'mouse', 'above'],
    travel: ['Travelling dot', 'solid-b', 'travel', 'above'],
    ripple: ['Ripple arrow', 'solid', 'ripple', 'above'],
    tab: ['Sliding tab', 'bar', 'tab', 'above'],
    wave: ['Flowing wave', 'none', 'wave', 'above'],
    falling: ['Falling dots', 'solid-b', 'falling', 'above'],
    peek: ['Page peek', 'solid-b', 'peek', 'above'],
    drawn: ['Drawn arrow', 'none', 'drawn', 'above'],
    dip: ['Centre dip', 'solid', 'dip', 'below'],
    twin: ['Twin rules', 'double', 'twin', 'below'],
    fading: ['Fading rule', 'fade', 'arrow', 'below'],
    dottrail: ['Dot trail', 'dotsgrow', 'dip', 'below'],
    dotfall: ['Dot waterfall', 'dots', 'falling', 'below'],
    dottedv: ['Dotted V', 'none', 'dottedv', 'below'],
    stitch: ['Single stitch', 'dashes', 'arrow', 'below'],
    doublestitch: ['Double stitch', 'dashes2', 'dip', 'below'],
    stitchdots: ['Stitch to dots', 'dashdot', 'arrow', 'below'],
    rulestitch: ['Rule and stitch', 'rulestitch', 'dip', 'below'],
  };

  function cue(doc, kind) {
    switch (kind) {
      case 'chevron': case 'dip': return svg(doc, CHEVRON, 'ru-dvx-cue ru-dvx-cue-' + kind);
      case 'cascade': return el(doc, 'span', { class: 'ru-dvx-cue ru-dvx-cue-cascade', 'aria-hidden': 'true' }, [0, 1, 2].map((k) => svg(doc, CHEVRON, 'ru-dvx-chev ru-dvx-k' + k)));
      case 'twin': return el(doc, 'span', { class: 'ru-dvx-cue ru-dvx-cue-cascade ru-dvx-cue-twin', 'aria-hidden': 'true' }, [0, 1].map((k) => svg(doc, CHEVRON, 'ru-dvx-chev ru-dvx-k' + k)));
      case 'arrow': return svg(doc, ARROW, 'ru-dvx-cue ru-dvx-cue-arrow');
      case 'mouse': return svg(doc, '<svg viewBox="0 0 24 40" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="3" y="2" width="18" height="28" rx="9"/><line class="ru-dvx-wheel" x1="12" y1="8" x2="12" y2="13"/><path d="M8 34l4 4 4-4" class="ru-dvx-mouse-arrow"/></svg>', 'ru-dvx-cue ru-dvx-cue-mouse');
      case 'travel': return svg(doc, '<svg viewBox="0 0 24 44" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="10" x2="12" y2="40" class="ru-dvx-track"/><path d="M6 34l6 6 6-6"/><circle class="ru-dvx-runner" cx="12" cy="7" r="5" fill="currentColor" stroke="none"/></svg>', 'ru-dvx-cue ru-dvx-cue-travel');
      case 'ripple': return el(doc, 'span', { class: 'ru-dvx-cue ru-dvx-cue-ripple', 'aria-hidden': 'true' }, [el(doc, 'i'), el(doc, 'i'), svg(doc, ARROW, 'ru-dvx-ripple-arrow')]);
      case 'tab': return el(doc, 'span', { class: 'ru-dvx-cue ru-dvx-cue-tab', 'aria-hidden': 'true' }, [svg(doc, ARROW, 'ru-dvx-tab-arrow')]);
      case 'wave': return el(doc, 'span', { class: 'ru-dvx-cue-wavewrap', 'aria-hidden': 'true' }, [
        svg(doc, '<svg viewBox="0 0 1200 40" preserveAspectRatio="none"><g class="ru-dvx-drift"><path class="ru-dvx-wv1" d="M0 22 C200 6 400 6 600 22 S1000 38 1200 22 S1600 6 1800 22 S2200 38 2400 22 L2400 40 L0 40Z"/><path class="ru-dvx-wv2" d="M0 26 C200 36 400 36 600 26 S1000 10 1200 26 S1600 36 1800 26 S2200 10 2400 26 L2400 40 L0 40Z"/></g></svg>', 'ru-dvx-svg ru-dvx-full'),
        svg(doc, ARROW, 'ru-dvx-cue ru-dvx-cue-arrow ru-dvx-bob')]);
      case 'falling': return el(doc, 'span', { class: 'ru-dvx-cue ru-dvx-cue-falling', 'aria-hidden': 'true' }, [el(doc, 'i', { class: 'ru-dvx-k0' }), el(doc, 'i', { class: 'ru-dvx-k1' }), el(doc, 'i', { class: 'ru-dvx-k2' }), svg(doc, CHEVRON, 'ru-dvx-chev')]);
      case 'peek': return el(doc, 'span', { class: 'ru-dvx-cue ru-dvx-cue-peek', 'aria-hidden': 'true' }, [svg(doc, ARROW, 'ru-dvx-peek-arrow')]);
      case 'drawn': return svg(doc, '<svg viewBox="0 0 1200 60" preserveAspectRatio="xMidYMid meet" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path class="ru-dvx-drawline" pathLength="1" d="M20 14 H560 C585 14 588 24 594 34"/><path class="ru-dvx-drawline" pathLength="1" d="M1180 14 H640 C615 14 612 24 606 34"/><path class="ru-dvx-drawhead" pathLength="1" d="M600 18 V52 M588 40 L600 52 L612 40"/></svg>', 'ru-dvx-svg ru-dvx-full ru-dvx-drawn');
      case 'dottedv': return svg(doc, '<svg viewBox="0 0 1200 50" preserveAspectRatio="xMidYMid meet" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-dasharray="0.1 22"><path d="M10 10 H560 L600 40 L640 10 H1190"/><path class="ru-dvx-vpulse" pathLength="100" stroke-dasharray="6 94" d="M10 10 H560 L600 40 L640 10 H1190"/></svg>', 'ru-dvx-svg ru-dvx-full ru-dvx-dottedv');
      default: return null;
    }
  }

  TYPES.scrolldiv = {
    label: 'Scroll-down divider', kind: 'template',
    description: 'A divider that invites learners to keep scrolling, in twenty styles. Selecting it takes them down to the next block.',
    fields: [
      { key: 'style', label: 'Style', type: 'select', options: Object.entries(SCROLL_STYLES).map(([k, v]) => [k, v[0]]) },
      { key: 'text', label: 'Text', type: 'text', placeholder: 'Scroll down' },
      ...COLOUR_FIELDS,
    ],
    defaults: () => ({ style: 'chevron', text: 'Scroll down', color1: '', color2: '' }),
    render(doc, d, ctx) {
      const win = doc.defaultView;
      const key = SCROLL_STYLES[d.style] ? d.style : 'chevron';
      const [, line, cueKind, textPos] = SCROLL_STYLES[key];
      const text = d.text === undefined ? 'Scroll down' : String(d.text || '');
      const row = el(doc, 'span', { class: 'ru-dvx-row' }, line === 'none'
        ? [cue(doc, cueKind)]
        : [side(doc, line, 'l'), cue(doc, cueKind), side(doc, line, 'r')]);
      const label = text ? el(doc, 'span', { class: 'ru-dvx-text', text }) : null;
      const btn = el(doc, 'button', { type: 'button', class: 'ru-dvx-scrollbtn', 'aria-label': (text || 'Scroll down') + ' (go to the next part)' },
        textPos === 'above' ? [label, row] : [row, label]);
      btn.addEventListener('click', () => scrollOn(doc, btn));
      const node = el(doc, 'div', { class: 'ru-dvx ru-dvx-scroll ru-dvx-s-' + key + ' ru-dvx-cue-' + cueKind + '-on', style: colourVars(d) || null }, [btn]);
      liven(win, node, reducedMotion(win) || Boolean(ctx && ctx.static));
      return node;
    },
  };

  const DIVIDER_CSS = `
/* ===== Dividers (page, button, scroll-down) ===== */
.ru-c .ru-dvx { --dv-a: var(--ru-accent); --dv-a-ink: var(--ru-accent-ink, #fff); --dv-b: var(--ru-ink); --dv-b-ink: var(--ru-card); position: relative; display: flex; align-items: center; justify-content: center; gap: 14px; width: 100%; color: var(--dv-a); }
.ru-c .ru-dvx:not(.is-live) *, .ru-c .ru-dvx.is-past *, .ru-c .ru-dvx:not(.is-live) *::before, .ru-c .ru-dvx.is-past *::before, .ru-c .ru-dvx:not(.is-live) *::after, .ru-c .ru-dvx.is-past *::after { animation-play-state: paused !important; }
.ru-c .ru-dvx-small { min-height: 28px; } .ru-c .ru-dvx-medium { min-height: 48px; } .ru-c .ru-dvx-large { min-height: 76px; }
.ru-c .ru-dvx-svg { display: block; line-height: 0; }
.ru-c .ru-dvx-svg svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ru-c .ru-dvx-full { flex: 1; width: 100%; height: 48px; overflow: hidden; }
.ru-c .ru-dvx-large .ru-dvx-full { height: 76px; } .ru-c .ru-dvx-small .ru-dvx-full { height: 28px; }
/* Lines either side */
.ru-c .ru-dvx-side { flex: 1; min-width: 20px; height: 3px; border-radius: 3px; transform-origin: var(--o, right) center; transition: transform 1s cubic-bezier(.2,.8,.2,1), opacity 1s; position: relative; overflow: hidden; }
.ru-c .ru-dvx-side-r { --o: left; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-side { transform: scaleX(0); opacity: 0; }
.ru-c .ru-dvx-l-solid { background: var(--dv-a); }
.ru-c .ru-dvx-l-solid-b { background: var(--dv-b); }
.ru-c .ru-dvx-l-thin { height: 1.5px; background: color-mix(in srgb, var(--dv-b) 35%, transparent); }
.ru-c .ru-dvx-l-bar { height: 12px; border-radius: 8px; background: var(--dv-b); }
.ru-c .ru-dvx-l-double { height: 10px; background: linear-gradient(var(--dv-b) 0 3px, transparent 3px 7px, var(--dv-a) 7px 10px); }
.ru-c .ru-dvx-side-l.ru-dvx-l-fade { background: linear-gradient(90deg, transparent, var(--dv-a)); }
.ru-c .ru-dvx-side-r.ru-dvx-l-fade { background: linear-gradient(-90deg, transparent, var(--dv-a)); }
.ru-c .ru-dvx-l-dots { height: 6px; background: radial-gradient(circle, var(--dv-b) 2.2px, transparent 2.6px) 0 50% / 16px 6px repeat-x; border-radius: 0; animation: ru-dvx-march-l 1.6s linear infinite; }
.ru-c .ru-dvx-side-r.ru-dvx-l-dots { animation-name: ru-dvx-march-r; }
.ru-c .ru-dvx-l-dashes { background: repeating-linear-gradient(90deg, var(--dv-a) 0 14px, transparent 14px 22px); border-radius: 0; animation: ru-dvx-march-l 1.4s linear infinite; background-size: 22px 100%; }
.ru-c .ru-dvx-side-r.ru-dvx-l-dashes { animation-name: ru-dvx-march-r; }
.ru-c .ru-dvx-l-dashes2 { height: 11px; border-radius: 0; background: repeating-linear-gradient(90deg, var(--dv-a) 0 14px, transparent 14px 22px) 0 0 / 22px 3px repeat-x, repeating-linear-gradient(90deg, var(--dv-b) 0 14px, transparent 14px 22px) 11px 8px / 22px 3px repeat-x; animation: ru-dvx-alt 2.4s ease-in-out infinite; }
.ru-c .ru-dvx-l-dashdot { height: 6px; border-radius: 0; display: flex; align-items: center; gap: 6px; overflow: visible; }
.ru-c .ru-dvx-dd-dash { flex: 3; height: 3px; background: repeating-linear-gradient(90deg, var(--dv-b) 0 12px, transparent 12px 20px) 0 0 / 20px 3px; animation: ru-dvx-march-l 1.4s linear infinite; }
.ru-c .ru-dvx-dd-dots { flex: 2; height: 6px; background: radial-gradient(circle, var(--dv-a) 2.2px, transparent 2.6px) 0 50% / 12px 6px repeat-x; animation: ru-dvx-bright 1.6s ease-in-out infinite; }
.ru-c .ru-dvx-side-r .ru-dvx-dd-dash { animation-name: ru-dvx-march-r; }
.ru-c .ru-dvx-l-rulestitch { height: 10px; border-radius: 0; background: linear-gradient(var(--dv-b), var(--dv-b)) 0 0 / 100% 3px no-repeat, repeating-linear-gradient(90deg, var(--dv-a) 0 14px, transparent 14px 22px) 0 7px / 22px 3px repeat-x; }
.ru-c .ru-dvx-l-dotsgrow { height: 16px; display: flex; align-items: center; justify-content: space-between; overflow: visible; border-radius: 0; }
.ru-c .ru-dvx-l-dotsgrow i { width: calc(4px + var(--k) * 1.3px); height: calc(4px + var(--k) * 1.3px); border-radius: 50%; background: var(--dv-a); opacity: calc(.35 + var(--k) * .08); animation: ru-dvx-bright 2s ease-in-out infinite; animation-delay: calc(var(--k) * .12s); }
/* A soft shine that travels along solid lines towards the centre */
.ru-c .ru-dvx-l-solid::after, .ru-c .ru-dvx-l-solid-b::after, .ru-c .ru-dvx-l-fade::after, .ru-c .ru-dvx-l-bar::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(255,255,255,.75), transparent) no-repeat; background-size: 30% 100%; background-position: -40% 0; animation: ru-dvx-shine-l 2.8s ease-in-out infinite; }
.ru-c .ru-dvx-side-r.ru-dvx-l-solid::after, .ru-c .ru-dvx-side-r.ru-dvx-l-solid-b::after, .ru-c .ru-dvx-side-r.ru-dvx-l-fade::after, .ru-c .ru-dvx-side-r.ru-dvx-l-bar::after { animation-name: ru-dvx-shine-r; }
@keyframes ru-dvx-shine-l { from { background-position: -40% 0; } to { background-position: 140% 0; } }
@keyframes ru-dvx-shine-r { from { background-position: 140% 0; } to { background-position: -40% 0; } }
@keyframes ru-dvx-march-l { to { background-position-x: 22px; } }
@keyframes ru-dvx-march-r { to { background-position-x: -22px; } }
@keyframes ru-dvx-alt { 50% { opacity: .55; } }
@keyframes ru-dvx-bright { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.35); } }

/* ---- Page dividers */
.ru-c .ru-dvx-dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--dv-a); transition: transform .6s cubic-bezier(.34,1.7,.64,1) .5s; animation: ru-dvx-pulse 2.4s ease-in-out infinite; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-dot, .ru-c .ru-dvx:not(.is-in) .ru-dvx-pill { transform: scale(0); }
@keyframes ru-dvx-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dv-a) 45%, transparent); } 50% { box-shadow: 0 0 0 8px transparent; } }
.ru-c .ru-dvx-wv1 { fill: color-mix(in srgb, var(--dv-a) 35%, transparent); } .ru-c .ru-dvx-wv2 { fill: color-mix(in srgb, var(--dv-a) 80%, transparent); }
.ru-c .ru-dvx-drift { animation: ru-dvx-drift 14s linear infinite; }
@keyframes ru-dvx-drift { to { transform: translateX(-1200px); } }
.ru-c .ru-dvx-full svg { transition: opacity 1s, transform 1.1s cubic-bezier(.2,.8,.2,1); }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-full svg { opacity: 0; transform: translateY(14px); }
.ru-c .ru-dvx-fb { fill: var(--dv-b); } .ru-c .ru-dvx-fa { fill: var(--dv-a); }
.ru-c .ru-dvx-tilt { transform-origin: 100% 100%; transform-box: fill-box; animation: ru-dvx-tilt 5s ease-in-out infinite; }
@keyframes ru-dvx-tilt { 50% { transform: scaleY(.7); } }
.ru-c .ru-dvx-band { flex: 1; height: 16px; border-radius: 10px; background: linear-gradient(90deg, transparent, var(--dv-b), var(--dv-a), var(--dv-b), transparent) 0 0 / 200% 100%; animation: ru-dvx-sweep 6s ease-in-out infinite alternate; transition: transform 1.2s cubic-bezier(.2,.8,.2,1), opacity 1s; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-band { transform: scaleX(.2); opacity: 0; }
@keyframes ru-dvx-sweep { to { background-position: 100% 0; } }
.ru-c .ru-dvx-dotrow { flex: 1; display: flex; align-items: center; justify-content: space-between; }
.ru-c .ru-dvx-dotrow i { width: calc(16px * var(--s)); height: calc(16px * var(--s)); border-radius: 50%; background: var(--dv-a); transition: transform .5s cubic-bezier(.34,1.7,.64,1); transition-delay: calc(.04s * var(--k)); animation: ru-dvx-wavebob 2.2s ease-in-out infinite; animation-delay: calc(.1s * var(--k)); }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-dotrow i { transform: scale(0); }
@keyframes ru-dvx-wavebob { 0%, 100% { translate: 0 0; } 30% { translate: 0 -5px; } 60% { translate: 0 0; } }
.ru-c .ru-dvx-pill { flex: none; padding: 6px 16px; border-radius: 8px; background: var(--dv-b); color: var(--dv-b-ink); font-weight: 800; font-size: .85em; letter-spacing: .12em; text-transform: uppercase; transition: transform .6s cubic-bezier(.34,1.7,.64,1) .5s; }
.ru-c .ru-dvx-org1 { fill: color-mix(in srgb, var(--dv-a) 75%, transparent); } .ru-c .ru-dvx-org2 { fill: color-mix(in srgb, var(--dv-b) 55%, transparent); }
.ru-c .ru-dvx-p-organic .ru-dvx-drift { animation-duration: 22s; }
.ru-c .ru-dvx-steps { display: flex; align-items: center; }
.ru-c .ru-dvx-step { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: color-mix(in srgb, var(--dv-b) 18%, var(--ru-card)); color: var(--dv-b); font-weight: 800; transition: transform .5s cubic-bezier(.34,1.7,.64,1), background .4s; transition-delay: calc(var(--k) * .25s); }
.ru-c .ru-dvx-step.is-done, .ru-c .ru-dvx-step.is-now { background: var(--dv-a); color: var(--dv-a-ink); }
.ru-c .ru-dvx-step.is-now { animation: ru-dvx-pulse 2s ease-in-out infinite; }
.ru-c .ru-dvx-steps-line { width: 72px; height: 3px; background: color-mix(in srgb, var(--dv-b) 18%, var(--ru-card)); position: relative; overflow: hidden; }
.ru-c .ru-dvx-steps-line.is-done::after { content: ""; position: absolute; inset: 0; background: var(--dv-a); transform-origin: left; transition: transform .5s ease; transition-delay: calc(var(--k) * .25s - .2s); }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-step { transform: scale(0); }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-steps-line.is-done::after { transform: scaleX(0); }
.ru-c .ru-dvx-stitch { flex: 1; display: flex; flex-direction: column; gap: 6px; }
.ru-c .ru-dvx-stitch i { height: 3px; background: repeating-linear-gradient(90deg, var(--dv-a) 0 14px, transparent 14px 22px) 0 0 / 22px 3px; animation: ru-dvx-march-l 1.4s linear infinite; transition: transform 1s cubic-bezier(.2,.8,.2,1); transform-origin: left; }
.ru-c .ru-dvx-stitch i + i { background-image: repeating-linear-gradient(90deg, var(--dv-b) 0 14px, transparent 14px 22px); animation-name: ru-dvx-march-r; transform-origin: right; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-stitch i { transform: scaleX(0); }
.ru-c .ru-dvx-bookend { flex: 1; display: flex; align-items: center; }
.ru-c .ru-dvx-bookend i { flex: none; width: 64px; height: 8px; border-radius: 2px; background: var(--dv-a); transition: transform .9s cubic-bezier(.2,.8,.2,1); }
.ru-c .ru-dvx-bookend i:last-child { background: var(--dv-b); }
.ru-c .ru-dvx-bookend b { flex: 1; height: 2px; background: color-mix(in srgb, var(--dv-b) 25%, transparent); position: relative; overflow: hidden; }
.ru-c .ru-dvx-bookend b::after { content: ""; position: absolute; top: 0; bottom: 0; width: 18%; background: var(--dv-a); animation: ru-dvx-run 3.2s ease-in-out infinite alternate; }
@keyframes ru-dvx-run { from { left: 0; } to { left: 82%; } }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-bookend i:first-child { transform: translateX(-60px); }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-bookend i:last-child { transform: translateX(60px); }
.ru-c .ru-dvx-orn { flex: none; width: 160px; height: 40px; color: var(--dv-b); }
.ru-c .ru-dvx-draw { stroke-dasharray: 1; stroke-dashoffset: 0; transition: stroke-dashoffset 2.2s ease .3s; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-draw { stroke-dashoffset: 1; }
.ru-c .ru-dvx-heart { color: var(--dv-a); stroke: var(--dv-a); fill: var(--dv-a); transform-origin: 80px 24px; animation: ru-dvx-beat 2.4s ease-in-out infinite; }
@keyframes ru-dvx-beat { 0%, 100% { transform: scale(1); } 15% { transform: scale(1.25); } 30% { transform: scale(1); } }
.ru-c .ru-dvx-l-thin { background: color-mix(in srgb, var(--dv-b) 45%, transparent); }
.ru-c .ru-dvx-end { flex: none; width: 18px; height: 18px; color: var(--dv-b); }
.ru-c .ru-dvx-gem { flex: none; width: 66px; height: 26px; color: var(--dv-a); }
.ru-c .ru-dvx-spin { transform-origin: 30px 12px; animation: ru-dvx-spin 6s ease-in-out infinite; }
@keyframes ru-dvx-spin { 50% { transform: rotate(90deg) scale(.9); } }
.ru-c .ru-dvx-p-diamond { gap: 6px; }

/* ---- Button dividers */
.ru-c .ru-dvx-button { gap: 18px; min-height: 64px; }
.ru-c .ru-dvx-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-width: 190px; padding: 12px 26px; border: 0; border-radius: 999px; background: var(--dv-b); color: var(--dv-b-ink); font: inherit; font-size: 1.05em; font-weight: 700; text-decoration: none; cursor: pointer; transition: transform .6s cubic-bezier(.34,1.56,.64,1) .45s, opacity .4s .45s, box-shadow .25s, filter .25s; animation: ru-dvx-glow 2.8s ease-in-out infinite; }
.ru-c .ru-dvx-btn:hover { filter: brightness(1.08); }
.ru-c .ru-dvx-btn:focus-visible { outline: 3px solid var(--dv-a); outline-offset: 4px; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-btn { transform: scale(.6); opacity: 0; }
@keyframes ru-dvx-glow { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dv-a) 35%, transparent); } 50% { box-shadow: 0 0 0 7px transparent; } }
.ru-c .ru-dvx-btn-arrow { width: 20px; height: 20px; animation: ru-dvx-nudge 1.8s ease-in-out infinite; }
@keyframes ru-dvx-nudge { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(5px); } }
.ru-c .ru-dvx-b-outline .ru-dvx-btn { background: var(--ru-card); color: var(--dv-a); box-shadow: inset 0 0 0 2.5px var(--dv-a); animation: none; }
.ru-c .ru-dvx-b-soft .ru-dvx-btn { background: color-mix(in srgb, var(--dv-a) 18%, var(--ru-card)); color: var(--dv-b); }
.ru-c .ru-dvx-b-square .ru-dvx-btn { border-radius: 2px; background: var(--dv-a); color: var(--dv-a-ink); }
.ru-c .ru-dvx-b-gradient .ru-dvx-btn { background: linear-gradient(90deg, var(--dv-b), var(--dv-a), var(--dv-b)) 0 0 / 200% 100%; color: #fff; animation: ru-dvx-sweep 3s ease-in-out infinite alternate, ru-dvx-glow 2.8s ease-in-out infinite; }
.ru-c .ru-dvx-b-split .ru-dvx-btn { padding: 0 0 0 24px; overflow: hidden; border-radius: 12px; gap: 0; }
.ru-c .ru-dvx-b-split .ru-dvx-btn-text { padding: 12px 18px 12px 0; }
.ru-c .ru-dvx-b-split .ru-dvx-btn-arrow { width: auto; height: auto; align-self: stretch; display: grid; place-items: center; padding: 0 14px; background: var(--dv-a); color: var(--dv-a-ink); animation: none; }
.ru-c .ru-dvx-b-split .ru-dvx-btn-arrow svg { width: 20px; height: 20px; animation: ru-dvx-nudge 1.8s ease-in-out infinite; }
.ru-c .ru-dvx-b-card .ru-dvx-btn { border-radius: 12px; background: var(--ru-card); color: var(--dv-b); box-shadow: 0 1px 0 var(--ru-line), 0 10px 24px rgba(0,0,0,.12); animation: ru-dvx-float 3.2s ease-in-out infinite; }
@keyframes ru-dvx-float { 50% { translate: 0 -5px; box-shadow: 0 1px 0 var(--ru-line), 0 16px 30px rgba(0,0,0,.16); } }
.ru-c .ru-dvx-b-linebreak .ru-dvx-btn { min-width: 0; padding: 8px 6px; background: none; color: var(--dv-b); animation: none; }
.ru-c .ru-dvx-b-chevron .ru-dvx-btn { border-radius: 2px; padding-right: 40px; background: var(--dv-a); color: var(--dv-a-ink); clip-path: polygon(0 0, calc(100% - 22px) 0, 100% 50%, calc(100% - 22px) 100%, 0 100%); animation: ru-dvx-nudge 2.2s ease-in-out infinite; }
.ru-c .ru-dvx-b-double .ru-dvx-btn { background: var(--ru-card); color: var(--dv-a); box-shadow: inset 0 0 0 2.5px var(--dv-a), inset 0 0 0 5px var(--ru-card), inset 0 0 0 7px var(--dv-a); animation: none; }

/* ---- Scroll-down dividers */
.ru-c .ru-dvx-scrollbtn { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; padding: 6px 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.ru-c .ru-dvx-scrollbtn:focus-visible { outline: 3px solid var(--dv-a); outline-offset: 4px; border-radius: 10px; }
.ru-c .ru-dvx-text { font-family: var(--ru-heading-font, inherit); font-size: 1.15em; font-weight: 700; color: var(--ru-ink); transition: opacity .8s ease .4s, transform .8s cubic-bezier(.2,.8,.2,1) .4s; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-text { opacity: 0; transform: translateY(8px); }
.ru-c .ru-dvx-row { display: flex; align-items: center; justify-content: center; gap: 14px; width: 100%; min-height: 40px; }
.ru-c .ru-dvx-cue { flex: none; color: var(--dv-b); transition: transform .6s cubic-bezier(.34,1.7,.64,1) .5s, opacity .4s .5s; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-cue { transform: scale(.3); opacity: 0; }
.ru-c .ru-dvx-cue-chevron, .ru-c .ru-dvx-cue-dip { width: 34px; height: 34px; }
.ru-c .ru-dvx-cue-chevron svg { animation: ru-dvx-bounce 1.6s ease-in-out infinite; }
.ru-c .ru-dvx-cue-dip svg { animation: ru-dvx-dip 2.4s ease-in-out infinite; }
@keyframes ru-dvx-bounce { 0%, 100% { transform: translateY(-3px); } 50% { transform: translateY(7px); } }
@keyframes ru-dvx-dip { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(8px); } }
.ru-c .ru-dvx-cue-cascade { display: flex; flex-direction: column; align-items: center; }
.ru-c .ru-dvx-cue-cascade .ru-dvx-chev { width: 28px; height: 18px; margin-top: -4px; color: var(--dv-a); animation: ru-dvx-light 1.5s ease-in-out infinite; }
.ru-c .ru-dvx-cue-cascade .ru-dvx-k1 { animation-delay: .25s; } .ru-c .ru-dvx-cue-cascade .ru-dvx-k2 { animation-delay: .5s; }
@keyframes ru-dvx-light { 0%, 100% { opacity: .25; } 40% { opacity: 1; } }
.ru-c .ru-dvx-cue-arrow { width: 30px; height: 30px; }
.ru-c .ru-dvx-cue-arrow svg, .ru-c .ru-dvx-bob svg { animation: ru-dvx-bounce 1.8s ease-in-out infinite; }
.ru-c .ru-dvx-cue-mouse { width: 26px; height: 44px; }
.ru-c .ru-dvx-wheel { stroke: var(--dv-a); animation: ru-dvx-wheel 1.6s ease-in-out infinite; }
@keyframes ru-dvx-wheel { 0% { transform: translateY(0); opacity: 1; } 70% { transform: translateY(9px); opacity: 0; } 100% { transform: translateY(0); opacity: 0; } }
.ru-c .ru-dvx-mouse-arrow { stroke: var(--dv-a); animation: ru-dvx-light 1.6s ease-in-out infinite; }
.ru-c .ru-dvx-cue-travel { width: 26px; height: 48px; }
.ru-c .ru-dvx-runner { color: var(--dv-a); fill: var(--dv-a); animation: ru-dvx-run-down 2s cubic-bezier(.6,0,.4,1) infinite; }
@keyframes ru-dvx-run-down { 0% { transform: translateY(0); opacity: 1; } 75% { transform: translateY(24px); opacity: 1; } 100% { transform: translateY(26px); opacity: 0; } }
.ru-c .ru-dvx-cue-ripple { position: relative; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; border: 3px solid var(--dv-a); color: var(--dv-b); }
.ru-c .ru-dvx-cue-ripple i { position: absolute; inset: -3px; border-radius: 50%; border: 2px solid var(--dv-a); animation: ru-dvx-ring 2.2s ease-out infinite; }
.ru-c .ru-dvx-cue-ripple i + i { animation-delay: 1.1s; }
@keyframes ru-dvx-ring { from { transform: scale(1); opacity: .7; } to { transform: scale(1.8); opacity: 0; } }
.ru-c .ru-dvx-ripple-arrow { width: 26px; height: 26px; }
.ru-c .ru-dvx-cue-tab { display: grid; place-items: center; width: 92px; height: 38px; margin: 0 -18px; background: var(--dv-a); color: var(--dv-a-ink); clip-path: polygon(0 0, 100% 0, 78% 100%, 22% 100%); animation: ru-dvx-tab 2.4s ease-in-out infinite; }
@keyframes ru-dvx-tab { 0%, 100% { translate: 0 0; } 50% { translate: 0 8px; } }
.ru-c .ru-dvx-tab-arrow { width: 22px; height: 22px; }
.ru-c .ru-dvx-cue-wavewrap { display: flex; flex-direction: column; align-items: center; width: 100%; }
.ru-c .ru-dvx-cue-wavewrap .ru-dvx-full { height: 40px; }
.ru-c .ru-dvx-cue-falling { position: relative; display: flex; flex-direction: column; align-items: center; gap: 5px; width: 30px; }
.ru-c .ru-dvx-cue-falling i { width: 10px; height: 10px; border-radius: 50%; background: var(--dv-a); animation: ru-dvx-fall 1.8s ease-in infinite; }
.ru-c .ru-dvx-cue-falling .ru-dvx-k1 { animation-delay: .3s; } .ru-c .ru-dvx-cue-falling .ru-dvx-k2 { animation-delay: .6s; }
@keyframes ru-dvx-fall { 0% { transform: translateY(-6px); opacity: 0; } 30% { opacity: 1; } 100% { transform: translateY(10px); opacity: .2; } }
.ru-c .ru-dvx-cue-falling .ru-dvx-chev { width: 28px; height: 20px; }
.ru-c .ru-dvx-cue-peek { position: relative; display: grid; place-items: center; width: 30px; height: 30px; }
.ru-c .ru-dvx-s-peek .ru-dvx-scrollbtn::after { content: ""; width: 100%; height: 22px; margin-top: 4px; border-radius: 10px 10px 4px 4px; background: color-mix(in srgb, var(--dv-a) 22%, var(--ru-card)); animation: ru-dvx-peek 2.6s ease-in-out infinite; }
@keyframes ru-dvx-peek { 0%, 100% { transform: translateY(4px); } 50% { transform: translateY(-3px); } }
.ru-c .ru-dvx-peek-arrow { width: 28px; height: 28px; animation: ru-dvx-bounce 2.6s ease-in-out infinite; }
.ru-c .ru-dvx-drawn { height: 60px; color: var(--dv-a); overflow: visible; }
.ru-c .ru-dvx-drawline { stroke-dasharray: 1; stroke-dashoffset: 0; transition: stroke-dashoffset 1.4s ease .2s; }
.ru-c .ru-dvx-drawhead { color: var(--dv-b); stroke: var(--dv-b); stroke-dasharray: 1; animation: ru-dvx-drawloop 2.6s ease-in-out infinite; }
.ru-c .ru-dvx:not(.is-in) .ru-dvx-drawline { stroke-dashoffset: 1; }
@keyframes ru-dvx-drawloop { 0% { stroke-dashoffset: 1; } 45%, 80% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: -1; } }
.ru-c .ru-dvx-dottedv { height: 50px; color: var(--dv-a); }
.ru-c .ru-dvx.is-still .ru-dvx-vpulse { display: none; }
.ru-c .ru-dvx-vpulse { stroke: var(--dv-b); stroke-width: 9; stroke-dasharray: 6 94; animation: ru-dvx-vpulse 3s linear infinite; }
@keyframes ru-dvx-vpulse { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
.ru-c .ru-dvx.is-still *, .ru-c .ru-dvx.is-still *::before, .ru-c .ru-dvx.is-still *::after { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) {
  .ru-c .ru-dvx *, .ru-c .ru-dvx *::before, .ru-c .ru-dvx *::after { animation: none !important; transition: none !important; }
}
`;
  RU.COMPONENT_CSS += DIVIDER_CSS;
  return {};
});
