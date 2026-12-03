/*
 * RiseUp content script. Runs on rise.articulate.com (top page and frames).
 *
 * In the editor: applies course styling, marks styled phrases and RiseUp
 * block codes (without ever changing Rise's own content), and shows the
 * RiseUp panel.
 * In previews: runs the same runtime as published courses, so blocks,
 * animations and text styles look exactly as learners will see them.
 */
(function () {
  'use strict';
  const RU = globalThis.RiseUp;
  if (!RU || globalThis.__riseupLoaded) return;
  globalThis.__riseupLoaded = true;

  const IS_TOP = window.top === window;
  const store = chrome.storage.local;
  const state = {
    courseId: RU.courseIdFromUrl(location.href),
    config: RU.defaultCourseConfig(),
    colors: RU.defaultColors(),
    settings: { enabled: true, showLauncher: true },
    ui: { x: null, y: null }, // launcher position, as fractions of the free space
  };

  // ================================================================ storage
  const courseKey = () => RU.COURSE_KEY_PREFIX + state.courseId;

  async function load() {
    if (state.courseId === 'default' && !IS_TOP) {
      // Preview frames may not carry the course id; use the one the editor page last reported.
      const { 'riseup:activeCourse': active } = await store.get('riseup:activeCourse');
      if (active) state.courseId = active;
    }
    const got = await store.get([courseKey(), RU.COLORS_KEY, 'riseup:settings', 'riseup:ui', 'riseup:lastBackup']);
    state.lastBackup = got['riseup:lastBackup'] || 0;
    state.config = RU.normalizeCourseConfig(got[courseKey()]);
    state.colors = Object.assign(RU.defaultColors(), got[RU.COLORS_KEY] || {});
    state.settings = Object.assign(state.settings, got['riseup:settings'] || {});
    state.ui = Object.assign(state.ui, got['riseup:ui'] || {});
  }

  /** JSON with sorted keys: chrome.storage hands objects back with their keys reordered. */
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }

  let saveTimer = null;
  const ownWrites = new Set(); // JSON of saves this page made, so their echoes are ignored
  function writeNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    ownWrites.add(stable(state.config));
    if (ownWrites.size > 20) ownWrites.delete(ownWrites.values().next().value);
    store.set({ [courseKey()]: JSON.parse(JSON.stringify(state.config)) });
  }
  /** Typing is batched; structural changes (add, delete) pass { now: true }. */
  function saveConfig(opts) {
    clearTimeout(saveTimer);
    if (IS_TOP && !state.config.courseTitle) state.config.courseTitle = courseTitleGuess();
    if (opts && opts.now) writeNow();
    else saveTimer = setTimeout(writeNow, 250);
    if (!(opts && opts.silent)) applyAll();
  }
  addEventListener('pagehide', () => { if (saveTimer) writeNow(); });
  const saveColors = () => store.set({ [RU.COLORS_KEY]: state.colors });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let rerender = false;
    if (changes[courseKey()]) {
      const raw = stable(changes[courseKey()].newValue);
      // Our own saves come back here too, possibly after newer edits: ignore them,
      // and don't let another tab's change overwrite edits still waiting to be saved.
      if (ownWrites.has(raw)) ownWrites.delete(raw);
      else if (!saveTimer) {
        const next = RU.normalizeCourseConfig(changes[courseKey()].newValue);
        if (stable(next) !== stable(state.config)) { state.config = next; applyAll(); rerender = true; }
      }
    }
    if (changes[RU.COLORS_KEY]) { state.colors = Object.assign(RU.defaultColors(), changes[RU.COLORS_KEY].newValue || {}); rerender = true; }
    if (changes['riseup:settings']) { state.settings = Object.assign(state.settings, changes['riseup:settings'].newValue || {}); applyAll(); rerender = true; }
    if (changes['riseup:ui'] && !panel.dragging) { state.ui = Object.assign({ x: null, y: null }, changes['riseup:ui'].newValue || {}); if (panel.place) panel.place(); }
    if (rerender && panel.render) panel.render(true);
  });

  function courseTitleGuess() {
    return (document.title || '').replace(/\s*[|\-–]\s*Rise.*$/i, '').trim();
  }

  // ================================================================ styling
  const STYLE_ID = 'riseup-style';
  let loadedFontKey = '';
  const fontFaces = [];
  let runtime = null;

  /**
   * Is it safe to change this page's DOM (render blocks, menus, styled text)?
   *
   * Only in a frame, or a page at a preview/share address, that is clearly a
   * preview: never the Rise app itself, whatever it looks like while loading, because changing the DOM of Rise's
   * own app can stop it from loading. Everywhere else RiseUp only adds its own
   * styles, highlights and panel, and leaves Rise's elements alone.
   */
  function isPreviewFrame() {
    // A top-level page only counts when its address clearly says it's a preview or share link.
    if (IS_TOP && !/^\/(preview|share|review)\//i.test(location.pathname)) return false;
    if (/\/(author|authoring|manage|dashboard)(\/|$|\?|#)/i.test(location.pathname + location.hash)) return false;
    if (document.querySelector('[contenteditable=""], [contenteditable="true"]')) return false;
    return Boolean(document.querySelector('[data-block-id], .blocks-lesson, .lesson-main, a[href*="#/lessons/"]'));
  }
  const isEditorPage = () => !isPreviewFrame();

  function highlightCss() {
    if (!(globalThis.CSS && CSS.highlights)) return '';
    return state.config.textStyles.map((s) => {
      const c = RU.safeColor(s.color) || RU.safeColor(s.gradientFrom) || '#f04f4d';
      return '::highlight(ru-hl-' + s.id.replace(/[^A-Za-z0-9_-]/g, '') + ') { text-decoration: underline dotted 2px ' + c + '; text-underline-offset: 3px; }';
    }).join('\n') +
      '\n::highlight(riseup-find) { background-color: #ffa34a; color: #2b2b2b; }' +
      '\n::highlight(riseup-marker) { background-color: rgba(240, 79, 77, .14); color: #c23b39; }';
  }

  function applyCss() {
    let el = document.getElementById(STYLE_ID);
    if (!state.settings.enabled) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = RU.buildCss(state.config, { editor: isEditorPage() }) + highlightCss();
  }

  async function applyFonts() {
    const key = state.settings.enabled ? RU.googleFontsUrl(state.config.fonts) : '';
    if (key === loadedFontKey) return;
    loadedFontKey = key;
    fontFaces.splice(0).forEach((f) => document.fonts.delete(f));
    if (!key) return;
    const res = await chrome.runtime.sendMessage({ type: 'riseup:fetchFonts', fonts: state.config.fonts }).catch((e) => ({ ok: false, error: e.message }));
    if (!res || !res.ok) {
      if (panel.status) panel.status('Fonts could not be loaded: ' + ((res && res.error) || 'no response'), 'error');
      loadedFontKey = '';
      return;
    }
    for (const f of res.faces) {
      try {
        const face = new FontFace(f.family, RU.fromBase64(f.data), { style: f.style, weight: f.weight, unicodeRange: f.unicodeRange || undefined });
        await face.load();
        document.fonts.add(face);
        fontFaces.push(face);
      } catch (e) { /* skip a face that fails rather than losing the rest */ }
    }
  }

  function contentRoots() {
    const blocks = Array.from(document.querySelectorAll(RU.SELECTORS.block));
    const outer = blocks.filter((b) => !blocks.some((o) => o !== b && o.contains(b)));
    return outer.length ? outer : [document.body];
  }

  function clearHighlights(prefix) {
    if (!(globalThis.CSS && CSS.highlights)) return;
    for (const name of Array.from(CSS.highlights.keys())) if (name.startsWith(prefix)) CSS.highlights.delete(name);
  }

  /** Text nodes holding RiseUp block codes, with the block they name. */
  function findMarkers() {
    const out = [];
    for (const root of contentRoots()) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.nodeValue.indexOf('[[') === -1) continue;
        RU.MARKER_RE.lastIndex = 0;
        let m;
        while ((m = RU.MARKER_RE.exec(n.nodeValue))) {
          const range = document.createRange();
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          out.push({ id: m[1].toLowerCase(), range });
        }
      }
    }
    return out;
  }

  /** Editor: mark styled phrases and block codes without touching Rise's DOM. */
  function applyEditorMarks() {
    clearHighlights('ru-hl-');
    clearHighlights('riseup-marker');
    if (!state.settings.enabled || !(globalThis.CSS && CSS.highlights && typeof Highlight === 'function')) { if (panel.chips) panel.chips([]); return; }
    const { textRules, textStyles } = state.config;
    if (textRules.length) {
      for (const root of contentRoots()) {
        for (const [styleId, ranges] of Object.entries(RU.collectRanges(root, textRules, textStyles))) {
          const name = 'ru-hl-' + styleId.replace(/[^A-Za-z0-9_-]/g, '');
          const hl = CSS.highlights.get(name) || new Highlight();
          ranges.forEach((r) => hl.add(r));
          CSS.highlights.set(name, hl);
        }
      }
    }
    const markers = findMarkers();
    if (markers.length) CSS.highlights.set('riseup-marker', new Highlight(...markers.map((m) => m.range)));
    if (panel.chips) panel.chips(markers);
  }

  function applyMarks() {
    if (!document.body) return;
    observer.disconnect();
    try {
      if (isEditorPage()) {
        if (runtime) { runtime.stop(); runtime = null; }
        applyEditorMarks();
      } else {
        if (runtime) runtime.stop();
        runtime = state.settings.enabled ? RU.startRuntime(state.config, { preview: true }) : null; // Rise's Preview: authors get a lives Reset button
      }
    } finally {
      observe();
    }
  }

  let markTimer = null;
  let libFrame = 0;
  const libObserver = new MutationObserver(() => {
    if (libFrame) return;
    libFrame = requestAnimationFrame(() => { libFrame = 0; ensureLibraryEntry(); ensureCategoryItems(); ensureCategoryDots(); });
  });
  const observer = new MutationObserver((records) => {
    if (records.every((r) => panel.host && panel.host.contains(r.target))) return;
    if (runtime) {
      // A preview frame that turns editable (or stops looking like a preview) gets left alone.
      if (isEditorPage()) { clearTimeout(markTimer); markTimer = setTimeout(applyMarks, 300); }
      return; // otherwise the runtime watches the page itself
    }
    if (!IS_TOP && isPreviewFrame()) { clearTimeout(markTimer); markTimer = setTimeout(applyMarks, 300); return; } // a preview finished loading
    clearTimeout(markTimer);
    markTimer = setTimeout(() => { observer.disconnect(); try { applyEditorMarks(); } finally { observe(); } }, 300);
  });
  function observe() {
    if (document.body) observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function applyAll() {
    applyCss();
    applyFonts();
    applyMarks();
    if (panel.refreshPreviewCss) panel.refreshPreviewCss();
  }

  let lastSelection = '';
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection();
    const text = sel ? sel.toString().trim() : '';
    if (text) lastSelection = text;
  });

  // ================================================================ UI helpers
  const panel = {};

  const ICONS = {
    up: '<svg viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.5 8 5l4.5 4.5"/><path d="M5 13h6"/></svg>',
    close: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    styles: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="3" width="14" height="14" rx="4"/><path d="M3 8h14"/></svg>',
    text: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 5V4h12v1M10 4v12M7.5 16h5"/></svg>',
    blocks: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="3" width="6" height="6" rx="1.8"/><rect x="11" y="3" width="6" height="6" rx="1.8"/><rect x="3" y="11" width="6" height="6" rx="1.8"/><path d="M14 11v6M11 14h6" stroke-linecap="round"/></svg>',
    find: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="9" cy="9" r="5"/><path d="m13 13 4 4"/></svg>',
    colors: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10" cy="10" r="7"/><circle cx="7" cy="8" r="1.2" fill="currentColor"/><circle cx="11" cy="6.5" r="1.2" fill="currentColor"/><circle cx="13.5" cy="10" r="1.2" fill="currentColor"/></svg>',
    copy: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="5" width="8" height="8" rx="2"/><path d="M3 10V4a1 1 0 0 1 1-1h6"/></svg>',
    trash: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>',
    pen: '<svg viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"><path d="M3 13l1-3.5L10.5 3l2.5 2.5L6.5 12z"/></svg>',
    // gallery glyphs
    hero: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="3" width="12" height="10" rx="2"/><path d="M5 7h6M5 9.5h3.5" stroke-linecap="round"/></svg>',
    stats: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 13V9M8 13V4M13 13V7"/></svg>',
    timeline: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 2v12"/><circle cx="4" cy="4.5" r="1.6" fill="currentColor"/><circle cx="4" cy="11" r="1.6" fill="currentColor"/><path d="M8 4.5h5M8 11h5" stroke-linecap="round"/></svg>',
    quote: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 9.5C3 6.5 4.6 4.6 7 4v1.6C5.8 6.1 5.2 7 5.1 8H7v4H3zM9 9.5C9 6.5 10.6 4.6 13 4v1.6c-1.2.5-1.8 1.4-1.9 2.4H13v4H9z"/></svg>',
    section: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 5h12M2 8h8M2 11h12"/></svg>',
    flipcards: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="3" width="7" height="10" rx="1.5"/><path d="M11.5 5.5c1.2.6 2 1.6 2 2.5s-.8 1.9-2 2.5" stroke-linecap="round"/></svg>',
    flipcarousel: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="5" y="3" width="6" height="10" rx="1.4"/><path d="M3 5v6M13 5v6" stroke-linecap="round"/></svg>',
    single: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="4.5" cy="5" r="2"/><circle cx="4.5" cy="11" r="2"/><circle cx="4.5" cy="11" r=".6" fill="currentColor"/><path d="M8.5 5h5M8.5 11h5" stroke-linecap="round"/></svg>',
    multiple: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2.5" y="3" width="4" height="4" rx="1"/><rect x="2.5" y="9" width="4" height="4" rx="1"/><path d="M3.5 5l.8.8 1.4-1.6M3.5 11l.8.8 1.4-1.6M8.5 5h5M8.5 11h5" stroke-linecap="round"/></svg>',
    sortcards: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="2.5" width="5" height="11" rx="1.2"/><rect x="9" y="2.5" width="5" height="11" rx="1.2"/><path d="M3.5 6h2M10.5 6h2M10.5 8.5h2" stroke-linecap="round"/></svg>',
    fillblanks: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 6h3M11 6h3M2 11h5"/><rect x="6" y="4" width="4" height="4" rx="1" stroke-dasharray="1.5 1.2"/></svg>',
    popup: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="3" width="12" height="9" rx="2"/><path d="M8 6v.01M8 8v2" stroke-linecap="round"/></svg>',
    collect: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6z"/></svg>',
    torch: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M5 2h6l-1 4H6z"/><path d="M6 6h4v8H6z"/><path d="M3 3l1 1M13 3l-1 1" stroke-linecap="round"/></svg>',
    blender: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="6" cy="7" r="4"/><circle cx="10" cy="7" r="4"/><path d="M2 14h12" stroke-linecap="round"/></svg>',
    conversation: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2 3h8v5H5l-3 2.5z"/><path d="M10 6h4v5.5L12 10H7.5V8"/></svg>',
    chart: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5V8l4.5 3" stroke-linecap="round"/></svg>',
    magnifier: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.5"/><path d="M10.3 10.3 14 14" stroke-linecap="round"/><path d="M5 7h4M7 5v4" stroke-linecap="round"/></svg>',
    noteprompt: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3" y="2" width="10" height="12" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3" stroke-linecap="round"/></svg>',
    animtext: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 4h7M6.5 4v9"/><path d="M11 9l1.5-1.5L14 9M12.5 7.5v5"/></svg>',
    statsreveal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 3v10M5 6h8.5M5 10h6"/></svg>',
    timer: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="9" r="5"/><path d="M8 6.5V9l1.8 1.2M6.5 2h3"/></svg>',
    confidence: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><path d="M5.5 9.5c.7 1 1.5 1.5 2.5 1.5s1.8-.5 2.5-1.5"/><path d="M6 6.5v.01M10 6.5v.01"/></svg>',
    certificate: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="2.5" width="12" height="8.5" rx="1"/><circle cx="8" cy="11" r="2"/><path d="M7 12.8 6.5 15l1.5-.8 1.5.8-.5-2.2M5 5.5h6" stroke-linecap="round"/></svg>',
    swipe: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="5" y="2" width="7" height="10" rx="1.5" transform="rotate(12 8.5 7)"/><path d="M2 14h4M10 14h4M3.5 12.8 2 14l1.5 1.2M12.5 12.8 14 14l-1.5 1.2" stroke-linecap="round"/></svg>',
    divider: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 8h4.5M9.5 8H14"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/></svg>',
    checklist: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5l1 1 2-2M2.5 10.5l1 1 2-2M8 4.5h5.5M8 10.5h5.5"/></svg>',
    tabs: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2 5h4V3h4v2h4v8H2z"/><path d="M6 5h4" /></svg>',
    accordion: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="2.5" width="12" height="3" rx="1"/><rect x="2" y="7" width="12" height="6.5" rx="1"/><path d="M11 3.5l.5.5.5-.5" stroke-linecap="round"/></svg>',
    itimeline: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1.5 8h13"/><circle cx="4" cy="8" r="1.6" fill="currentColor"/><circle cx="8" cy="8" r="1.6"/><circle cx="12" cy="8" r="1.6"/><path d="M4 4.5v1.5M12 10v1.5"/></svg>',
    scratch: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.5 10.5l3-3M6.5 11l4-4M9 11l2.5-2.5"/></svg>',
    labelled: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M5 6h4M5 6l-1 2" stroke-linecap="round"/><rect x="8" y="9" width="4" height="2.5" rx=".8"/></svg>',
    richtext: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 4h12M2 7.5h5M2 11h12"/><path d="M8.5 7.5h5" stroke-dasharray="1.4 1.2"/></svg>',
    revealcheck: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="3" width="3.5" height="3.5" rx=".8"/><rect x="2" y="9.5" width="3.5" height="3.5" rx=".8"/><path d="M8 4.75h6M10.5 11.25h1" stroke-linecap="round"/></svg>',
    cards: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="1.5" y="3" width="5.5" height="10" rx="1"/><rect x="9" y="3" width="5.5" height="10" rx="1"/><path d="M1.5 7h5.5M9 7h5.5"/></svg>',
    coursemenu: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><path d="M9.5 11.5l1.3 1.3 2.7-2.8" stroke-linecap="round"/></svg>',
    hotspots: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="6" cy="7" r="1.5" fill="currentColor"/><circle cx="10.5" cy="9.5" r="1.5" fill="currentColor"/></svg>',
    sort: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6 4h7M6 8h7M6 12h7M3 3.5v9M2 11l1 1.5L4 11"/></svg>',
    reveal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>',
    compare: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="3" width="12" height="10" rx="2"/><path d="M8 2v12"/></svg>',
    reflection: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 3h10v7H7l-3 3v-3H3z"/></svg>',
  };

  function svg(name) {
    const span = document.createElement('span');
    span.style.display = 'contents';
    span.innerHTML = ICONS[name] || ''; // static markup defined above, never user input
    return span;
  }

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    let value;
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'value') value = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.setAttribute('style', v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
    if (value !== undefined) {
      if (tag === 'input') el.setAttribute('value', value);
      el.value = value;
    }
    return el;
  }

  const field = (label, input, cls) => h('label', { class: 'field' + (cls ? ' ' + cls : '') }, h('span', null, label), input);

  function numberInput(value, onChange, opts) {
    return h('input', Object.assign({ type: 'number', value: value === null || value === undefined ? '' : value, placeholder: 'Default',
      oninput: (e) => onChange(e.target.value === '' ? null : Number(e.target.value)) }, opts || {}));
  }

  function selectInput(value, options, onChange) {
    return h('select', { onchange: (e) => onChange(e.target.value) },
      options.map(([v, label]) => h('option', { value: v, selected: String(value) === String(v) }, label)));
  }

  function colorInput(value, onChange) {
    const text = h('input', { type: 'text', value: value || '', placeholder: 'Default', 'aria-label': 'Hex colour',
      onchange: (e) => { const v = RU.normalizeHex(e.target.value) || ''; e.target.value = v; picker.value = v || '#000000'; picker.className = v ? '' : 'unset'; onChange(v); } });
    const picker = h('input', { type: 'color', value: RU.normalizeHex(value) || '#000000', class: value ? '' : 'unset', 'aria-label': 'Pick colour',
      oninput: (e) => { text.value = e.target.value; picker.className = ''; onChange(e.target.value); } });
    return h('span', { class: 'colorfield' }, picker, text);
  }

  /** Collapsible section; remembers which one is open per tab. */
  const openSection = {};
  function acc(tab, id, title, body, count) {
    const isOpen = (openSection[tab] === undefined ? null : openSection[tab]) === id;
    const d = h('details', { class: 'acc', open: isOpen },
      h('summary', null, title, count ? h('span', { class: 'count' }, count) : null),
      h('div', { class: 'acc-body' }, body));
    // Record the open section on click too: the toggle event comes a moment later.
    d.firstChild.addEventListener('click', () => { openSection[tab] = d.open ? null : id; });
    d.addEventListener('toggle', () => {
      if (d.open) {
        openSection[tab] = id;
        d.parentElement && d.parentElement.querySelectorAll('details.acc[open]').forEach((o) => { if (o !== d) o.open = false; });
      } else if (openSection[tab] === id) openSection[tab] = null;
    });
    return d;
  }

  const TRANSFORM_OPTS = [['', 'Default'], ['none', 'None'], ['uppercase', 'UPPERCASE'], ['lowercase', 'lowercase'], ['capitalize', 'Capitalise']];
  const WEIGHT_OPTS = [['', 'Default'], ['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']];

  // ================================================================ Styles tab
  function stylesTab() {
    const gs = state.config.globalStyles;
    const anim = state.config.animation;
    const nav = state.config.navigation;
    const wdg = state.config.widget;
    const set = (k) => (v) => { gs[k] = v; saveConfig(); };
    const setAnim = (k) => (v) => { anim[k] = v; saveConfig(); };
    const T = 'styles';
    return [
      h('p', { class: 'lead' }, 'Styling Rise has no setting for. Theme fonts, colours and block padding stay in Rise.'),
      acc(T, 'blocks', 'Blocks', [
        field('Corner radius', numberInput(gs.blockRadius, set('blockRadius'), { min: 0, max: 64 })),
        field('Shadow', selectInput(gs.blockShadow, [['none', 'None'], ['soft', 'Soft'], ['medium', 'Medium'], ['strong', 'Strong']], set('blockShadow'))),
        field('Image corner radius', numberInput(gs.imageRadius, set('imageRadius'), { min: 0, max: 64 })),
      ]),
      acc(T, 'start', 'Start page', startPageSection()),
      acc(T, 'pagebg', 'Course background', [
        h('p', { class: 'empty' }, 'One image fixed behind the whole course. It stays still as learners scroll. Shows in Preview and the published course.'),
        field('Image', imageInput(gs.pageImage, (v) => { gs.pageImage = v; saveConfig(); }), 'stack'),
        gs.pageImage ? [
          field('Overlay', selectInput(gs.pageOverlay || 'light', [['light', 'Light'], ['dark', 'Dark'], ['none', 'None']], set('pageOverlay'))),
          field('Blocks', selectInput(gs.pageBlocks || 'frosted', [['frosted', 'Frosted glass'], ['solid', 'Solid (as Rise)'], ['clear', 'Seamless (no block backgrounds)']], (v) => { gs.pageBlocks = v; saveConfig(); panel.render(); })),
          gs.pageBlocks === 'clear' ? h('p', { class: 'empty' }, 'Every block, Rise\u2019s and RiseUp\u2019s, sits straight on the image. With the Dark overlay, text turns white. RiseUp blocks with their own background keep it.') : null,
        ] : null,
      ]),
      acc(T, 'animation', 'Scroll animation', [
        field('Blocks appear with', selectInput(anim.type, Object.entries(RU.ANIMATIONS), setAnim('type'))),
        field('Speed', selectInput(String(anim.duration), [['450', 'Quick'], ['700', 'Normal'], ['1100', 'Slow']], (v) => setAnim('duration')(Number(v)))),
        h('p', { class: 'empty' }, 'Shows in Preview and the published course. Learners who turn off motion on their device don’t see it.'),
      ]),
      acc(T, 'nav', 'Course navigation', [
        field('Menu', selectInput(nav.layout, Object.entries(RU.NAV_LAYOUTS), (v) => { nav.layout = v; saveConfig(); panel.render(); })),
        nav.layout !== 'rise' ? [
          field('Bar colour', selectInput(nav.style, [['light', 'Light'], ['dark', 'Dark'], ['brand', 'Course colour']], (v) => { nav.style = v; saveConfig(); })),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: nav.progress !== false, onchange: (e) => { nav.progress = e.target.checked; saveConfig(); } }), 'Show a progress line'),
          field('Title', h('input', { type: 'text', value: nav.title || '', placeholder: 'Course title', oninput: (e) => { nav.title = e.target.value; saveConfig({ silent: true }); } })),
          field('Logo', imageInput(nav.logo, (v) => { nav.logo = v; saveConfig(); }), 'stack'),
          h('p', { class: 'empty' }, 'Replaces Rise\u2019s left sidebar with a menu across the top. See it in Preview and the published course.'),
        ] : null,
      ]),
      acc(T, 'widget', 'Floating space', [
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(wdg.enabled), onchange: (e) => { wdg.enabled = e.target.checked; saveConfig(); panel.render(); } }), 'Show a floating space learners can move around'),
        wdg.enabled ? [
          h('p', { class: 'empty', style: 'margin-top:4px' }, 'Tools to include (each gets a tab):'),
          [['score', 'Score from activities'], ['collection', 'Collection (Collectable blocks)'], ['menu', 'Lesson menu'], ['notes', 'Notepad, saved as a PDF'], ['checklist', 'Checklist (Animated checklists set to floating)']].map(([k, lab]) =>
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(wdg.tools && wdg.tools[k]), onchange: (e) => { wdg.tools = Object.assign({}, wdg.tools, { [k]: e.target.checked }); saveConfig(); } }), lab)),
          field('Title', h('input', { type: 'text', value: wdg.title || '', placeholder: 'Default', oninput: (e) => { wdg.title = e.target.value; saveConfig({ silent: true }); } })),
          h('p', { class: 'empty' }, 'Appears in Preview and the published course. Learners can drag it anywhere; progress is kept on their device.'),
        ] : null,
      ]),
      acc(T, 'lives', 'Lives and collectables', livesSection()),
      acc(T, 'buttons', 'Buttons', [
        field('Corner radius', numberInput(gs.buttonRadius, set('buttonRadius'), { min: 0, max: 64 })),
        field('Letter case', selectInput(gs.buttonTextTransform, TRANSFORM_OPTS, set('buttonTextTransform'))),
        field('Weight', selectInput(gs.buttonFontWeight, WEIGHT_OPTS, set('buttonFontWeight'))),
      ]),
      acc(T, 'headings', 'Headings', [
        field('Letter case', selectInput(gs.headingTextTransform, TRANSFORM_OPTS, set('headingTextTransform'))),
        field('Weight', selectInput(gs.headingFontWeight, WEIGHT_OPTS, set('headingFontWeight'))),
      ]),
      acc(T, 'links', 'Links', [
        field('Colour', colorInput(gs.linkColor, set('linkColor'))),
        field('Underline', selectInput(gs.linkUnderline, [['', 'Default'], ['always', 'Always'], ['hover', 'On hover'], ['none', 'Never']], set('linkUnderline'))),
      ]),
      acc(T, 'css', 'Custom CSS', [
        h('textarea', { class: 'code', spellcheck: false, value: gs.customCss || '', 'aria-label': 'Custom CSS', placeholder: '/* Applied in the editor and the published course */', oninput: (e) => set('customCss')(e.target.value) }),
      ]),
    ];
  }

  /** Course settings for lives: what is collected, how many, how they show and what changes them. */
  function livesSection() {
    const lv = state.config.lives;
    const set = (k, rerender) => (v) => { lv[k] = v; saveConfig(); applyMarksSoon(); if (rerender) panel.render(); };
    return [
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(lv.enabled), onchange: (e) => { lv.enabled = e.target.checked; saveConfig(); panel.render(); } }), 'Use lives in this course'),
      h('p', { class: 'empty' }, 'Learners see their lives on screen throughout the course. Add Collectable and Win or lose a life blocks from RiseUp blocks in the Block library.'),
      lv.enabled ? [
        field('Learners', selectInput(lv.mode, [['collect', 'Start with none and collect them'], ['lose', 'Start with some and can lose them']], (v) => { lv.mode = v; if (v === 'lose' && !lv.start) lv.start = 3; if (v === 'collect') lv.start = 0; saveConfig(); panel.render(); })),
        lv.mode === 'lose' ? field('Lives at the start', numberInput(lv.start, (v) => set('start')(v === null ? 3 : v), { min: 1, max: 20 })) : null,
        field('Most they can hold', numberInput(lv.max, (v) => set('max')(v === null ? 5 : v), { min: 1, max: 20 })),
        field('What they collect', selectInput(lv.icon, RU.LIFE_ICONS, set('icon', true))),
        lv.icon === 'image' ? [field('Your picture', imageInput(lv.image, set('image')), 'stack'), field('Its name', h('input', { type: 'text', value: lv.name || '', placeholder: 'life', oninput: (e) => { lv.name = e.target.value; saveConfig({ silent: true }); } }))] : null,
        field('Display', selectInput(lv.display, [['row', 'Row of icons'], ['counter', 'Counter'], ['chip', 'Chip learners can drag']], set('display'))),
        field('Corner', selectInput(lv.corner, [['tr', 'Top right'], ['tl', 'Top left'], ['br', 'Bottom right'], ['bl', 'Bottom left']], set('corner'))),
        field('Label', h('input', { type: 'text', value: lv.title || '', placeholder: 'Lives', oninput: (e) => { lv.title = e.target.value; saveConfig({ silent: true }); } })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(lv.earnRight), onchange: (e) => set('earnRight')(e.target.checked) }), 'Every activity answered fully right earns one'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: lv.mode === 'lose' || Boolean(lv.loseWrong), disabled: lv.mode === 'lose', onchange: (e) => set('loseWrong')(e.target.checked) }), 'Every activity with a wrong answer costs one'),
        lv.mode === 'lose' ? [
          field('When they run out', selectInput(lv.outActions, [['both', 'Offer Refill and Back to the start'], ['refill', 'Offer Refill only'], ['restart', 'Offer Back to the start only']], set('outActions'))),
          field('Message', h('textarea', { rows: 2, value: lv.outText || '', placeholder: 'Have another look at this lesson, then try again.', oninput: (e) => { lv.outText = e.target.value; saveConfig({ silent: true }); } }), 'stack'),
        ] : null,
        h('p', { class: 'empty' }, 'Appears in Preview and the published course. Lives are kept on each learner’s device. Only RiseUp activities can win or lose lives; Rise’s own knowledge checks can’t be read.'),
        h('p', { class: 'group-label', style: 'margin-top:14px' }, 'Testing'),
        h('p', { class: 'empty' }, 'Preview remembers your lives too. Use the Reset button next to the lives in Preview, or this button, to start again. Learners never see either.'),
        h('button', { class: 'btn', type: 'button', onclick: () => {
          const n = RU.resetAllLives ? RU.resetAllLives(window) : 0;
          panel.status(n ? 'Test lives reset. Refresh Preview to start again.' : 'Nothing to reset: no lives saved in Preview yet.', 'ok');
        } }, 'Reset test lives'),
      ] : null,
    ];
  }

  /** Settings for the custom start page, with a live preview. */
  function startPageSection() {
    const sp = state.config.startPage;
    const set = (k, rerender) => (v) => { sp[k] = v; saveConfig(); if (rerender) panel.render(); else drawPreview(); };
    const box = h('div', { class: 'preview preview-start' });
    function drawPreview() {
      const title = state.config.courseTitle || courseTitleGuess();
      const built = RU.startPageEl(document, sp, { courseTitle: title });
      const theme = Object.assign({}, state.config.componentTheme);
      if (state.config.componentTheme.matchCourse !== false) {
        const look = RU.detectCourseTheme(document, null);
        delete look.dark; delete look.ink;
        RU.applyCourseTheme(built.page, look, { keepAccent: true });
      }
      box.replaceChildren(h('span', { class: 'preview-label' }, 'Preview'), built.page);
    }
    const out = [
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(sp.enabled), onchange: (e) => { sp.enabled = e.target.checked; saveConfig(); panel.render(); } }), 'Replace Rise\u2019s cover page with this start page'),
    ];
    if (!sp.enabled) return out.concat([h('p', { class: 'empty' }, 'A hero-style first page with the course title and a Start button. Shows in Preview and the published course.')]);
    drawPreview();
    return out.concat([
      box,
      field('Design', selectInput(sp.style, Object.entries(RU.START_STYLES), set('style'))),
      field('Small heading', h('input', { type: 'text', value: sp.eyebrow || '', placeholder: 'eg Module 1', oninput: (e) => set('eyebrow')(e.target.value) }), 'stack'),
      field('Title', h('input', { type: 'text', value: sp.title || '', placeholder: 'The course title', oninput: (e) => set('title')(e.target.value) }), 'stack'),
      field('Subtitle', h('textarea', { value: sp.subtitle || '', rows: 2, oninput: (e) => set('subtitle')(e.target.value) }), 'stack'),
      field('What you\u2019ll learn (one per line, optional)', h('textarea', { value: sp.bullets || '', rows: 3, oninput: (e) => set('bullets')(e.target.value) }), 'stack'),
      field('Image', imageInput(sp.image, (v) => { sp.image = v; saveConfig(); }), 'stack'),
      field('Logo', imageInput(sp.logo, (v) => { sp.logo = v; saveConfig(); }), 'stack'),
      field('Duration (optional)', h('input', { type: 'text', value: sp.duration || '', placeholder: 'eg 15 minutes', oninput: (e) => set('duration')(e.target.value) })),
      field('Button text', h('input', { type: 'text', value: sp.buttonText || '', placeholder: 'Start course', oninput: (e) => set('buttonText')(e.target.value) })),
      field('Start at lesson', h('input', { type: 'text', value: sp.startAt || '1', placeholder: '1, or a lesson title', oninput: (e) => set('startAt')(e.target.value) })),
      h('p', { class: 'empty' }, 'Learners coming back see Continue, which takes them to where they left off. Using a course menu? Put its lesson number or title in Start at lesson.'),
    ]);
  }

  // ================================================================ Text tab
  let selectedStyleId = null;

  function textTab() {
    const cfg = state.config;
    const T = 'text';
    if (openSection[T] === undefined) openSection[T] = 'styles';
    const fontNames = cfg.fonts.map((f) => f.family);
    const fontInput = h('input', { type: 'text', placeholder: 'Google Fonts name, eg Lora', list: 'riseup-font-list', 'aria-label': 'Font name' });
    const addFont = () => {
      const family = RU.safeFamily(fontInput.value);
      if (!family) return panel.status('Type a font name exactly as it appears on fonts.google.com.', 'error');
      if (!fontNames.includes(family)) cfg.fonts.push({ family, weights: [400, 700], italic: true });
      saveConfig();
      panel.render();
    };

    const style = cfg.textStyles.find((s) => s.id === selectedStyleId) || null;
    const newStyle = () => {
      const s = { id: RU.uid('s'), name: 'Style ' + (cfg.textStyles.length + 1), fontFamily: fontNames[0] || '', fontWeight: '', italic: false,
        textTransform: '', letterSpacing: null, color: '', gradientFrom: '', gradientTo: '', gradientAngle: 90, shadow: '', smallCaps: false, highlight: '' };
      cfg.textStyles.push(s);
      selectedStyleId = s.id;
      saveConfig({ now: true });
      panel.render();
    };

    const applyToSelection = () => {
      if (!style) return panel.status('Choose or create a style first.', 'error');
      const text = lastSelection;
      if (!text) return panel.status('Select some text in the course first.', 'error');
      if (text.length > 300) return panel.status('Select a shorter phrase (300 characters or fewer).', 'error');
      cfg.textRules = cfg.textRules.filter((r) => r.text !== text);
      cfg.textRules.push({ id: RU.uid('r'), text, styleId: style.id, matchCase: true, wholeWord: false });
      saveConfig({ now: true });
      panel.render();
      panel.status('“' + text.slice(0, 40) + (text.length > 40 ? '…' : '') + '” now uses ' + style.name + '.', 'ok');
    };

    return [
      h('p', { class: 'lead' }, 'Style any word or phrase. In the editor styled text is underlined; Preview shows the full style.'),
      acc(T, 'styles', 'Text styles', [
        cfg.textStyles.length
          ? h('ul', { class: 'list' }, cfg.textStyles.map((s) => h('li', { class: 'item' + (s.id === selectedStyleId ? ' selected' : '') },
              h('button', { class: 'grow', type: 'button', onclick: () => { selectedStyleId = s.id === selectedStyleId ? null : s.id; panel.render(); } }, s.name),
              h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Delete ' + s.name, title: 'Delete', onclick: () => {
                cfg.textStyles = cfg.textStyles.filter((x) => x.id !== s.id);
                cfg.textRules = cfg.textRules.filter((r) => r.styleId !== s.id);
                if (selectedStyleId === s.id) selectedStyleId = null;
                saveConfig(); panel.render();
              } }, svg('trash')))))
          : h('p', { class: 'empty' }, 'No text styles yet.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', disabled: !style, onclick: applyToSelection }, 'Apply to selected text'),
          h('button', { class: 'btn', type: 'button', onclick: newStyle }, 'New style')),
        style ? styleEditor(style, fontNames) : null,
      ], cfg.textStyles.length ? String(cfg.textStyles.length) : ''),
      acc(T, 'fonts', 'Fonts', [
        h('div', { class: 'row' }, fontInput, h('button', { class: 'btn', type: 'button', onclick: addFont }, 'Add')),
        h('datalist', { id: 'riseup-font-list' }, RU.SUGGESTED_FONTS.map((f) => h('option', { value: f }))),
        fontNames.length
          ? h('ul', { class: 'list' }, cfg.fonts.map((f, i) => h('li', { class: 'item' },
              h('span', { class: 'grow', style: "font-family:'" + f.family + "'; font-size: 15px" }, f.family),
              h('button', { class: 'icon-btn', type: 'button', title: 'Remove', 'aria-label': 'Remove ' + f.family, onclick: () => { cfg.fonts.splice(i, 1); saveConfig(); panel.render(); } }, svg('trash')))))
          : h('p', { class: 'empty' }, 'Any Google Font, used only where you apply it.'),
      ], cfg.fonts.length ? String(cfg.fonts.length) : ''),
      acc(T, 'phrases', 'Styled phrases', [
        cfg.textRules.length
          ? h('ul', { class: 'list' }, cfg.textRules.map((r) => {
              const s = cfg.textStyles.find((x) => x.id === r.styleId);
              return h('li', { class: 'item' },
                h('span', { class: 'grow', title: r.text }, '“' + r.text + '”', h('span', { class: 'sub' }, s ? s.name : '?')),
                h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove', title: 'Remove', onclick: () => { cfg.textRules = cfg.textRules.filter((x) => x !== r); saveConfig(); panel.render(); } }, svg('trash')));
            }))
          : h('p', { class: 'empty' }, 'Select text in the course, then Apply to selected text.'),
      ], cfg.textRules.length ? String(cfg.textRules.length) : ''),
    ];
  }

  function styleEditor(s, fontNames) {
    const set = (k, rerender) => (v) => { s[k] = v; saveConfig(); if (rerender) panel.render(); };
    return h('div', { style: 'margin-top:10px' },
      field('Name', h('input', { type: 'text', value: s.name, onchange: (e) => set('name', true)(e.target.value || 'Untitled') })),
      field('Font', selectInput(s.fontFamily, [['', 'Same as Rise']].concat(fontNames.map((f) => [f, f])), set('fontFamily'))),
      field('Weight', selectInput(s.fontWeight, WEIGHT_OPTS, set('fontWeight'))),
      field('Colour', colorInput(s.color, set('color'))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.italic, onchange: (e) => set('italic')(e.target.checked) }), 'Italic'),
      h('details', { class: 'acc', style: 'margin-top:8px' },
        h('summary', null, 'More effects'),
        h('div', { class: 'acc-body' },
          field('Letter case', selectInput(s.textTransform, TRANSFORM_OPTS, set('textTransform'))),
          field('Letter spacing (em)', numberInput(s.letterSpacing, set('letterSpacing'), { step: 0.01, min: -0.2, max: 1 })),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.smallCaps, onchange: (e) => set('smallCaps')(e.target.checked) }), 'Small caps'),
          field('Highlight', colorInput(s.highlight, set('highlight'))),
          field('Gradient from', colorInput(s.gradientFrom, set('gradientFrom'))),
          field('Gradient to', colorInput(s.gradientTo, set('gradientTo'))),
          field('Gradient angle', numberInput(s.gradientAngle, set('gradientAngle'), { min: 0, max: 360 })),
          field('Shadow', selectInput(s.shadow, [['', 'None'], ['soft', 'Soft'], ['strong', 'Strong'], ['glow', 'Glow']], set('shadow'))))),
      h('div', { class: 'sample' }, h('span', { class: RU.styleClass(s.id) }, 'The quick brown fox')));
  }

  // ================================================================ Blocks tab
  let editingId = null;

  function component(id) { return state.config.components.find((c) => c.id === id) || null; }

  async function copyText(text, okMsg) {
    try { await navigator.clipboard.writeText(text); panel.status(okMsg, 'ok'); }
    catch (e) { panel.status('Copying was blocked. Select the code and copy it with Ctrl+C.', 'error'); }
  }

  /** Scroll the lesson to a block's place, if it's on this page. */
  function showInLesson(c) {
    const marker = findMarkers().find((m) => m.id === c.id);
    const node = marker && marker.range.startContainer.parentElement;
    if (node) { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); panel.status(''); }
    else panel.status('That block isn\u2019t in this lesson. It may be in another lesson.', '');
  }

  function blocksTab() {
    const comp = editingId && component(editingId);
    return comp ? blockEditor(comp) : blockHome();
  }

  function blockHome() {
    const cfg = state.config;
    const T = 'blocks';
    const theme = cfg.componentTheme;
    return [
      backupDue() ? h('p', { class: 'lead', style: 'margin-bottom:6px' }, 'Your RiseUp work is saved in this browser only, and removing the extension deletes it. ', h('button', { class: 'link', type: 'button', onclick: backupAll }, 'Back up now')) : null,
      cfg.components.length ? [
        h('p', { class: 'group-label' }, 'In this course'),
        h('ul', { class: 'list' }, cfg.components.map((c) => h('li', { class: 'item' },
          h('button', { class: 'grow', type: 'button', onclick: () => panel.openBlock(c.id) },
            c.name || RU.TYPES[c.type].label, h('span', { class: 'sub' }, RU.TYPES[c.type] ? RU.TYPES[c.type].label + ' · ' + c.id : c.type)),
          h('button', { class: 'icon-btn', type: 'button', title: 'Show in the lesson', 'aria-label': 'Show ' + (c.name || RU.TYPES[c.type].label) + ' in the lesson', onclick: () => showInLesson(c) }, svg('find'))))),
      ] : null,
      h('div', { class: 'howto-add' },
        h('strong', null, 'Adding a block'),
        h('p', null, 'In Rise, open the Block library (the + between blocks) and choose ', h('b', null, 'RiseUp blocks'), '. Pick a block and it\u2019s added to the lesson. Click a block in the lesson to change it here.')),
      h('label', { class: 'check', style: 'margin-top:10px' }, h('input', { type: 'checkbox', checked: state.settings.inCategories !== false, onchange: (e) => {
        state.settings.inCategories = e.target.checked;
        store.set({ 'riseup:settings': state.settings });
        if (!e.target.checked) document.querySelectorAll('.' + CAT_ITEM_CLASS).forEach((el) => el.remove());
        else ensureCategoryItems();
        ensureCategoryDots();
      } }), 'Also show RiseUp blocks in Rise\u2019s categories (for example the dividers under Divider)'),
      state.settings.inCategories !== false ? field('Show them', selectInput(state.settings.catPosition === 'bottom' ? 'bottom' : 'top', [['top', 'Above Rise\u2019s blocks'], ['bottom', 'Below Rise\u2019s blocks']], (v) => {
        state.settings.catPosition = v;
        store.set({ 'riseup:settings': state.settings });
        document.querySelectorAll('.' + CAT_ITEM_CLASS).forEach((el) => el.remove());
        ensureCategoryItems();
      })) : null,
      h('div', { class: 'howto-add' },
        h('strong', null, 'Rise layout details'),
        h('p', null, 'Records how Rise is laid out (its menus and buttons only, never your course\u2019s words) so RiseUp can fit in with it. Menu: click the button, then open the Block library and click a category such as Divider within 30 seconds. Block controls: click the button, then hover over a RiseUp block in the lesson and click Rise\u2019s own buttons on it.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => { if (panel.closePanel) panel.closePanel(); watchLibrary(); } }, 'Copy Rise menu details'),
          h('button', { class: 'btn', type: 'button', title: 'Records Rise\u2019s buttons around a RiseUp block in this lesson (not its content)', onclick: () => { if (panel.closePanel) panel.closePanel(); watchLibrary('block'); } }, 'Copy block controls details'))),
      h('div', { class: 'howto-add' },
        h('strong', null, 'Articulate request details'),
        h('p', null, 'For publishing to Review 360: for 10 minutes, notes how Rise and Review 360 ask for an export and upload a file (addresses and field names only, never values, logins or files). Click Record, export the course (Publish › Download › Web), upload a short video in Review 360, then click Stop and copy in the message at the bottom of the screen.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => startNetlog() }, 'Record Articulate requests'),
          h('button', { class: 'btn', type: 'button', onclick: () => stopNetlog() }, 'Stop and copy request details'))),
      h('div', { style: 'margin-top:14px' }, acc(T, 'look', 'Block look', [
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: theme.matchCourse !== false, onchange: (e) => { theme.matchCourse = e.target.checked; saveConfig(); panel.render(); } }), 'Match the course\u2019s colour, fonts and buttons'),
        h('p', { class: 'empty' }, theme.matchCourse !== false
          ? 'Blocks take the Rise theme colour, heading and body fonts, text colour and button shape, and adapt to dark block backgrounds.'
          : 'Blocks use the colour below and the page\u2019s default font.'),
        field(theme.matchCourse !== false ? 'Override colour' : 'Accent colour', colorInput(theme.accent, (v) => { theme.accent = v; saveConfig(); })),
        field('Corner radius', numberInput(theme.radius, (v) => { theme.radius = v === null ? 12 : v; saveConfig(); }, { min: 0, max: 32 })),
        h('p', { class: 'group-label', style: 'margin-top:16px' }, 'Default background'),
        h('p', { class: 'empty' }, 'Used behind every RiseUp block unless a block sets its own or None.'),
        formFields(RU.BG_FIELDS.map((f) => Object.assign({}, f, { key: f.key.replace(/^bg/, '').replace(/^./, (c) => c.toLowerCase()) })), theme.bg = theme.bg || {}, () => saveConfig()),
      ])),
    ];
  }

  function blockEditor(comp) {
    const def = RU.TYPES[comp.type];
    // Blocks where clicking the preview image adds a point: which list it adds to.
    const PICK = { hotspots: ['points', (n) => ({ title: 'Spot ' + n, text: '' })], torch: ['points', (n) => ({ title: 'Spot ' + n, text: '' })], labelled: ['labels', (n) => ({ label: 'Label ' + n, text: '' })] };
    const pickable = Boolean(PICK[comp.type]);
    const previewBox = h('div', { class: 'preview' + (pickable ? ' pickable' : '') });
    const drawPreview = () => {
      const node = RU.renderComponent(document, comp, { courseKey: 'preview', static: true, bg: state.config.componentTheme.bg });
      const theme = state.config.componentTheme;
      if (node && theme.matchCourse !== false) {
        // Preview with the course's fonts and colours, read from the lesson that's open.
        const look = RU.detectCourseTheme(document, null);
        delete look.dark; // the preview card is always light
        RU.applyCourseTheme(node, look, { keepAccent: true });
      }
      previewBox.replaceChildren(h('span', { class: 'preview-label' }, pickable ? 'Preview · click the image to add a spot' : 'Preview'), node || '');
      const torchStage = previewBox.querySelector('.ru-torch-stage');
      if (torchStage) torchStage.classList.add('is-lit'); // authors see every spot
      if (pickable) {
        const stage = previewBox.querySelector('.ru-hs-stage, .ru-torch-stage, .ru-lg-stage');
        stage && stage.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          const r = stage.getBoundingClientRect();
          const x = Math.round(((e.clientX - r.left) / r.width) * 100);
          const y = Math.round(((e.clientY - r.top) / r.height) * 100);
          const [listKey, make] = PICK[comp.type];
          comp.data[listKey] = (comp.data[listKey] || []).concat([Object.assign(make((comp.data[listKey] || []).length + 1), { x, y })]);
          saveConfig();
          panel.render();
        });
      }
    };
    const changed = () => { saveConfig({ silent: true }); drawPreview(); applyMarksSoon(); };
    drawPreview();
    return [
      h('button', { class: 'link back', type: 'button', onclick: () => { editingId = null; panel.render(); } }, '← All blocks'),
      h('p', { class: 'howto' }, 'Changes show on the ' + def.label.toLowerCase() + ' in the lesson straight away, and in Preview and the published course.'),
      previewBox,
      field('Block name', h('input', { type: 'text', value: comp.name || '', placeholder: def.label, oninput: (e) => { comp.name = e.target.value; saveConfig({ silent: true }); } })),
      formFields(def.fields, comp.data, changed),
      backgroundSection(comp, changed),
      h('div', { class: 'row', style: 'margin-top:14px' },
        h('button', { class: 'btn danger', type: 'button', onclick: () => {
          if (!confirm('Delete “' + (comp.name || def.label) + '” from RiseUp? Then delete its block in Rise too (the block\u2019s menu \u2192 Delete).')) return;
          state.config.components = state.config.components.filter((c) => c !== comp);
          editingId = null; saveConfig({ now: true }); panel.render();
        } }, svg('trash'), 'Delete block')),
    ];
  }

  /** Background settings for one block: course default, its own, or none. */
  function backgroundSection(comp, changed) {
    const data = comp.data;
    const mode = data.bgMode || 'default';
    const hasDefault = Boolean(state.config.componentTheme.bg && (state.config.componentTheme.bg.image || state.config.componentTheme.bg.color));
    return h('details', { class: 'acc', style: 'margin-top:12px', open: mode === 'custom' },
      h('summary', null, 'Background', h('span', { class: 'count' }, mode === 'custom' ? 'Custom' : mode === 'none' ? 'None' : (hasDefault ? 'Course default' : ''))),
      h('div', { class: 'acc-body' },
        field('Background', selectInput(mode, [['none', 'None'], ['default', hasDefault ? 'Course default' : 'Course default (none set)'], ['custom', 'Custom for this block']], (v) => { data.bgMode = v; changed(); panel.render(); })),
        mode === 'custom' ? formFields(RU.BG_FIELDS, data, changed) : h('p', { class: 'empty' }, hasDefault ? 'Uses the course default from Blocks \u2192 Block look.' : 'Set a default for every block under Blocks \u2192 Block look, or choose Custom.')));
  }

  let marksTimer = null;
  function applyMarksSoon() { clearTimeout(marksTimer); marksTimer = setTimeout(applyAll, 500); }

  /** Build form controls from a block type's field schema. */
  function formFields(fields, data, changed) {
    return fields.map((f) => {
      const set = (v) => { data[f.key] = v; changed(); };
      const v = data[f.key];
      switch (f.type) {
        case 'text': return field(f.label, h('input', { type: 'text', value: v || '', placeholder: f.placeholder || '', oninput: (e) => set(e.target.value) }), 'stack');
        case 'textarea': return field(f.label, h('textarea', { value: v || '', rows: 3, oninput: (e) => set(e.target.value) }), 'stack');
        case 'number': return field(f.label, numberInput(v, set, { min: f.min, max: f.max }));
        case 'color': return field(f.label, colorInput(v, set));
        case 'select': return field(f.label, selectInput(v, f.options, set));
        case 'checkbox': return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(v), onchange: (e) => set(e.target.checked) }), f.label);
        case 'image': return field(f.label, imageInput(v, set), 'stack');
        case 'font': return field(f.label, fontSelect(v, set));
        case 'list': return listField(f, data, changed);
        default: return null;
      }
    });
  }

  function listField(f, data, changed) {
    const items = Array.isArray(data[f.key]) ? data[f.key] : (data[f.key] = []);
    const blank = () => Object.fromEntries(f.fields.map((x) => [x.key, x.type === 'number' ? 50 : '']));
    return h('div', { class: 'listfield' },
      h('div', { class: 'lf-head' }, f.label,
        h('button', { class: 'btn', type: 'button', disabled: items.length >= (f.max || 99), onclick: () => { items.push(blank()); changed(); panel.render(); } }, '+ Add')),
      items.map((it, i) => h('div', { class: 'lf-item' },
        h('div', { class: 'lf-item-head' }, h('span', null, (f.itemLabel || 'Item') + ' ' + (i + 1)),
          h('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { items.splice(i - 1, 0, items.splice(i, 1)[0]); changed(); panel.render(); } }, '↑'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === items.length - 1, onclick: () => { items.splice(i + 1, 0, items.splice(i, 1)[0]); changed(); panel.render(); } }, '↓'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Remove', 'aria-label': 'Remove ' + (f.itemLabel || 'item') + ' ' + (i + 1), disabled: items.length <= (f.min || 0), onclick: () => { items.splice(i, 1); changed(); panel.render(); } }, svg('trash'))),
        formFields(f.fields, it, changed))));
  }

  /**
   * Font picker for a block: the course's heading and body fonts, fonts already added to
   * the course, and popular Google fonts. Picking a Google font adds it to the course's
   * fonts, so it loads in the editor and is included when the course is published.
   */
  function fontSelect(value, onChange) {
    const cfg = state.config;
    const added = cfg.fonts.map((f) => f.family);
    const more = RU.SUGGESTED_FONTS.filter((f) => !added.includes(f));
    const opt = (v, label) => h('option', { value: v, selected: (value || '') === v }, label);
    const select = h('select', { onchange: (e) => {
      const v = e.target.value;
      if (v && v !== 'body' && !cfg.fonts.some((f) => f.family === v)) {
        const family = RU.safeFamily(v);
        if (family) { cfg.fonts.push({ family, weights: [400, 700], italic: false }); saveConfig({ now: true }); applyAll(); }
      }
      onChange(v);
    } },
      opt('', 'Course heading font'), opt('body', 'Course body font'),
      added.length ? h('optgroup', { label: 'Fonts in this course' }, added.map((f) => opt(f, f))) : null,
      h('optgroup', { label: 'More fonts (added to the course)' }, more.map((f) => opt(f, f))));
    return select;
  }

  /** Image picker: upload (resized and stored with the block) or a web address. */
  function imageInput(value, onChange) {
    const thumb = h('span', { class: 'thumb', style: value ? "background-image:url('" + String(value).replace(/'/g, '%27') + "')" : '' });
    const url = h('input', { type: 'text', placeholder: 'Upload or paste an image address', value: value && !value.startsWith('data:') ? value : (value ? 'Uploaded image' : ''),
      onchange: (e) => { const v = e.target.value.trim(); if (v === 'Uploaded image') return; onChange(RU.safeUrl(v, 'image')); panel.render(); } });
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { onChange(await shrinkImage(f)); panel.render(); }
      catch (err) { panel.status('That image couldn’t be read. Try a JPG or PNG.', 'error'); }
    } });
    return h('span', { class: 'imgfield' }, thumb, url,
      h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Upload'),
      value ? h('button', { class: 'icon-btn', type: 'button', title: 'Remove image', 'aria-label': 'Remove image', onclick: () => { onChange(''); panel.render(); } }, svg('trash')) : null,
      file);
  }

  /** Resize uploads to at most 1600px so courses stay light. */
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const src = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(src);
        resolve(file.type === 'image/png' || file.type === 'image/gif' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('bad image')); };
      img.src = src;
    });
  }

  // ================================================================ Find tab
  const find = { query: '', replacement: '', matchCase: false, wholeWord: false, results: [] };

  function editableHost(node) {
    for (let e = node.parentElement; e; e = e.parentElement) if (e.isContentEditable && (!e.parentElement || !e.parentElement.isContentEditable)) return e;
    return null;
  }

  function scan() {
    find.results = [];
    if (globalThis.CSS && CSS.highlights) CSS.highlights.delete('riseup-find');
    if (!find.query) return;
    for (const root of contentRoots()) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (panel.host && panel.host.contains(n)) continue;
        if (n.parentElement && n.parentElement.closest('script,style,noscript')) continue;
        for (const start of RU.findMatches(n.nodeValue, find.query, find)) {
          const range = document.createRange();
          range.setStart(n, start);
          range.setEnd(n, start + find.query.length);
          find.results.push({ node: n, start, range, editable: Boolean(editableHost(n)) });
        }
      }
    }
    if (globalThis.CSS && CSS.highlights && typeof Highlight === 'function' && find.results.length) {
      CSS.highlights.set('riseup-find', new Highlight(...find.results.map((r) => r.range)));
    }
  }

  function replaceResult(r) {
    const host = editableHost(r.node);
    if (!host || !r.node.isConnected) return false;
    host.focus();
    const sel = document.getSelection();
    sel.removeAllRanges();
    sel.addRange(r.range);
    // Go through the editor's own input handling so Rise records and saves the change.
    const ok = document.execCommand('insertText', false, find.replacement);
    host.dispatchEvent(new Event('input', { bubbles: true }));
    return ok;
  }

  function findTab() {
    const run = () => { scan(); panel.render(); };
    const q = h('input', { type: 'text', value: find.query, placeholder: 'Find in this lesson', 'aria-label': 'Find',
      onkeydown: (e) => { if (e.key === 'Enter') { find.query = e.target.value; run(); } } });
    const rep = h('input', { type: 'text', value: find.replacement, placeholder: 'Replace with', 'aria-label': 'Replace with',
      oninput: (e) => { find.replacement = e.target.value; } });
    const editableCount = find.results.filter((r) => r.editable).length;
    return [
      h('div', { class: 'row' }, q, h('button', { class: 'btn', type: 'button', onclick: () => { find.query = q.value; run(); } }, 'Find')),
      h('div', { class: 'row', style: 'margin-top:6px' }, rep,
        h('button', { class: 'btn primary', type: 'button', disabled: !editableCount, onclick: () => {
          find.replacement = rep.value;
          let n = 0;
          for (let i = 0; i < editableCount; i++) {
            const targets = find.results.filter((x) => x.editable);
            if (!targets.length || !replaceResult(targets[targets.length - 1])) break;
            n++;
            if (RU.findMatches(find.replacement, find.query, find).length) {
              for (const r of targets.slice(0, -1).reverse()) if (replaceResult(r)) n++;
              break;
            }
            scan();
          }
          scan(); panel.render();
          panel.status('Replaced ' + n + ' of ' + editableCount + '.', n === editableCount ? 'ok' : 'error');
        } }, 'Replace all')),
      h('div', { class: 'row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: find.matchCase, onchange: (e) => { find.matchCase = e.target.checked; run(); } }), 'Match case'),
        h('label', { class: 'check', style: 'margin-left:10px' }, h('input', { type: 'checkbox', checked: find.wholeWord, onchange: (e) => { find.wholeWord = e.target.checked; run(); } }), 'Whole words')),
      find.query ? h('p', { class: 'empty' }, find.results.length + ' match' + (find.results.length === 1 ? '' : 'es') +
        (find.results.length > editableCount ? ' · ' + (find.results.length - editableCount) + ' need the block clicked in Rise before replacing' : '')) : null,
      h('ul', { class: 'list' }, find.results.slice(0, 200).map((r) => {
        const t = r.node.nodeValue;
        const a = Math.max(0, r.start - 30);
        const b = Math.min(t.length, r.start + find.query.length + 30);
        return h('li', { class: 'item result', onclick: () => {
            r.node.parentElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
            const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r.range);
          } },
          h('span', { class: 'grow' }, (a ? '…' : '') + t.slice(a, r.start), h('mark', null, t.slice(r.start, r.start + find.query.length)), t.slice(r.start + find.query.length, b) + (b < t.length ? '…' : '')),
          r.editable ? h('button', { class: 'btn', type: 'button', onclick: (e) => {
            e.stopPropagation(); find.replacement = rep.value;
            const ok = replaceResult(r); scan(); panel.render();
            panel.status(ok ? 'Replaced.' : 'Rise didn’t accept the change. Edit this one by hand.', ok ? 'ok' : 'error');
          } }, 'Replace') : null);
      })),
      h('p', { class: 'empty', style: 'margin-top:14px' }, 'Whole course? ', h('button', { class: 'link', type: 'button', onclick: openTools }, 'Use course-wide find and replace')),
    ];
  }

  // ================================================================ Colors tab
  const colorUi = { current: '#f04f4d', fg: '#2b2b2b', bg: '#ffffff' };

  function remember(hex) {
    const c = RU.normalizeHex(hex);
    if (!c) return;
    state.colors.recent = [c].concat(state.colors.recent.filter((x) => x !== c)).slice(0, 12);
    saveColors();
  }

  async function copyColor(hex) {
    await copyText(hex, 'Copied ' + hex + '. Paste it into any Rise colour field.');
    remember(hex);
  }

  async function pickFromScreen() {
    if (!('EyeDropper' in window)) return panel.status('This browser has no eyedropper. Use Chrome or Edge 95 or later.', 'error');
    try {
      const { sRGBHex } = await new EyeDropper().open();
      colorUi.current = RU.normalizeHex(sRGBHex) || sRGBHex;
      await copyColor(colorUi.current);
      panel.render();
    } catch (e) { /* cancelled with Esc */ }
  }

  function colorsTab() {
    const T = 'colors';
    if (openSection[T] === undefined) openSection[T] = 'palettes';
    const cur = colorUi.current;
    const ratio = RU.contrastRatio(colorUi.fg, colorUi.bg);
    const g = ratio ? RU.wcagGrades(ratio) : null;
    const badge = (ok, label) => h('span', { class: ok ? 'pass' : 'fail' }, (ok ? '✓ ' : '✗ ') + label);
    const swatch = (hex, onRemove) => h('button', { class: 'swatch', type: 'button', title: hex + (onRemove ? ' · right-click to remove' : ''), 'aria-label': hex, style: 'background:' + hex,
      onclick: () => { colorUi.current = hex; copyColor(hex); panel.render(); },
      oncontextmenu: onRemove ? (e) => { e.preventDefault(); onRemove(); } : null });
    return [
      h('div', { class: 'swatch-big', style: 'background:' + cur }),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: pickFromScreen }, 'Pick from screen'),
        h('input', { type: 'color', value: RU.normalizeHex(cur) || '#000000', 'aria-label': 'Colour', oninput: (e) => { colorUi.current = e.target.value; }, onchange: () => panel.render() }),
        h('input', { type: 'text', value: cur, 'aria-label': 'Hex', style: 'width:90px;flex:1', onchange: (e) => { const v = RU.normalizeHex(e.target.value); if (v) { colorUi.current = v; panel.render(); } } }),
        h('button', { class: 'btn', type: 'button', onclick: () => copyColor(colorUi.current) }, 'Copy')),
      state.colors.recent.length ? h('div', { class: 'swatches', style: 'margin:10px 0 14px' }, state.colors.recent.map((c) => swatch(c))) : h('div', { style: 'height:12px' }),
      acc(T, 'palettes', 'Palettes', [
        state.colors.palettes.map((p, pi) => h('div', { style: 'margin-bottom:12px' },
          h('div', { class: 'row' },
            h('input', { type: 'text', value: p.name, 'aria-label': 'Palette name', onchange: (e) => { p.name = e.target.value || 'Palette'; saveColors(); } }),
            h('button', { class: 'btn', type: 'button', onclick: () => { const c = RU.normalizeHex(colorUi.current); if (c && !p.colors.includes(c)) { p.colors.push(c); saveColors(); panel.render(); } } }, '+ Add current'),
            state.colors.palettes.length > 1 ? h('button', { class: 'icon-btn', type: 'button', title: 'Delete palette', 'aria-label': 'Delete palette', onclick: () => { state.colors.palettes.splice(pi, 1); saveColors(); panel.render(); } }, svg('trash')) : null),
          p.colors.length
            ? h('div', { class: 'swatches' }, p.colors.map((c) => swatch(c, () => { p.colors = p.colors.filter((x) => x !== c); saveColors(); panel.render(); })))
            : h('p', { class: 'empty' }, 'Empty. Add the current colour.'))),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { state.colors.palettes.push({ id: RU.uid('p'), name: 'Palette ' + (state.colors.palettes.length + 1), colors: [] }); saveColors(); panel.render(); } }, '+ New palette'),
      ]),
      acc(T, 'contrast', 'Contrast check', [
        field('Text', colorInput(colorUi.fg, (v) => { if (v) { colorUi.fg = v; panel.render(); } })),
        field('Background', colorInput(colorUi.bg, (v) => { if (v) { colorUi.bg = v; panel.render(); } })),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { colorUi.fg = colorUi.current; panel.render(); } }, 'Current as text'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { colorUi.bg = colorUi.current; panel.render(); } }, 'Current as background'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { [colorUi.fg, colorUi.bg] = [colorUi.bg, colorUi.fg]; panel.render(); } }, 'Swap')),
        h('div', { class: 'contrast-sample', style: 'color:' + colorUi.fg + ';background:' + colorUi.bg },
          h('div', { class: 'lg' }, 'Large text sample'), h('div', null, 'Body text sample for learners.')),
        ratio ? h('div', null,
          h('div', { class: 'ratio' }, ratio.toFixed(2) + ' : 1'),
          h('div', { class: 'grades' },
            badge(g.normalAA, 'AA body text'), badge(g.normalAAA, 'AAA body text'),
            badge(g.largeAA, 'AA large text'), badge(g.largeAAA, 'AAA large text'),
            badge(g.uiAA, 'AA icons and controls'))) : null,
      ]),
    ];
  }

  // ================================================================ Rise editor integration
  /*
   * Rise's editor, as captured from a real Rise page (Nov 2026):
   *  - the Block library is a list in #portal: #blocks-sidebar .block-wizard__list,
   *    each entry li.block-wizard__item > button.block-wizard__link
   *  - each lesson ends with a quick-add row: .block-shortcut__block[aria-label="Text"]
   *  - text blocks are TipTap/ProseMirror editors inside .blocks-renderer__item
   * RiseUp only ever adds one entry to the library list and types into new
   * text blocks through Rise's own editing. It never changes Rise's elements.
   */
  const RISE_UI = {
    libraryList: '#blocks-sidebar .block-wizard__list',
    library: '#blocks-sidebar',
    textShortcut: '.block-shortcut__block[aria-label="Text"]',
    editors: '.blocks-renderer__item [contenteditable="true"]',
    blockItems: '.blocks-renderer__item',
  };
  const LIB_ITEM_CLASS = 'riseup-lib-item';
  let libAdds = [];
  let libStopped = false;

  /** Put "RiseUp blocks" at the top of Rise's Block library whenever it's open. */
  function ensureLibraryEntry() {
    if (!IS_TOP || libStopped || !state.settings.enabled) return;
    const list = document.querySelector(RISE_UI.libraryList);
    if (!list || list.querySelector('.' + LIB_ITEM_CLASS)) return;
    // Safety brake: if Rise keeps removing the entry, stop adding it.
    const now = Date.now();
    libAdds = libAdds.filter((t) => now - t < 10000);
    libAdds.push(now);
    if (libAdds.length > 15) { libStopped = true; return; }
    const icon = document.createElement('div');
    icon.className = 'block-wizard__icon';
    icon.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><defs><linearGradient id="riseup-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#f04f4d"/><stop offset="1" stop-color="#ffa34a"/></linearGradient></defs><rect width="20" height="20" rx="5" fill="url(#riseup-g)"/><path d="M5.5 11.5 10 7l4.5 4.5M7 14.5h6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'block-wizard__link';
    btn.append(icon, document.createTextNode('RiseUp blocks'));
    btn.addEventListener('click', () => { insertTarget = 'library'; if (panel.openLibraryPane) panel.openLibraryPane(btn); else if (panel.openGallery) panel.openGallery(); });
    const li = document.createElement('li');
    li.className = 'block-wizard__item ' + LIB_ITEM_CLASS;
    li.setAttribute('role', 'listitem');
    li.setAttribute('data-riseup-ignore', '');
    li.appendChild(btn);
    list.insertBefore(li, list.firstChild);
  }

  /**
   * RiseUp blocks inside Rise's own categories: when a category such as Divider is
   * open, its options show in #portal .secondary-sidebar as a list of picture cards
   * (.blocks-group__list > li.blocks-group__item > button.blocks-group__link with
   * span.blocks-group__label and img.blocks-group__img). RiseUp adds its matching
   * blocks to the top of that list (or the end), marked RiseUp. It only adds; if Rise's menu
   * isn't found nothing happens, and the RiseUp blocks entry stays as the fallback.
   */
  const CAT_ITEM_CLASS = 'riseup-cat-item';
  let catAdds = [];
  let catStopped = false;
  function ensureCategoryItems() {
    if (!IS_TOP || catStopped || !state.settings.enabled || state.settings.inCategories === false || !RU.CATEGORY_BLOCKS) return;
    const active = document.querySelector(RISE_UI.library + ' .block-wizard__link--active');
    const list = document.querySelector('.secondary-sidebar--open .blocks-group:not(.blocks-group--leave) .blocks-group__list');
    if (!active || !list) return;
    const cat = active.textContent.replace(/\s+/g, ' ').trim();
    const offered = RU.enabledBlocks(RU.TYPES).map(([t]) => t);
    const types = (RU.CATEGORY_BLOCKS[cat] || []).filter((t) => offered.includes(t));
    const mine = list.querySelectorAll('.' + CAT_ITEM_CLASS);
    if (mine.length && mine[0].getAttribute('data-riseup-cat') === cat) return;
    mine.forEach((el) => el.remove());
    if (!types.length) return;
    // Safety brake: if Rise keeps removing them, stop adding them.
    const now = Date.now();
    catAdds = catAdds.filter((t) => now - t < 10000);
    catAdds.push(now);
    if (catAdds.length > 15) { catStopped = true; return; }
    const frag = document.createDocumentFragment();
    for (const type of types) {
      const def = RU.TYPES[type];
      const badge = document.createElement('span');
      badge.textContent = 'RiseUp';
      badge.style.cssText = 'display:inline-block;margin-left:8px;padding:2px 7px;border-radius:999px;background:linear-gradient(45deg,#f04f4d,#ffa34a);color:#fff;font:700 10px/1.4 Poppins,system-ui,sans-serif;letter-spacing:.02em;vertical-align:2px';
      const label = document.createElement('span');
      label.className = 'blocks-group__label';
      label.append(document.createTextNode(def.label), badge);
      const img = document.createElement('img');
      img.className = 'blocks-group__img';
      img.alt = '';
      img.draggable = false;
      img.src = chrome.runtime.getURL(RU.categoryImage(type));
      img.style.cssText = 'width:270px;max-width:100%;height:auto;aspect-ratio:3/2';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'blocks-group__link';
      btn.setAttribute('aria-label', def.label + ' (RiseUp block)');
      btn.append(label, img);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        insertTarget = 'library';
        if (panel.pickFromLibrary) panel.pickFromLibrary(type);
      });
      const li = document.createElement('li');
      li.className = 'blocks-group__item ' + CAT_ITEM_CLASS;
      li.setAttribute('role', 'listitem');
      li.setAttribute('data-riseup-ignore', '');
      li.setAttribute('data-riseup-cat', cat);
      li.setAttribute('data-riseup-type', type);
      li.appendChild(btn);
      frag.appendChild(li);
    }
    // At the top of Rise's list (default) or after Rise's own blocks.
    if (state.settings.catPosition === 'bottom') list.appendChild(frag);
    else list.insertBefore(frag, list.firstChild);
  }

  /** An orange dot beside each Rise category that has RiseUp blocks in it. */
  const CAT_DOT_CLASS = 'riseup-cat-dot';
  let dotAdds = [];
  let dotStopped = false;
  function ensureCategoryDots() {
    const off = !IS_TOP || !state.settings.enabled || state.settings.inCategories === false || !RU.CATEGORY_BLOCKS;
    if (off) { document.querySelectorAll('.' + CAT_DOT_CLASS).forEach((d) => d.remove()); return; }
    if (dotStopped) return;
    const list = document.querySelector(RISE_UI.libraryList);
    if (!list) return;
    const offered = RU.enabledBlocks(RU.TYPES).map(([t]) => t);
    for (const btn of list.querySelectorAll(':scope > li > .block-wizard__link')) {
      if (btn.closest('.' + LIB_ITEM_CLASS)) continue;
      const cat = btn.textContent.replace(/\s+/g, ' ').trim();
      const has = (RU.CATEGORY_BLOCKS[cat] || []).some((t) => offered.includes(t));
      const dot = btn.querySelector('.' + CAT_DOT_CLASS);
      if (!has) { if (dot) dot.remove(); continue; }
      if (dot) continue;
      const now = Date.now();
      dotAdds = dotAdds.filter((t) => now - t < 10000);
      dotAdds.push(now);
      if (dotAdds.length > 40) { dotStopped = true; return; } // Rise keeps removing them: stop
      const d = document.createElement('span');
      d.className = CAT_DOT_CLASS;
      d.setAttribute('data-riseup-ignore', '');
      d.setAttribute('aria-hidden', 'true');
      d.title = 'Has RiseUp blocks';
      d.style.cssText = 'display:inline-block;flex:none;width:7px;height:7px;margin-left:8px;border-radius:50%;background:#f57c1f;vertical-align:middle;pointer-events:none';
      btn.appendChild(d);
    }
  }

  /** Rise's "Paragraph" choice once the library's Text category is open (any clickable element labelled Paragraph). */
  // Places where "Paragraph" means something else: the lesson itself (each text block's
  // style menu says "Paragraph") and RiseUp's own layers.
  const NOT_LIBRARY = '.lesson-blocks__canvas, .blocks-renderer__item, .block-controls, .preview-dropdown, [data-riseup-ignore], riseup-panel';
  const CLICKABLE = 'button, a, [role="button"], [role="menuitem"], [role="option"], [role="listitem"], li, [tabindex]';
  const isPara = (t) => /^paragraph$/i.test((t || '').replace(/\s+/g, ' ').trim());
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const paraLabelled = (el) => isPara(el.getAttribute('aria-label')) || isPara(el.getAttribute('alt')) || isPara(el.getAttribute('title')) ||
    (!el.children.length && isPara(el.textContent)) || (el.children.length && isPara(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ')));

  /**
   * Rise's "Paragraph" choice once the library's Text category is open: any
   * visible clickable thing labelled Paragraph, outside the lesson itself.
   */
  function paragraphOption() {
    for (const el of document.querySelectorAll(CLICKABLE + ', span, div, p, h3, h4, h5, img, figcaption, label')) {
      if (el.closest(NOT_LIBRARY) || !paraLabelled(el) || !shown(el)) continue;
      return el.closest(CLICKABLE) || el;
    }
    return null;
  }

  /** For the report: every element outside the lesson that mentions "paragraph", with its ancestors. */
  function paragraphCandidates() {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (out.length >= 12 || el.closest(NOT_LIBRARY) || /^(script|style|svg|path)$/i.test(el.tagName)) continue;
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ');
      const hit = [own, el.getAttribute('aria-label'), el.getAttribute('alt'), el.getAttribute('title')].some((t) => /paragraph/i.test(t || ''));
      if (!hit) continue;
      const chain = [];
      for (let p = el; p && p !== document.body && chain.length < 7; p = p.parentElement) chain.unshift(describe(p));
      out.push((shown(el) ? '[shown] ' : '[hidden] ') + chain.join(' > ') + ' "' + own.trim().slice(0, 40) + '"');
    }
    return out.length ? '\n' + out.join('\n') : 'none';
  }

  let insertTarget = 'end'; // 'library' when RiseUp was opened from the Block library
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(60); }
    return null;
  }

  /**
   * Add a Rise text block and type a RiseUp code into it, through Rise's own
   * editing so Rise saves it. Returns where it went, or '' if it couldn't.
   */
  async function insertIntoLesson(marker) {
    const log = [];
    insertLog = { at: new Date().toISOString(), version: chrome.runtime.getManifest().version, steps: log };
    const note = (s) => log.push(Math.round(performance.now()) + 'ms ' + s);
    const blockItems = () => Array.from(document.querySelectorAll(RISE_UI.blockItems));
    const idOf = (el) => el.getAttribute('data-block-id') || el.id || '';
    const beforeIds = new Set(blockItems().map(idOf));
    const beforeEds = new Set(document.querySelectorAll(RISE_UI.editors));
    const newBlock = () => blockItems().find((el) => idOf(el) && !beforeIds.has(idOf(el)));
    const freshEditor = () => Array.from(document.querySelectorAll(RISE_UI.editors)).find((e) => !beforeEds.has(e) && !e.closest('[data-riseup-ignore]'));
    const added = () => newBlock() || freshEditor();
    note('start: ' + beforeIds.size + ' blocks, ' + beforeEds.size + ' editors, target ' + insertTarget);

    // Click like a person: a plain click first, then the full pointer sequence if nothing happened.
    async function press(el, label, until, ms) {
      if (!el) { note(label + ': not found'); return null; }
      note(label + ': ' + describe(el));
      el.click();
      let got = await waitFor(until, ms);
      if (got) return got;
      const r = el.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ pointerType: 'mouse', isPrimary: true }, o)));
      el.dispatchEvent(new MouseEvent('mousedown', o));
      el.dispatchEvent(new PointerEvent('pointerup', Object.assign({ pointerType: 'mouse', isPrimary: true }, o, { buttons: 0 })));
      el.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, o, { buttons: 0 })));
      note(label + ': pressed again with pointer events');
      got = await waitFor(until, ms);
      if (!got) note(label + ': nothing happened');
      return got;
    }

    let where = '';
    // 1. Where the library was opened: its Text entry, then a plain paragraph if it offers a choice.
    const lib = insertTarget === 'library' && document.querySelector(RISE_UI.libraryList);
    if (lib) {
      const textLink = Array.from(lib.querySelectorAll('.block-wizard__link')).find((b) => b.textContent.trim() === 'Text' && !b.closest('.' + LIB_ITEM_CLASS));
      // Text may already be the open category (Rise remembers it); clicking it again would do nothing or close it.
      let next = paragraphOption();
      if (next) note('Text options already open');
      else next = await press(textLink, 'library Text', () => added() || paragraphOption(), 2000);
      if (next && !added()) {
        note('library options: ' + sidebarOutline());
        await press(paragraphOption(), 'Paragraph option', added, 3000);
      }
      if (!added()) note('library after Text: ' + sidebarOutline() + '\nParagraph candidates: ' + paragraphCandidates());
      if (added()) where = 'here';
    } else note('library not open');
    // 2. Otherwise the end of the lesson, with the quick-add Text button.
    if (!where) {
      const shortcut = () => { const all = Array.from(document.querySelectorAll(RISE_UI.textShortcut)); return all[all.length - 1]; };
      // Rise only draws the row at the end of the lesson when it's in view, and maybe not while the library is open.
      if (!shortcut()) {
        const items = blockItems();
        if (items.length) items[items.length - 1].scrollIntoView({ block: 'end' });
        const canvas = document.querySelector('.lesson-blocks__canvas');
        for (let p = canvas && canvas.parentElement; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) p.scrollTop = p.scrollHeight;
        document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight;
        if (await waitFor(shortcut, 1500)) note('quick-add row appeared after scrolling to the end');
      }
      if (!shortcut()) {
        const close = document.querySelector(RISE_UI.library + ' .blocks-sidebar__close');
        if (close) { close.click(); note('closed the library'); if (await waitFor(shortcut, 2000)) note('quick-add row appeared after closing the library'); }
      }
      note('quick-add Text buttons: ' + document.querySelectorAll(RISE_UI.textShortcut).length);
      if (await press(shortcut(), 'quick-add Text', added, 3000)) where = 'end';
      if (!where) note('end of lesson: ' + Array.from(document.querySelectorAll('.block-shortcut, .block-shortcut__block, .block-create__button')).slice(-14).map(describe).join(' '));
    }
    if (!where) { note('no new block appeared'); return ''; }

    // 3. Find the new block's text editor; Rise may only switch editing on once the block is in view and active.
    const blk = newBlock();
    note('new block: ' + (blk ? describe(blk) : 'none (new editor only)'));
    const editorIn = () => (blk ? Array.from(blk.querySelectorAll('[contenteditable="true"]'))[0] : freshEditor());
    if (blk) blk.scrollIntoView({ block: 'center' });
    let ed = await waitFor(editorIn, 2500);
    if (!ed && blk) {
      const target = blk.querySelector('.block-text__container, .tiptap-editor, .ProseMirror, .block__content') || blk;
      ed = await press(target, 'activate new block', editorIn, 2500);
    }
    if (!ed) { note('new block has no editable text'); return ''; }
    note('editor: ' + describe(ed));
    ed.focus();
    const sel = document.getSelection();
    const range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, marker);
    await sleep(150);
    if (!ed.textContent.includes(marker)) {
      note('typing with insertText did not stick; trying a paste');
      const dt = new DataTransfer();
      dt.setData('text/plain', marker);
      range.selectNodeContents(ed);
      sel.removeAllRanges();
      sel.addRange(range);
      ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      await sleep(200);
    }
    if (!ed.textContent.includes(marker)) { note('text in the block is still: ' + JSON.stringify(ed.textContent.slice(0, 80))); return ''; }
    note('done: ' + where);
    ed.blur();
    // Rise leaves its library open after a block is added this way; close it so the new block is in view.
    const side = document.querySelector(RISE_UI.library);
    const closeBtn = side && side.querySelector('.blocks-sidebar__close');
    if (closeBtn && side.getClientRects().length) {
      closeBtn.click();
      note('closed the library');
      await waitFor(() => !document.querySelector(RISE_UI.library) || !document.querySelector(RISE_UI.library).getClientRects().length, 1500);
    }
    (blk || ed).scrollIntoView({ block: 'center', behavior: 'smooth' });
    insertTarget = 'end';
    return where;
  }

  let insertLog = null;
  /** A short description of an element, for the diagnostic report (Rise's own UI only). */
  function describe(el) {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 4).join('.') : '';
    const aria = el.getAttribute('aria-label');
    return '<' + el.tagName.toLowerCase() + (cls ? '.' + cls : '') + (aria ? ' aria-label="' + aria + '"' : '') + (el.hasAttribute('data-block-id') ? ' data-block-id' : '') + '>';
  }
  /** Outline of the Block library's elements and labels, for the diagnostic report. */
  function sidebarOutline() {
    const side = document.querySelector('#portal') || document.querySelector(RISE_UI.library);
    if (!side) return 'library closed';
    const out = [];
    const walk = (el, depth) => {
      if (out.length > 220 || el.closest('.' + LIB_ITEM_CLASS)) return;
      if (el.matches('.block-wizard__list')) { out.push('  '.repeat(Math.min(depth, 12)) + describe(el) + ' (category list, ' + el.children.length + ' items)'); return; }
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join(' ').slice(0, 40);
      out.push('  '.repeat(Math.min(depth, 12)) + describe(el) + (own ? ' "' + own + '"' : ''));
      for (const c of el.children) if (!/^(svg|path|style|script)$/i.test(c.tagName)) walk(c, depth + 1);
    };
    walk(side, 0);
    return '\n' + out.join('\n');
  }

  // ================================================================ library details
  /**
   * "Copy Rise menu details": watches Rise's Block library for a short while and
   * records how its menus are built (element names, classes, roles and labels of
   * Rise's own menu only, never lesson content), so RiseUp blocks can later be
   * placed inside Rise's own categories. It only reads; it changes nothing.
   */
  const LIB_WATCH_MS = 30000;
  // safe: for lesson blocks, leave out the author's words (text editors, image alt text, plain text):
  // only Rise's controls (buttons, menus, labels) keep their text.
  function libraryOutline(root, budget, safe) {
    const side = root || document.querySelector(RISE_UI.library);
    if (!side) return null;
    const max = budget || 700;
    const lines = [];
    const attrs = (el) => {
      const a = [];
      for (const n of ['role', 'aria-label', 'aria-selected', 'aria-expanded', 'aria-current', 'alt', 'title', 'type']) {
        if (safe && n === 'alt') continue;
        const v = el.getAttribute(n);
        if (v !== null && v !== '') a.push(n + '="' + v.slice(0, 40) + '"');
      }
      const data = Array.from(el.attributes).filter((x) => x.name.startsWith('data-') && x.name !== 'data-riseup-ignore').map((x) => x.name + (x.value && x.value.length < 30 ? '="' + x.value + '"' : ''));
      return a.concat(data.slice(0, 4)).join(' ');
    };
    const walk = (el, depth) => {
      if (lines.length >= max || el.closest('.' + LIB_ITEM_CLASS) || el.closest('riseup-panel') || el.closest('[data-riseup-ignore]')) return;
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 5).join('.') : '';
      const control = !safe || el.closest('button, [role="button"], [role="menuitem"], [role="tab"], [role="option"], label, [role="tooltip"]');
      const own = control ? Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join(' ').replace(/\s+/g, ' ').slice(0, 50) : '';
      const r = el.getBoundingClientRect();
      const size = r.width || r.height ? ' ' + Math.round(r.width) + 'x' + Math.round(r.height) : ' hidden';
      const at = attrs(el);
      lines.push('  '.repeat(Math.min(depth, 20)) + el.tagName.toLowerCase() + (cls ? '.' + cls : '') + (at ? ' [' + at + ']' : '') + size + (own ? ' "' + own + '"' : ''));
      if (/^svg$/i.test(el.tagName)) return;
      if (safe && el.isContentEditable) { lines.push('  '.repeat(Math.min(depth + 1, 20)) + '(text editor: its content is left out)'); return; }
      for (const c of el.children) if (!/^(path|g|style|script|defs|use|circle|rect|line|polyline|polygon|clipPath|linearGradient|stop|mask)$/i.test(c.tagName)) walk(c, depth + 1);
    };
    walk(side, 0);
    if (lines.length >= max) lines.push('(cut short)');
    return lines.join('\n');
  }

  let libWatch = null;
  /** The lesson blocks that hold RiseUp blocks, outlined without their content. */
  function riseupBlocksOutline() {
    const items = Array.from(document.querySelectorAll(RISE_UI.blockItems)).filter((b) => /\[\[\s*RiseUp\s*:/i.test(b.textContent || ''));
    if (!items.length) return null;
    const path = (el) => { const out = []; for (let e = el.parentElement; e && e !== document.body && out.length < 8; e = e.parentElement) out.unshift(describe(e)); return out.join(' > ') || 'body'; };
    return items.slice(0, 2).map((b, i) => 'RiseUp block ' + (i + 1) + ' of ' + items.length + ' sits in: ' + path(b) +
      (b.previousElementSibling ? '\n(block before it: ' + describe(b.previousElementSibling) + ')' : '') + '\n' + libraryOutline(b, 350, true)).join('\n\n');
  }

  function watchLibrary(mode) {
    if (libWatch) return;
    const blocks = mode === 'block';
    const shots = [];
    let last = '';
    // Things Rise adds to the page while recording (a category's options open
    // beside the library, not inside it), outside the lesson and RiseUp.
    const added = new Set();
    const LESSON = '.lesson-blocks__canvas, .blocks-renderer__item, riseup-panel, [data-riseup-ignore]';
    const path = (el) => { const out = []; for (let e = el.parentElement; e && e !== document.body && out.length < 8; e = e.parentElement) out.unshift(describe(e)); return out.join(' > ') || 'body'; };
    const extras = () => {
      const side = document.querySelector(RISE_UI.library);
      const roots = Array.from(added).filter((e) => e.isConnected && !(side && side.contains(e)) && !e.closest(LESSON) && e.getClientRects().length &&
        !Array.from(added).some((o) => o !== e && o.isConnected && o.contains(e)));
      roots.sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return rb.width * rb.height - ra.width * ra.height; });
      const portal = document.querySelector('#portal');
      const parts = [];
      if (side && !blocks) parts.push('Library sits in: ' + path(side));
      if (portal && !blocks) for (const c of portal.children) if (!c.contains(side)) parts.push('Also in #portal:\n' + libraryOutline(c, 250));
      for (const r of roots.slice(0, 3)) parts.push('Appeared at: ' + path(r) + '\n' + libraryOutline(r, 300, blocks));
      return parts.join('\n\n');
    };
    const take = () => {
      const base = blocks ? riseupBlocksOutline() : libraryOutline();
      const o = base ? base + '\n\n--- ' + (blocks ? 'elsewhere on the page' : 'outside the library') + '\n' + (extras() || '(nothing new)') : null;
      if (!o || o === last) return;
      last = o;
      const sel = document.querySelector(RISE_UI.library + ' [aria-selected="true"], ' + RISE_UI.library + ' [aria-current="true"], ' + RISE_UI.library + ' .is-active, ' + RISE_UI.library + ' .active');
      shots.push({ at: ((Date.now() - started) / 1000).toFixed(1) + 's', selected: sel ? (sel.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) : '', outline: o });
      if (shots.length > 6) shots.splice(1, 1); // keep the first view and the latest ones
    };
    const started = Date.now();
    let timer = 0;
    const obs = new MutationObserver((muts) => {
      for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1 && added.size < 400) added.add(n);
      clearTimeout(timer); timer = setTimeout(take, 400);
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'aria-expanded', 'aria-current'] });
    const tick = setInterval(() => {
      const left = Math.max(0, Math.ceil((LIB_WATCH_MS - (Date.now() - started)) / 1000));
      panel.toast((blocks ? 'Recording Rise\u2019s block controls for ' + left + 's. Hover over a RiseUp block in the lesson, then click Rise\u2019s own buttons on it (close anything that opens without changing it). ' : 'Recording Rise\u2019s menu for ' + left + 's. Open the Block library and click a category, such as Divider. ') + (shots.length ? shots.length + ' view' + (shots.length === 1 ? '' : 's') + ' recorded.' : 'Nothing recorded yet.'), '', [['Finish now', () => finish()]]);
    }, 1000);
    const stopAt = setTimeout(() => finish(), LIB_WATCH_MS);
    libWatch = { finish };
    take();
    function finish() {
      if (!libWatch) return;
      clearTimeout(timer); take();
      obs.disconnect(); clearInterval(tick); clearTimeout(stopAt);
      libWatch = null;
      if (!shots.length) {
        panel.toast(blocks ? 'No RiseUp block was found in this lesson, so nothing was recorded. Open a lesson with a RiseUp block and try again.' : 'Rise\u2019s Block library wasn\u2019t open, so nothing was recorded. Try again and open the library (the + between blocks) while it records.', 'error', [['Try again', () => watchLibrary(mode)]], 12000);
        return;
      }
      const report = 'RiseUp ' + (blocks ? 'block controls' : 'menu') + ' report (RiseUp ' + chrome.runtime.getManifest().version + ', ' + new Date().toISOString().slice(0, 16) + ', window ' + innerWidth + 'x' + innerHeight + ')\n' +
        shots.map((s, i) => '\n=== View ' + (i + 1) + ' at ' + s.at + (s.selected ? ' (selected: ' + s.selected + ')' : '') + '\n' + s.outline).join('\n');
      panel.toast('Recorded ' + shots.length + ' view' + (shots.length === 1 ? '' : 's') + ' of Rise’s ' + (blocks ? 'block controls' : 'menu') + '. Copy the details and paste them into your message.', 'ok',
        [['Copy details', () => copyReport(report, blocks ? 'riseup-block-report.txt' : 'riseup-menu-report.txt')]]);
    }
  }
  async function copyReport(text, file) {
    try { await navigator.clipboard.writeText(text); panel.toast('Details copied. Paste them into your message.', 'ok', null, 8000); }
    catch (e) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      a.download = file;
      document.documentElement.appendChild(a); a.click(); a.remove();
      panel.toast('Copying was blocked, so the details were downloaded as ' + file + '.', 'ok', null, 10000);
    }
  }

  // ================================================================ Rise Code block page
  /** Build a self-contained page of a block for a Rise Code block; offer to copy or download it. */
  async function makeCodeBlock(comp) {
    panel.toast('Making the Code block page\u2026');
    try {
      const r = await chrome.runtime.sendMessage({ type: 'riseup:ownFiles', names: RU.CODE_BLOCK_FILES });
      if (!r || !r.ok) throw new Error((r && r.error) || 'RiseUp files could not be read');
      const theme = state.config.componentTheme || {};
      let accent = theme.accent || theme.courseAccent || '';
      try { if (!accent && RU.pickAccent) accent = RU.pickAccent(document) || ''; } catch (e) { /* default colour */ }
      const html = RU.buildCodeBlockHtml(comp, { css: '', accent, radius: theme.radius, bg: theme.bg }, r.files);
      const kb = Math.round(html.length / 1024);
      const download = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        a.download = 'index.html';
        document.documentElement.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      };
      const copy = async () => {
        try { await navigator.clipboard.writeText(html); panel.toast('Copied. In Rise, add a Code block and paste it in as its HTML.', 'ok', null, 10000); }
        catch (e) { download(); panel.toast('Copying was blocked, so it was downloaded as index.html.', 'ok', null, 10000); }
      };
      panel.toast('Code block page ready (' + kb + ' KB). Put it into a Rise Code block: paste it, or upload index.html.', 'ok', [['Copy HTML', copy], ['Download index.html', download]]);
    } catch (e) {
      panel.toast('The Code block page could not be made: ' + (e && e.message || e), 'error', null, 12000);
    }
  }

  // ================================================================ request recorder controls
  const NETLOG_MS = 10 * 60 * 1000;
  let netlogTick = 0;
  /** Start recording (see netlog-page.js) and show a countdown with a Stop button. */
  async function startNetlog() {
    await store.set({ 'riseup:netlog': [], 'riseup:netlog:until': Date.now() + NETLOG_MS });
    if (panel.closePanel) panel.closePanel();
    showNetlogCountdown();
  }
  async function showNetlogCountdown() {
    clearInterval(netlogTick);
    const tick = async () => {
      let r;
      try { r = await store.get(['riseup:netlog', 'riseup:netlog:until']); } catch (e) { clearInterval(netlogTick); return; }
      const left = (r['riseup:netlog:until'] || 0) - Date.now();
      if (left <= 0) { clearInterval(netlogTick); panel.toast('Recording finished. Copy the details and paste them into your message.', 'ok', [['Copy details', () => stopNetlog()]]); return; }
      const m = Math.floor(left / 60000);
      const sec = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
      const n = (r['riseup:netlog'] || []).filter((e) => /articulate\.com\//.test(e.url)).length;
      const msg = 'Recording Articulate requests: ' + m + ':' + sec + ' left, ' + n + ' noted. Export the course (Publish \u203a Download \u203a Web), then upload a short video in Review 360 (refresh that tab first).';
      if (!panel.toastUpdate('netlog', msg)) { panel.toast(msg, 'ok', [['Stop and copy', () => stopNetlog()]]); panel.toastMark('netlog'); }
    };
    await tick();
    netlogTick = setInterval(tick, 1000);
  }
  async function stopNetlog() {
    clearInterval(netlogTick);
    const r = await store.get(['riseup:netlog', 'riseup:netlog:until']);
    let list = r['riseup:netlog'] || [];
    await store.set({ 'riseup:netlog:until': 0 });
    if (!list.length) { panel.toast('Nothing was recorded. Start recording, refresh the Rise and Review 360 tabs, then export and upload.', 'error', null, 12000); return; }
    // Only Articulate's own addresses: analytics and advertising requests are left out.
    const all = list.length;
    list = list.filter((e) => /^https:\/\/([\w-]+\.)*articulate\.com\//.test(e.url) || /amazonaws\.com|cloudfront\.net|articulate[\w-]*\.(net|io)/.test(e.url));
    if (!list.length) { panel.toast('Only analytics requests were recorded, nothing from Articulate. Try again: export, then upload in Review 360.', 'error', null, 12000); return; }
    const t0 = list[0].at;
    // Requests that repeat exactly (Rise checks in regularly) are listed once, with a count.
    const seen = new Map();
    const uniq = [];
    for (const e of list) {
      const k = JSON.stringify([e.method, e.url, e.body, e.response]);
      if (seen.has(k)) { seen.get(k).times++; continue; }
      const u = Object.assign({ times: 1 }, e);
      seen.set(k, u); uniq.push(u);
    }
    const text = 'RiseUp request report (RiseUp ' + chrome.runtime.getManifest().version + ', ' + list.length + ' Articulate requests of ' + all + ', ' + uniq.length + ' different)\n' +
      uniq.map((e, i) => '\n#' + (i + 1) + ' +' + ((e.at - t0) / 1000).toFixed(1) + 's ' + e.method + ' ' + e.url + (e.times > 1 ? '  ×' + e.times : '') + '  (on ' + e.page + ', ' + e.via + ')' +
        (e.headers && e.headers.length ? '\n  headers: ' + e.headers.join(', ') : '') +
        (e.body ? '\n  sends: ' + JSON.stringify(e.body) : '') +
        (e.response ? '\n  gets: ' + JSON.stringify(e.response) : '')).join('\n');
    copyReport(text, 'riseup-request-report.txt');
  }

  // ================================================================ backup
  /** Download every course's RiseUp settings and blocks as one file. */
  async function backupAll() {
    const all = await store.get(null);
    const courses = {};
    for (const [k, v] of Object.entries(all)) if (k.startsWith(RU.COURSE_KEY_PREFIX)) courses[k.slice(RU.COURSE_KEY_PREFIX.length)] = v;
    const file = { riseup: RU.CONFIG_VERSION, kind: 'backup', savedAt: new Date().toISOString(), courses, colors: all[RU.COLORS_KEY] || null };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
    a.download = 'riseup-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    state.lastBackup = Date.now();
    store.set({ 'riseup:lastBackup': state.lastBackup });
    panel.status('Backup downloaded. Keep it somewhere safe; restore it from Publish & tools.', 'ok');
    panel.render();
  }

  function backupDue() {
    const hasWork = state.config.components.length || state.config.textRules.length;
    return hasWork && (!state.lastBackup || Date.now() - state.lastBackup > 3 * 24 * 3600 * 1000);
  }

  // ================================================================ shell
  function openTools() {
    chrome.runtime.sendMessage({ type: 'riseup:openTools', courseId: state.courseId });
  }

  async function loadUiFont() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'riseup:uiFonts' });
      if (!res || !res.ok) return;
      for (const f of res.faces) {
        const face = new FontFace('RiseUp Poppins', RU.fromBase64(f.data), { weight: f.weight });
        await face.load();
        document.fonts.add(face);
      }
    } catch (e) { /* falls back to system fonts */ }
  }

  function buildPanel() {
    const host = document.createElement('riseup-panel');
    host.setAttribute('data-riseup-ignore', '');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = RU.PANEL_CSS;
    const previewStyle = document.createElement('style'); // block and text-style CSS for previews in the panel
    const wrap = h('div', { class: 'ru' });
    const chipLayer = h('div', { class: 'ru' });
    const libLayer = h('div', { class: 'lib', hidden: true, role: 'dialog', 'aria-label': 'RiseUp blocks' });
    const viewLayer = h('div', { class: 'ru views' });
    const toastLayer = h('div', { class: 'ru toasts', role: 'status', 'aria-live': 'polite' });
    shadow.append(style, previewStyle, viewLayer, chipLayer, libLayer, toastLayer, wrap);
    let toastTimer = 0;
    /** A small message at the bottom of the screen, with optional buttons. */
    panel.toast = (text, kind, actions, ms) => {
      clearTimeout(toastTimer);
      if (!text) { toastLayer.replaceChildren(); return; }
      toastLayer.replaceChildren(h('div', { class: 'toast ' + (kind || '') },
        h('span', { class: 'mark' }, svg('up')), h('span', { class: 'toast-text' }, text),
        (actions || []).map(([label, fn]) => h('button', { class: 'toast-btn', type: 'button', onclick: fn }, label)),
        h('button', { class: 'toast-x', type: 'button', 'aria-label': 'Dismiss', onclick: () => panel.toast('') }, '\u00d7')));
      if (ms) toastTimer = setTimeout(() => panel.toast(''), ms);
    };
    /** Change the text of the message on screen without redrawing it; false if there's none with that marker. */
    panel.toastUpdate = (marker, text) => {
      const t = toastLayer.querySelector('.toast[data-marker="' + marker + '"] .toast-text');
      if (!t) return false;
      t.textContent = text;
      return true;
    };
    panel.toastMark = (marker) => { const t = toastLayer.querySelector('.toast'); if (t) t.setAttribute('data-marker', marker); };
    document.documentElement.appendChild(host);
    panel.host = host;

    // Previews use the course's Rise theme colour unless an accent is set, like the runtime does.
    function courseAccent() {
      const found = RU.pickAccent(document);
      // Remember the colour seen while editing, so Preview and the published course use it too.
      const theme = state.config.componentTheme;
      if (found && IS_TOP && isEditorPage() && theme.courseAccent !== found) { theme.courseAccent = found; saveConfig({ silent: true }); }
      return found || theme.courseAccent || '';
    }
    panel.refreshPreviewCss = () => {
      RU._livesLook = Object.assign({}, state.config.lives); // collectables show the course's choice
      const theme = Object.assign({}, state.config.componentTheme);
      if (!theme.accent && theme.matchCourse !== false) theme.accent = courseAccent();
      previewStyle.textContent = RU.COMPONENT_CSS + '\n' + RU.themeCss(theme) +
        '\n' + state.config.textStyles.map(RU.textStyleCss).join('\n');
    };
    panel.refreshPreviewCss();

    let open = false;
    let tab = 'styles';
    let statusMsg = { text: '', kind: '' };
    const TABS = [['styles', 'Styles', stylesTab], ['text', 'Text', textTab], ['blocks', 'Blocks', blocksTab], ['find', 'Find', findTab], ['colors', 'Colours', colorsTab]];

    panel.closePanel = () => { open = false; panel.render(); };

    panel.status = (text, kind) => {
      statusMsg = { text, kind: kind || '' };
      const el = shadow.querySelector('.status');
      if (el) { el.textContent = text; el.className = 'status ' + statusMsg.kind; }
    };

    panel.openGallery = () => {
      open = true; tab = 'blocks'; editingId = null;
      panel.render();
    };

    // ---------- Edit sidebar: edits a RiseUp block the way Rise edits its own blocks
    /*
     * A white sidebar slides in from the left with the block's fields. Every
     * change shows on the block in the lesson straight away. It replaces the
     * dark RiseUp panel for editing blocks.
     */
    const drawerLayer = h('div', { class: 'ru drawer-host' });
    shadow.insertBefore(drawerLayer, wrap);
    let drawerId = null;
    let drawerTimer = 0;
    const refreshLessonSoon = () => { clearTimeout(drawerTimer); drawerTimer = setTimeout(applyMarks, 120); };

    function renderDrawer() {
      const comp = drawerId && component(drawerId);
      document.removeEventListener('keydown', onDrawerKey, true);
      if (!comp || !RU.TYPES[comp.type]) { drawerId = null; drawerLayer.replaceChildren(); markEditing(null); return; }
      const def = RU.TYPES[comp.type];
      const old = drawerLayer.querySelector('.drawer-body');
      const scrollTop = old ? old.scrollTop : 0;
      const fresh = !drawerLayer.querySelector('.drawer[data-id="' + comp.id + '"]');
      const changed = () => { saveConfig({ silent: true }); refreshLessonSoon(); };
      const body = h('div', { class: 'drawer-body' },
        h('section', { class: 'drawer-section' },
          h('h3', null, 'Content'),
          field('Block name', h('input', { type: 'text', value: comp.name || '', placeholder: def.label, oninput: (e) => { comp.name = e.target.value; saveConfig({ silent: true }); refreshLessonSoon(); } }), 'stack'),
          formFields(def.fields, comp.data, changed)),
        h('section', { class: 'drawer-section' },
          h('h3', null, 'Style'),
          backgroundSection(comp, changed)));
      const aside = h('aside', { class: 'drawer' + (fresh ? ' drawer-in' : ''), 'data-id': comp.id, role: 'dialog', 'aria-label': 'Edit ' + (comp.name || def.label) },
        h('header', { class: 'drawer-head' },
          h('div', { class: 'drawer-titles' }, h('span', { class: 'drawer-kind' }, def.label), h('h2', null, comp.name || def.label)),
          h('button', { class: 'drawer-x', type: 'button', 'aria-label': 'Close', title: 'Close', onclick: closeDrawer }, svg('close'))),
        body,
        h('footer', { class: 'drawer-foot' },
          h('button', { class: 'drawer-delete', type: 'button', onclick: () => {
            if (!confirm('Delete “' + (comp.name || def.label) + '” from RiseUp? Then delete its block in Rise too (the block’s menu → Delete).')) return;
            state.config.components = state.config.components.filter((c) => c !== comp);
            saveConfig({ now: true }); closeDrawer(); applyMarks(); panel.render();
          } }, svg('trash'), 'Delete'),
          h('button', { class: 'drawer-code', type: 'button', title: 'Make a page of this block for a Rise Code block, so Rise publishes it everywhere (Review 360 too)', onclick: () => makeCodeBlock(comp) }, 'Code block'),
          h('button', { class: 'drawer-done', type: 'button', onclick: closeDrawer }, 'Done')));
      drawerLayer.replaceChildren(aside);
      body.scrollTop = scrollTop;
      document.addEventListener('keydown', onDrawerKey, true);
      markEditing(comp.id);
    }
    function onDrawerKey(e) {
      if (e.key !== 'Escape' || !drawerId) return;
      const t = e.composedPath && e.composedPath()[0];
      if (t && /^(TEXTAREA|INPUT|SELECT)$/.test(t.tagName)) { e.stopPropagation(); t.blur(); return; } // first Esc leaves the field
      e.stopPropagation(); closeDrawer();
    }
    function closeDrawer() {
      drawerId = null;
      clearTimeout(drawerTimer);
      document.removeEventListener('keydown', onDrawerKey, true);
      const d = drawerLayer.querySelector('.drawer');
      markEditing(null);
      if (!d) return;
      d.classList.add('drawer-out');
      setTimeout(() => { if (!drawerId) drawerLayer.replaceChildren(); }, 180);
    }
    function markEditing(id) {
      viewLayer.querySelectorAll('.bv').forEach((el) => el.classList.toggle('bv-editing', el.getAttribute('data-riseup-view') === id));
    }
    panel.closeEditor = () => { if (drawerId) closeDrawer(); };
    panel.isEditing = (id) => drawerId === id;
    panel.renderDrawer = () => { if (drawerId) renderDrawer(); };

    panel.openBlock = (id) => {
      if (!component(id)) return;
      editingId = null;
      if (open) { open = false; panel.render(); }
      if (drawerId === id && drawerLayer.querySelector('.drawer')) return;
      drawerId = id;
      renderDrawer();
      const view = viewLayer.querySelector('.bv[data-riseup-view="' + id + '"]');
      const v = view && views.find((x) => x.el === view);
      if (v) {
        const r = v.ed.getBoundingClientRect();
        if (r.top < 60 || r.top > innerHeight - 120) v.ed.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };

    // ---------- RiseUp blocks inside Rise's Block library
    /*
     * Clicking "RiseUp blocks" in the library shows RiseUp's blocks in the
     * library's right-hand area, like Rise's own categories. It is a layer of
     * RiseUp's drawn over that area; Rise's library is left as it is.
     */
    const LIB_WIDTH = 300; // 260px pictures plus 20px either side
    let libOpen = false;
    let libEntry = null;
    let paneFrame = 0;
    let libQuery = '';
    let thumbObserver = null;

    function libRect() {
      const side = document.querySelector(RISE_UI.library);
      if (!side) return null;
      const s = side.getBoundingClientRect();
      if (!s.width || !s.height) return null;
      const listBox = side.querySelector('.block-wizard__list-container') || side.querySelector('.block-wizard__list');
      const l = listBox ? listBox.getBoundingClientRect() : null;
      // Inside the library when it has room beside its list (like Rise's own options);
      // otherwise sliding out from the library's edge.
      // The menu is just wide enough for its pictures (LIB_WIDTH).
      const listRight = l && l.width ? l.right : s.left + Math.min(260, s.width / 2);
      if (s.right - listRight >= LIB_WIDTH) return { left: listRight, top: s.top, width: LIB_WIDTH, height: s.height, inside: true };
      const width = Math.min(LIB_WIDTH, window.innerWidth);
      const left = s.right + width <= window.innerWidth ? s.right : Math.max(0, s.left - width);
      return { left, top: s.top, width, height: s.height, inside: false };
    }

    function placeLib() {
      paneFrame = 0;
      if (!libOpen) return;
      const r = libRect();
      if (!r || (libEntry && !libEntry.isConnected)) { closeLibraryPane(); return; }
      Object.assign(libLayer.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      libLayer.classList.toggle('lib-out', !r.inside);
      paneFrame = requestAnimationFrame(placeLib);
    }

    function thumbFor(type, box) {
      const stage = h('div', { class: 'lib-stage', inert: '', 'aria-hidden': 'true' });
      try {
        const node = RU.renderComponent(document, { id: 'thumb' + type.replace(/[^a-z]/g, ''), type, data: RU.TYPES[type].defaults() },
          { courseKey: 'riseup-thumb', static: true, bg: state.config.componentTheme.bg });
        if (node) stage.appendChild(node);
      } catch (e) { /* a block that can't draw here just shows its name */ }
      box.appendChild(stage);
      const fit = () => { const w = box.clientWidth; if (w) stage.style.transform = 'scale(' + (w / 760).toFixed(3) + ')'; };
      fit();
      requestAnimationFrame(fit);
    }

    function renderLib() {
      const q = libQuery.trim().toLowerCase();
      const offered = RU.enabledBlocks(RU.TYPES);
      const entries = offered.filter(([, d]) => !q || (d.label + ' ' + d.description).toLowerCase().includes(q));
      if (thumbObserver) thumbObserver.disconnect();
      const body = h('div', { class: 'lib-body' });
      thumbObserver = new IntersectionObserver((list) => {
        for (const e of list) {
          if (!e.isIntersecting || e.target.firstChild) continue;
          thumbFor(e.target.dataset.type, e.target);
          thumbObserver.unobserve(e.target);
        }
      }, { root: body, rootMargin: '300px 0px' });
      const card = ([type, def]) => {
        const pick = h('button', { class: 'lib-pick', type: 'button', onclick: () => pickFromLibrary(type) },
          h('strong', null, def.label), h('span', null, def.description));
        const pic = RU.BLOCK_IMAGES && RU.BLOCK_IMAGES[type];
        if (pic) {
          // The picture already shows the block's name and description; the button keeps them for screen readers.
          return h('div', { class: 'lib-card lib-card-img', 'data-riseup-type': type },
            h('img', { class: 'lib-pic', src: chrome.runtime.getURL(pic), alt: '', draggable: 'false' }), pick);
        }
        const thumb = h('div', { class: 'lib-thumb', 'data-type': type });
        thumbObserver.observe(thumb);
        return h('div', { class: 'lib-card', 'data-riseup-type': type }, thumb, pick);
      };
      // Sections named and ordered like Rise's Block library, each with the blocks it shows in that Rise category.
      const cats = RU.CATEGORY_BLOCKS || {};
      const order = (RU.RISE_CATEGORY_ORDER || []).filter((c) => cats[c]).concat(Object.keys(cats).filter((c) => !(RU.RISE_CATEGORY_ORDER || []).includes(c)));
      const groups = order.map((cat) => [cat, cats[cat].map((t) => entries.find(([type]) => type === t)).filter(Boolean)]);
      const placed = new Set(order.flatMap((c) => cats[c]));
      const others = entries.filter(([type]) => !placed.has(type));
      if (others.length) groups.push(['More', others]);
      const used = groups.filter(([, items]) => items.length);
      body.append(...[used.map(([label, items]) => [used.length > 1 ? h('p', { class: 'lib-group' }, label) : null, items.map(card)]),
        entries.length ? null : h('p', { class: 'lib-empty' }, 'No RiseUp blocks match “' + libQuery + '”.')].flat(Infinity).filter(Boolean));
      const search = offered.length > 6 ? h('input', { class: 'lib-search', type: 'search', placeholder: 'Search RiseUp blocks', 'aria-label': 'Search RiseUp blocks', value: libQuery,
        oninput: (e) => { libQuery = e.target.value; const pos = e.target.selectionStart; renderLib(); const s2 = libLayer.querySelector('.lib-search'); s2.focus(); s2.setSelectionRange(pos, pos); } }) : null;
      libLayer.replaceChildren(...[
        h('div', { class: 'lib-head' }, h('span', { class: 'lib-mark' }, svg('up')), h('h2', null, 'RiseUp blocks'),
          h('button', { class: 'lib-close', type: 'button', 'aria-label': 'Close RiseUp blocks', onclick: closeLibraryPane }, '×')),
        search,
        h('p', { class: 'lib-note' }, 'Click a block to add it to the lesson. You can change its content straight after.'),
        body].filter(Boolean));
    }

    panel.pickFromLibrary = (type) => pickFromLibrary(type);
    async function pickFromLibrary(type) {
      const def = RU.TYPES[type];
      // New blocks start with no background; authors can choose the course default or their own in Style.
      const c = { id: RU.newComponentId(), type, name: def.label, data: Object.assign(def.defaults(), { bgMode: 'none' }) };
      state.config.components.push(c);
      saveConfig({ now: true });
      closeLibraryPane({ keepTarget: true });
      panel.toast('Adding the ' + def.label.toLowerCase() + '\u2026');
      let where = '';
      try { where = await insertIntoLesson(RU.placeholderFor ? RU.placeholderFor(c) : RU.markerFor(c)); } catch (e) { if (insertLog) insertLog.steps.push('error: ' + (e && e.message)); }
      if (where) {
        panel.toast((where === 'here' ? def.label + ' added.' : def.label + ' added at the end of the lesson.') + ' Click it to change its content.', 'ok',
          [['Edit now', () => { panel.toast(''); panel.openBlock(c.id); }]], 9000);
      } else {
        state.config.components = state.config.components.filter((x) => x !== c);
        saveConfig({ now: true });
        panel.toast('Rise didn\u2019t take the new block, so nothing was added. Copy the details and send them over so it can be fixed.', 'error',
          [['Copy details', () => copyDetails()]]);
      }
    }
    async function copyDetails() {
      const text = 'RiseUp insert report\n' + JSON.stringify(insertLog, null, 1);
      try { await navigator.clipboard.writeText(text); panel.toast('Details copied. Paste them into your message.', 'ok', null, 6000); }
      catch (e) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = 'riseup-insert-report.txt';
        document.documentElement.appendChild(a); a.click(); a.remove();
        panel.toast('Copying was blocked, so the details were downloaded as riseup-insert-report.txt.', 'ok', null, 8000);
      }
    }

    function onLibClick(e) {
      if (!libOpen) return;
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(libLayer) || (libEntry && path.includes(libEntry))) return;
      const t = e.target && e.target.closest ? e.target.closest('.block-wizard__link, .blocks-sidebar__close, [aria-label="Close"]') : null;
      const side = document.querySelector(RISE_UI.library);
      if (t || (side && !side.contains(e.target))) closeLibraryPane();
    }
    function onLibKey(e) { if (libOpen && e.key === 'Escape') { e.stopPropagation(); closeLibraryPane(); } }

    panel.openLibraryPane = (entry) => {
      libEntry = entry || null;
      if (libEntry) libEntry.setAttribute('aria-pressed', 'true');
      panel.refreshPreviewCss();
      if (open) { open = false; panel.render(); }
      libOpen = true;
      libQuery = '';
      libLayer.hidden = false;
      renderLib();
      document.addEventListener('click', onLibClick, true);
      document.addEventListener('keydown', onLibKey, true);
      cancelAnimationFrame(paneFrame);
      placeLib();
      const s = libLayer.querySelector('.lib-search') || libLayer.querySelector('.lib-pick');
      if (s) s.focus({ preventScroll: true });
    };
    function closeLibraryPane(opts) {
      if (!libOpen) return;
      libOpen = false;
      libLayer.hidden = true;
      cancelAnimationFrame(paneFrame); paneFrame = 0;
      if (thumbObserver) { thumbObserver.disconnect(); thumbObserver = null; }
      libLayer.replaceChildren();
      document.removeEventListener('click', onLibClick, true);
      document.removeEventListener('keydown', onLibKey, true);
      if (libEntry) libEntry.removeAttribute('aria-pressed');
      if (!(opts && opts.keepTarget)) insertTarget = 'end';
    }
    panel.closeLibraryPane = closeLibraryPane;

    // Clicking Rise's Preview tidies RiseUp away: the Edit sidebar, the block list and the panel close.
    document.addEventListener('click', (e) => {
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(panel.host)) return;
      const t = e.target && e.target.closest ? e.target.closest('button, a, [role="button"], [role="menuitem"]') : null;
      if (!t) return;
      const label = ((t.getAttribute('aria-label') || '') + ' ' + (t.textContent || '')).replace(/\s+/g, ' ').trim();
      if (/dropdown/i.test(label) || (!/^preview\b/i.test(label) && !/\bpreview\s*$/i.test(t.getAttribute('aria-label') || ''))) return;
      if (panel.closeEditor) panel.closeEditor();
      closeLibraryPane();
      if (open) { open = false; panel.render(); }
    }, true);

    // ---------- position: launcher is draggable; the panel opens beside it
    const launcher = h('button', { class: 'launcher', type: 'button', 'aria-expanded': 'false', title: 'RiseUp · drag to move' },
      h('span', { class: 'mark' }, svg('up')), 'RiseUp');
    let panelEl = null;

    function launcherPos() {
      const w = launcher.offsetWidth || 110;
      const hgt = launcher.offsetHeight || 42;
      const fx = state.ui.x === null || state.ui.x === undefined ? 1 : state.ui.x;
      const fy = state.ui.y === null || state.ui.y === undefined ? 1 : state.ui.y;
      const m = 16;
      return { x: m + fx * Math.max(0, innerWidth - w - 2 * m), y: m + fy * Math.max(0, innerHeight - hgt - 2 * m), w, h: hgt };
    }

    panel.place = () => {
      const p = launcherPos();
      launcher.style.left = p.x + 'px';
      launcher.style.top = p.y + 'px';
      if (!panelEl) return;
      const pw = panelEl.offsetWidth;
      const ph = panelEl.offsetHeight;
      const m = 12;
      let left = p.x + p.w / 2 > innerWidth / 2 ? p.x + p.w - pw : p.x;
      let top = p.y + p.h / 2 > innerHeight / 2 ? p.y - ph - 10 : p.y + p.h + 10;
      left = Math.min(Math.max(m, left), innerWidth - pw - m);
      top = Math.min(Math.max(m, top), innerHeight - ph - m);
      panelEl.style.left = left + 'px';
      panelEl.style.top = top + 'px';
    };

    function startDrag(e, onClick) {
      if (e.button !== 0) return;
      const start = { x: e.clientX, y: e.clientY };
      const origin = launcherPos();
      let moved = false;
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        panel.dragging = true;
        launcher.classList.add('dragging');
        const m = 16;
        state.ui.x = Math.min(1, Math.max(0, (origin.x + dx - m) / Math.max(1, innerWidth - origin.w - 2 * m)));
        state.ui.y = Math.min(1, Math.max(0, (origin.y + dy - m) / Math.max(1, innerHeight - origin.h - 2 * m)));
        panel.place();
      };
      const up = () => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', up);
        target.removeEventListener('pointercancel', up);
        launcher.classList.remove('dragging');
        if (moved) store.set({ 'riseup:ui': { x: state.ui.x, y: state.ui.y } });
        setTimeout(() => { panel.dragging = false; }, 0);
        if (!moved && onClick) onClick();
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', up);
      target.addEventListener('pointercancel', up);
    }

    launcher.addEventListener('pointerdown', (e) => startDrag(e, () => { open = !open; panel.render(); }));
    launcher.addEventListener('click', (e) => { if (e.detail === 0) { open = !open; panel.render(); } }); // keyboard
    addEventListener('resize', () => panel.place());

    // ---------- chips beside block codes in the editor
    let chipMarkers = [];
    /*
     * Block views: in the editor, a RiseUp block's text block shows the real
     * block instead of its code. RiseUp draws the block in its own layer over
     * the text block, and a style rule gives the text block the block's height
     * and hides the code. Rise's elements themselves are never changed.
     */
    let views = []; // { comp, ed, blk, el, height }
    const viewCache = new Map(); // component id -> { key, el, height }
    const viewStyle = document.createElement('style');
    viewStyle.setAttribute('data-riseup-ignore', '');
    viewStyle.id = 'riseup-block-views';
    const viewEds = new WeakMap(); // Rise text editor -> component id

    function viewFor(m) {
      const comp = component(m.id);
      const start = m.range.startContainer;
      const node = start && (start.nodeType === 1 ? start : start.parentElement);
      const editor = node && node.closest('[contenteditable="true"]');
      const blk = editor && editor.closest('[data-block-id]');
      if (!comp || !RU.TYPES[comp.type] || !blk) return null;
      // The text block holds only the code, or RiseUp's own message and the code; anything else
      // (an author's own writing) keeps its text visible, with a chip instead.
      const rest = editor.textContent.replace(m.range.toString(), '').replace(/\s+/g, ' ').trim();
      if (rest && !/^RiseUp block: [^.]{1,60}\. Turn on the RiseUp extension to see this block\.$/.test(rest)) return null;
      return { comp, ed: editor, blk };
    }

    function buildView(v) {
      const width = Math.round(v.ed.getBoundingClientRect().width);
      if (width < 60) return null;
      const theme = state.config.componentTheme;
      const key = JSON.stringify([v.comp.type, v.comp.name, v.comp.data, theme, width]);
      const hit = viewCache.get(v.comp.id);
      if (hit && hit.key === key) return hit;
      if (hit) hit.el.remove();
      const stage = h('div', { class: 'bv-stage', inert: '', 'aria-hidden': 'true', style: 'width:' + width + 'px' });
      try {
        const node = RU.renderComponent(document, v.comp, { courseKey: 'preview', static: true, bg: theme.bg });
        if (node) stage.appendChild(node);
      } catch (e) { return null; }
      const name = v.comp.name || RU.TYPES[v.comp.type].label;
      const el = h('div', { class: 'bv', 'data-riseup-view': v.comp.id }, stage,
        h('button', { class: 'bv-edit', type: 'button', title: 'Edit ' + name, 'aria-label': 'Edit ' + name, onclick: () => panel.openBlock(v.comp.id) },
          svg('pen'), 'Edit'));
      el.style.visibility = 'hidden';
      viewLayer.appendChild(el);
      const height = Math.max(40, Math.ceil(stage.getBoundingClientRect().height));
      const out = { key, el, height };
      viewCache.set(v.comp.id, out);
      return out;
    }

    panel.chips = (markers) => {
      const nextViews = [];
      const chipsOnly = [];
      const used = new Set();
      for (const m of markers) {
        const v = !used.has(m.id) && viewFor(m);
        const built = v && buildView(v);
        if (built) { used.add(m.id); nextViews.push(Object.assign(v, built)); viewEds.set(v.ed, v.comp.id); } else chipsOnly.push(m);
      }
      for (const [id, c] of viewCache) if (!used.has(id)) { c.el.remove(); viewCache.delete(id); }
      views = nextViews;
      viewLayer.replaceChildren(...views.map((v) => v.el));
      const esc = (x) => (globalThis.CSS && CSS.escape ? CSS.escape(x) : x.replace(/["\\]/g, '\\$&'));
      viewStyle.textContent = views.map((v) => {
        const sel = '[data-block-id="' + esc(v.blk.getAttribute('data-block-id')) + '"] [contenteditable="true"]';
        return sel + ' { min-height: ' + v.height + 'px !important; color: transparent !important; caret-color: transparent !important; }\n' +
          sel + ' *::highlight(riseup-marker), ' + sel + '::highlight(riseup-marker) { background-color: transparent; color: transparent; }\n' +
          sel + ' *::selection { background: transparent; }';
      }).join('\n');
      if (views.length && !viewStyle.isConnected) (document.head || document.documentElement).appendChild(viewStyle);
      if (!views.length && viewStyle.isConnected) viewStyle.remove();
      chipMarkers = chipsOnly;
      if (panel.isEditing) views.forEach((v) => v.el.classList.toggle('bv-editing', panel.isEditing(v.comp.id)));
      positionChips();
    };

    /** The part of a block not covered by Rise's own bars, menus or sidebars. */
    function visibleBox(blk, r) {
      const vw = innerWidth, vh = innerHeight;
      const ok = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === panel.host || blk.contains(e)); };
      let top = null, bottom = null;
      for (const f of [0.5, 0.2, 0.8, 0.04, 0.96]) {
        const x0 = r.left + r.width * f;
        if (x0 < 1 || x0 > vw - 1) continue;
        for (let y = Math.max(1, r.top + 2); y <= Math.min(vh - 1, r.bottom - 2); y += 24) if (ok(x0, y)) { if (top === null) top = y; bottom = y; }
        if (top !== null) break;
      }
      if (top === null) return null;
      const y0 = (top + bottom) / 2;
      let left = null, right = null;
      for (let x = Math.max(1, r.left + 2); x <= Math.min(vw - 1, r.right - 2); x += 24) if (ok(x, y0)) { if (left === null) left = x; right = x; }
      if (left === null) return null;
      const snap = (a, edge) => (Math.abs(a - edge) <= 26 ? edge : a);
      return { top: snap(top, r.top), bottom: snap(bottom, r.bottom), left: snap(left, r.left), right: snap(right, r.right) };
    }

    function positionViews() {
      for (const v of views) {
        const r = v.ed.getBoundingClientRect();
        const vis = v.ed.isConnected && r.width && r.bottom > 0 && r.top < innerHeight ? visibleBox(v.blk, r) : null;
        if (!vis) { v.el.style.visibility = 'hidden'; continue; }
        Object.assign(v.el.style, {
          visibility: 'visible', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
          clipPath: 'inset(' + Math.max(0, vis.top - r.top) + 'px ' + Math.max(0, r.right - vis.right) + 'px ' + Math.max(0, r.bottom - vis.bottom) + 'px ' + Math.max(0, vis.left - r.left) + 'px)',
        });
      }
    }
    // Clicking a block view opens RiseUp's editor on it; Rise still gets the click too, so its block tools work.
    document.addEventListener('click', (e) => {
      if (!views.length || !e.target || !e.target.closest) return;
      const ed = e.target.closest('[contenteditable="true"]');
      const id = ed && viewEds.get(ed);
      if (id && views.some((v) => v.ed === ed)) panel.openBlock(id);
    }, true);
    setInterval(() => { if (views.length) positionViews(); }, 300);
    function positionChips() {
      const chips = chipMarkers.map((m) => {
        const comp = component(m.id);
        const rects = m.range.getClientRects();
        const r = rects[rects.length - 1];
        if (!r || r.bottom < 0 || r.top > innerHeight) return null;
        const chip = h('button', { class: 'chip' + (comp ? '' : ' unknown'), type: 'button', style: 'left:' + Math.min(innerWidth - 220, r.right + 8) + 'px;top:' + (r.top + r.height / 2 - 13) + 'px',
          title: comp ? 'Edit this RiseUp block' : 'This code doesn’t match a block in this course',
          onclick: () => comp ? panel.openBlock(comp.id) : panel.status('No block with code ' + m.id + ' in this course. Was it copied from another course?', 'error') },
          h('span', { class: 'mark' }, svg('pen')), comp ? (comp.name || RU.TYPES[comp.type].label) : 'Unknown block');
        return chip;
      }).filter(Boolean);
      chipLayer.replaceChildren(...chips);
      positionViews();
    }
    let chipFrame = 0;
    const chipSoon = () => { if (!chipFrame) chipFrame = requestAnimationFrame(() => { chipFrame = 0; positionChips(); }); };
    addEventListener('scroll', chipSoon, true);
    addEventListener('resize', chipSoon);

    // ---------- render
    panel.render = (fromStorage) => {
      const bodyEl = shadow.querySelector('.body');
      const scrollTop = bodyEl ? bodyEl.scrollTop : 0;
      const active = shadow.activeElement;
      // A storage echo of the user's own typing must not rebuild the field they're in.
      if (fromStorage === true && active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.type !== 'checkbox') return;
      launcher.setAttribute('aria-expanded', String(open));
      const parts = [];
      if (state.settings.showLauncher !== false) parts.push(launcher);
      panelEl = null;
      if (open) {
        const current = TABS.find((t) => t[0] === tab);
        const head = h('div', { class: 'head', title: 'Drag to move' },
          h('span', { class: 'mark' }, svg('up')),
          h('div', { class: 'titles' }, h('h1', null, 'RiseUp'), h('span', { class: 'course', title: state.courseId }, state.config.courseTitle || courseTitleGuess() || 'This course')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => { open = false; panel.render(); } }, svg('close')));
        head.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) startDrag(e); });
        panelEl = h('div', { class: 'panel', role: 'dialog', 'aria-label': 'RiseUp' },
          head,
          h('nav', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label]) =>
            h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(id === tab), onclick: () => { tab = id; statusMsg = { text: '', kind: '' }; panel.render(); } }, svg(id), label))),
          h('div', { class: 'body', role: 'tabpanel' },
            !state.settings.enabled ? h('p', { class: 'lead' }, 'RiseUp is switched off, so nothing is applied to the course.') : null,
            current[2](), h('p', { class: 'status ' + statusMsg.kind, role: 'status' }, statusMsg.text)),
          h('div', { class: 'foot' },
            h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: state.settings.enabled, 'aria-label': 'Apply RiseUp',
              onchange: (e) => { state.settings.enabled = e.target.checked; store.set({ 'riseup:settings': state.settings }); } }), state.settings.enabled ? 'On' : 'Off'),
            h('span', { class: 'row', style: 'flex-wrap:nowrap' },
              h('button', { class: 'btn' + (backupDue() ? ' primary' : ''), type: 'button', title: 'Download a backup of all your RiseUp work', onclick: backupAll }, 'Back up'),
              h('button', { class: 'btn', type: 'button', onclick: openTools }, 'Publish & tools'))));
        parts.push(panelEl);
      }
      wrap.replaceChildren(...parts);
      panel.place();
      const body = shadow.querySelector('.body');
      if (body) body.scrollTop = scrollTop;
      if (panel.renderDrawer) panel.renderDrawer();
    };

    shadow.addEventListener('focusout', () => setTimeout(() => { if (!shadow.activeElement) panel.render(true); }, 0));
    shadow.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { open = false; panel.render(); launcher.focus(); } });
    panel.render();
    applyMarks(); // draw chips now that the layer exists
  }

  // ================================================================ start
  async function start() {
    await load();
    if (IS_TOP && state.courseId !== 'default') store.set({ 'riseup:activeCourse': state.courseId });
    if (IS_TOP) {
      loadUiFont();
      buildPanel();
      libObserver.observe(document.body, { childList: true, subtree: true });
      store.get('riseup:netlog:until').then((r) => { if ((r['riseup:netlog:until'] || 0) > Date.now()) showNetlogCountdown(); }).catch(() => {});
      ensureLibraryEntry();
    }
    applyAll();
    if (IS_TOP) {
      let lastHref = location.href;
      setInterval(async () => {
        if (location.href === lastHref) return;
        lastHref = location.href;
        const id = RU.courseIdFromUrl(location.href);
        if (id !== state.courseId) {
          state.courseId = id;
          if (id !== 'default') store.set({ 'riseup:activeCourse': id });
          editingId = null;
          await load();
          applyAll();
          panel.render();
        }
      }, 1000);
    }
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
