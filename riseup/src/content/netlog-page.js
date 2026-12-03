/*
 * RiseUp request recorder (page side). Only active while the author has
 * started "Record Articulate requests" in RiseUp, for a few minutes.
 *
 * Notes the SHAPE of the requests Articulate's own pages make (Rise and
 * Review 360): method, address with ids masked, query parameter names,
 * header names, and the field names and value types of request and response
 * bodies. It never records values, cookies, tokens or file contents, except
 * addresses and short kind-of words in a few named fields (url, location,
 * type, format, target, *Url), with ids blanked and query values removed. It
 * changes nothing about the requests.
 */
(function () {
  'use strict';
  if (window.__riseupNetlog) return;
  window.__riseupNetlog = true;
  let on = false;
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'riseup-netlog-ctl') return;
    on = Boolean(e.data.on);
  });

  const ID = /^(?=.*\d)[A-Za-z0-9_-]{6,}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // Keep plain route words (review, publish, api, v1...); blank ids, names and file names.
  function seg(s) {
    if (!s) return s;
    if (ID.test(s)) return ':id';
    if (/^[a-z][a-z0-9_-]{0,30}$/.test(s)) return s;
    const ext = s.match(/\.([a-z0-9]{1,5})$/i);
    if (ext) return ':file.' + ext[1].toLowerCase();
    return s.length > 40 ? ':long' : ':x';
  }
  function maskUrl(u) {
    try {
      const url = new URL(u, location.href);
      const path = url.pathname.split('/').map(seg).join('/');
      const q = Array.from(url.searchParams.keys());
      return url.origin + path + (q.length ? '?' + q.join('&') : '');
    } catch (e) { return '(address not readable)'; }
  }
  /** Field names and value types only, never values. */
  function shape(v, depth) {
    if (depth > 6) return '…';
    if (v === null) return 'null';
    if (Array.isArray(v)) return v.length ? [shape(v[0], depth + 1), '×' + v.length] : [];
    if (typeof v === 'object') {
      const o = {};
      let ids = 0;
      for (const k of Object.keys(v).slice(0, 60)) {
        if (ID.test(k) || k.length > 40) { if (!ids++) o[':id (keys that are ids)'] = shape(v[k], depth + 1); continue; }
        o[k] = VALUE_KEYS.test(k) && typeof v[k] === 'string' ? valueOf(v[k]) : shape(v[k], depth + 1);
      }
      return o;
    }
    return typeof v;
  }
  // Fields whose value is an address or a short kind-of word (format, type, target...): shown
  // masked (ids blanked, query values and security codes removed), so we can see WHERE things go.
  const VALUE_KEYS = /^(url|location|target|format|type|exportType|exportTypeLabel|keyPrefix|\w*Url|\w*Uri)$/;
  function valueOf(s) {
    if (/^https?:\/\//i.test(s)) return 'address ' + maskUrl(s);
    if (/^\/[\w\/.:-]*$/.test(s) && s.length < 200) return 'path ' + s.split('/').map(seg).join('/');
    if (/^[A-Za-z][\w-]{0,24}$/.test(s) && !ID.test(s)) return '"' + s + '"';
    return 'string';
  }
  function bodyShape(b) {
    try {
      if (b === undefined || b === null) return null;
      if (typeof b === 'string') {
        try { return { json: shape(JSON.parse(b), 0) }; } catch (e) {
          if (/^[\w.%-]+=/.test(b)) return { form: Array.from(new URLSearchParams(b).keys()) };
          return { text: b.length + ' characters' };
        }
      }
      if (typeof FormData !== 'undefined' && b instanceof FormData) {
        const f = {};
        for (const [k, v] of b.entries()) f[k] = typeof v === 'string' ? 'text' : 'file ' + (v.type || '?') + ' ' + v.size + ' bytes';
        return { formData: f };
      }
      if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) return { form: Array.from(b.keys()) };
      if (typeof Blob !== 'undefined' && b instanceof Blob) return { blob: (b.type || '?') + ' ' + b.size + ' bytes' };
      if (b instanceof ArrayBuffer || ArrayBuffer.isView(b)) return { bytes: (b.byteLength || 0) + ' bytes' };
      return { other: Object.prototype.toString.call(b) };
    } catch (e) { return { unreadable: true }; }
  }
  const headerNames = (h) => {
    try {
      if (!h) return [];
      if (h instanceof Headers) return Array.from(h.keys());
      if (Array.isArray(h)) return h.map((p) => String(p[0]).toLowerCase());
      return Object.keys(h).map((k) => k.toLowerCase());
    } catch (e) { return []; }
  };
  function post(entry) {
    try { window.postMessage({ source: 'riseup-netlog', entry }, location.origin); } catch (e) { /* ignore */ }
  }
  async function responseShape(res) {
    try {
      const type = res.headers.get('content-type') || '';
      const out = { status: res.status, type: type.split(';')[0], headers: Array.from(res.headers.keys()).filter((k) => !/cookie/i.test(k)) };
      if (/json/i.test(type)) {
        const text = await res.clone().text();
        if (text.length < 400000) out.json = shape(JSON.parse(text), 0);
      }
      return out;
    } catch (e) { return { status: res && res.status }; }
  }

  // fetch
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      const p = origFetch.apply(this, arguments);
      if (!on) return p;
      try {
        const req = input instanceof Request ? input : null;
        const url = req ? req.url : String(input);
        const method = ((init && init.method) || (req && req.method) || 'GET').toUpperCase();
        const entry = { at: Date.now(), page: maskUrl(location.href), via: 'fetch', method, url: maskUrl(url),
          headers: headerNames((init && init.headers) || (req && req.headers)).filter((k) => !/cookie|authorization/i.test(k)).concat(headerNames((init && init.headers) || (req && req.headers)).some((k) => /authorization/i.test(k)) ? ['authorization (value not recorded)'] : []),
          body: bodyShape(init && init.body) };
        p.then(async (res) => { entry.response = await responseShape(res); post(entry); }, () => { entry.response = { failed: true }; post(entry); });
      } catch (e) { /* never get in the way */ }
      return p;
    };
  }

  // XMLHttpRequest
  const XO = XMLHttpRequest.prototype.open;
  const XS = XMLHttpRequest.prototype.send;
  const XH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__ru = { method: String(method || 'GET').toUpperCase(), url: String(url), headers: [] };
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k) {
    if (this.__ru) this.__ru.headers.push(/authorization/i.test(k) ? 'authorization (value not recorded)' : String(k).toLowerCase());
    return XH.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (on && this.__ru) {
      const x = this;
      const entry = { at: Date.now(), page: maskUrl(location.href), via: 'xhr', method: x.__ru.method, url: maskUrl(x.__ru.url), headers: x.__ru.headers.filter((k) => !/cookie/i.test(k)), body: bodyShape(body) };
      x.addEventListener('loadend', () => {
        try {
          const type = (x.getResponseHeader('content-type') || '').split(';')[0];
          entry.response = { status: x.status, type };
          if (/json/i.test(type) && (x.responseType === '' || x.responseType === 'text') && x.responseText.length < 400000) entry.response.json = shape(JSON.parse(x.responseText), 0);
          else if (x.responseType === 'json' && x.response) entry.response.json = shape(x.response, 0);
        } catch (e) { /* shape only */ }
        post(entry);
      });
    }
    return XS.apply(this, arguments);
  };
})();
