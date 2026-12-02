/*
 * RiseUp request recorder (extension side). Turns the page-side recorder on
 * while "Record Articulate requests" is running (riseup:netlog:until in the
 * future) and keeps what it notes in chrome.storage (riseup:netlog), at most
 * 1500 entries. See netlog-page.js for what is (and isn't) recorded.
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const UNTIL = 'riseup:netlog:until';
  const LOG = 'riseup:netlog';
  let until = 0;
  const tell = () => window.postMessage({ source: 'riseup-netlog-ctl', on: Date.now() < until }, location.origin);
  let stopTimer = 0;
  function apply(v) {
    until = Number(v) || 0;
    tell();
    clearTimeout(stopTimer);
    if (until > Date.now()) stopTimer = setTimeout(tell, until - Date.now() + 50);
  }
  chrome.storage.local.get(UNTIL, (r) => apply(r[UNTIL]));
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch[UNTIL]) apply(ch[UNTIL].newValue); });
  // The page script may load after us: tell it again once the page has loaded.
  window.addEventListener('load', tell);
  let queue = [];
  let flushing = false;
  async function flush() {
    if (flushing || !queue.length) return;
    flushing = true;
    const batch = queue; queue = [];
    try {
      const r = await chrome.storage.local.get(LOG);
      const list = (r[LOG] || []).concat(batch).slice(-1500);
      await chrome.storage.local.set({ [LOG]: list });
    } catch (e) { /* extension reloaded */ }
    flushing = false;
    if (queue.length) flush();
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'riseup-netlog' || Date.now() >= until) return;
    queue.push(e.data.entry);
    flush();
  });
})();
