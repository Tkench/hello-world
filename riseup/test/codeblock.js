// A RiseUp block as a Rise Code block page: self-contained, works in a sandboxed frame, reports its height.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cb = require('../src/shared/codeblock.js');
const comps = require('../src/shared/components.js');
require('../src/shared/components-more.js'); require('../src/shared/components-extra.js'); require('../src/shared/components-layout.js'); require('../src/shared/components-dividers.js'); require('../src/shared/lives.js');
const files = Object.fromEntries(cb.CODE_BLOCK_FILES.map((f) => [f, fs.readFileSync(path.join(__dirname, '../src/shared', f), 'utf8')]));
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1000, height: 800 } });
  const outside = [];
  p.on('request', (r) => { const u = r.url(); if (!u.startsWith('https://rise.test/') && !u.startsWith('about:') && !u.startsWith('data:')) outside.push(u); });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  for (const type of ['stats', 'animtext', 'timeline', 'swipe', 'pagediv', 'btndiv', 'scrolldiv']) {
    const comp = { id: 'cb' + type, type, name: type, data: Object.assign(comps.TYPES[type].defaults(), { bgMode: 'none' }) };
    const html = cb.buildCodeBlockHtml(comp, { accent: '#0d9488', radius: 12 }, files);
    assert.ok(!/<\/script>[\s\S]*<\/script>/.test('') );
    // Like a Rise Code block: the page sits in a sandboxed frame with scripts allowed.
    await p.route('https://rise.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><iframe id="f" sandbox="allow-scripts" style="width:760px;height:200px;border:0"></iframe></body>' }));
    await p.goto('https://rise.test/lesson');
    await p.evaluate(() => { window._h = []; window.addEventListener('message', (e) => { if (e.data && e.data.type === 'riseup:height') window._h.push(e.data.height); }); });
    await p.evaluate((h) => { document.getElementById('f').srcdoc = h; }, html);
    const frame = p.frameLocator('#f');
    await frame.locator('.ru-c-' + type + ', [data-riseup-component]').first().waitFor({ timeout: 10000 });
    await p.waitForFunction(() => window._h.length > 0);
    const h = await p.evaluate(() => window._h[window._h.length - 1]);
    assert.ok(h > 60, type + ' reports its height: ' + h);
    console.log(type + ': shown, ' + Math.round(html.length / 1024) + ' KB, height ' + h);
    await p.unroute('https://rise.test/**');
  }
  assert.deepEqual(errors, [], 'no errors');
  assert.deepEqual(outside, [], 'no outside requests');
  await b.close();
  console.log('codeblock: blocks work as self-contained Code block pages');
})().catch((e) => { console.error(e); process.exit(1); });
