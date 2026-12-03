// The request recorder notes only the shape of requests: never values, tokens or files.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.route('https://rise.test/**', (r) => {
    if (r.request().url().includes('/api/')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ uploadUrl: 'https://bucket.example/SECRET-URL', token: 'SECRET-TOKEN', items: [{ name: 'SECRET-NAME' }], byId: { a1b2c3d4: { title: 'SECRET-TITLE' } }, url: 'https://upload.example/review/abc123def/My-Course-SECRET.zip?Signature=SECRET-SIG', type: 'raw', settings: { reviewPublishUrl: 'https://api.example/review/items/9f8e7d6c5b/publish?token=SECRET-T' }, location: 'SECRET LONG TEXT WITH SPACES' }) });
    return r.fulfill({ contentType: 'text/html', body: '<!doctype html><body>page</body>' });
  });
  await p.goto('https://rise.test/authoring/AbC123xyz/review');
  await p.addScriptTag({ path: path.join(__dirname, '../src/content/netlog-page.js') });
  const got = [];
  await p.exposeFunction('_got', (e) => got.push(e));
  await p.evaluate(() => window.addEventListener('message', (e) => { if (e.data && e.data.source === 'riseup-netlog') window._got(e.data.entry); }));
  // Off: nothing noted.
  await p.evaluate(() => fetch('/api/off'));
  await p.waitForTimeout(200);
  assert.equal(got.length, 0, 'records nothing until switched on');
  await p.evaluate(() => window.postMessage({ source: 'riseup-netlog-ctl', on: true }, location.origin));
  await p.evaluate(async () => {
    await fetch('/api/courses/9f8e7d6c5b/export?token=SECRET-Q&format=web', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer SECRET-AUTH' }, body: JSON.stringify({ title: 'SECRET-BODY', kind: 'web', n: 3 }) });
    const fd = new FormData();
    fd.append('name', 'SECRET-FORM');
    fd.append('file', new Blob(['SECRET-FILE-CONTENT'], { type: 'application/zip' }), 'course.zip');
    await new Promise((res) => { const x = new XMLHttpRequest(); x.open('PUT', '/api/upload'); x.setRequestHeader('X-Csrf-Token', 'SECRET-CSRF'); x.onloadend = res; x.send(fd); });
  });
  await p.waitForTimeout(300);
  assert.equal(got.length, 2);
  const all = JSON.stringify(got);
  assert.ok(!/SECRET/.test(all), 'no values recorded: ' + all);
  assert.equal(got[0].method, 'POST');
  assert.equal(got[0].url, 'https://rise.test/api/courses/:id/export?token&format');
  assert.deepEqual(got[0].body, { json: { title: 'string', kind: 'string', n: 'number' } });
  assert.ok(got[0].headers.includes('content-type') && got[0].headers.includes('authorization (value not recorded)'));
  assert.deepEqual(got[0].response.json, { uploadUrl: 'address https://bucket.example/:x', token: 'string', items: [{ name: 'string' }, '×1'], byId: { ':id (keys that are ids)': { title: 'string' } }, url: 'address https://upload.example/review/:id/:file.zip?Signature', type: '"raw"', settings: { reviewPublishUrl: 'address https://api.example/review/items/:id/publish?token' }, location: 'string' });
  assert.equal(got[0].page, 'https://rise.test/authoring/:id/review');
  assert.equal(got[1].via, 'xhr');
  assert.deepEqual(got[1].body, { formData: { name: 'text', file: 'file application/zip 19 bytes' } });
  assert.ok(got[1].headers.includes('x-csrf-token'));
  // Off again.
  await p.evaluate(() => window.postMessage({ source: 'riseup-netlog-ctl', on: false }, location.origin));
  await p.evaluate(() => fetch('/api/after'));
  await p.waitForTimeout(200);
  assert.equal(got.length, 2, 'stops when switched off');
  await b.close();
  console.log('netlog: shape only, no values');
})().catch((e) => { console.error(e); process.exit(1); });
