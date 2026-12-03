/*
 * End-to-end check: loads the unpacked extension in Chromium and drives it
 * against a stand-in Rise page served at rise.articulate.com (no real Rise
 * account is used). Run: node test/e2e.js [screenshotDir]
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert/strict');
const { chromium } = require('playwright');
const JSZip = require('jszip');

const EXT = path.resolve(__dirname, '..');
const SHOTS = process.argv[2];
const shot = (page, name, opts) => SHOTS && page.screenshot(Object.assign({ path: path.join(SHOTS, name + '.png') }, opts || {}));

let markers = []; // block codes "pasted" into the stand-in lesson

const MOCK = (editable) => `<!doctype html><html><head><title>Fire Safety Basics | Rise 360</title>
<style>body{font-family:Lato,sans-serif;background:#f3f3f3;margin:0;padding:24px;color:#313537}
.block-wrapper{background:#fff;margin:16px auto;max-width:760px;padding:30px 40px}
.brand--background{background:#d84745;color:#fff}
h2{font-family:Georgia,serif}
.blocks-button__button{display:inline-block;padding:10px 20px;border-radius:4px}
.block-wrapper.dark{background:#1f2430;color:#f0f0f0}</style></head>
<body>${editable ? '' : `<aside class="nav-sidebar" style="position:fixed;left:0;top:0;bottom:0;width:280px;background:#fff;box-shadow:1px 0 0 #ddd;padding:20px">
<a href="#/">Fire Safety Basics</a><br><a href="#/lessons/l1">Welcome</a><br><a href="#/lessons/l2">Spotting hazards</a><br><a href="#/lessons/l3">Reporting</a><br><a href="#/lessons/l4">Fire drills</a></aside>`}
<main style="${editable ? '' : 'margin-left:280px'}"><div class="blocks-lesson">
<section class="block-wrapper" data-block-id="b1"><h2>Fire safety at work</h2>
<p ${editable ? 'contenteditable="true"' : ''} id="para">Fire safety matters. Report every fire safety issue to Acme facilities.</p></section>
${markers.map((m, i) => `<section class="block-wrapper${i === 1 ? ' dark' : ''}" data-block-id="m${i}"><p ${editable ? 'contenteditable="true"' : ''}>${m}</p></section>`).join('\n')}
<section class="block-wrapper" data-block-id="b2"><a class="blocks-button__button brand--background" href="#">Continue</a>
<p><a href="#x">Read the policy</a></p></section>
<section class="block-wrapper" data-block-id="b3"><p>More content below.</p></section>
</div></main>${editable ? RISE_EDITOR_UI : ''}</body></html>`;

// Rise's Block library and quick-add row, as captured from a real Rise editor page.
const RISE_EDITOR_UI = `<header class="author-header" style="position:fixed;top:8px;right:16px;z-index:5"><button type="button" id="rise-preview">Preview</button></header><div class="block-shortcut"><div class="block-shortcut__inner"><button aria-label="Text" class="block-shortcut__block" type="button">T</button></div></div>
<div id="portal"><div class="blocks-sidebar blocks-sidebar--open" id="blocks-sidebar"><div class="blocks-sidebar__container blocks-sidebar__container--library">
<style>#blocks-sidebar{position:fixed;top:0;left:0;width:300px;height:100vh;background:#fff;box-shadow:0 0 20px rgba(0,0,0,.2);z-index:10}</style>
<div class="blocks-sidebar__header"><h2 class="blocks-sidebar__heading">Block library</h2><button class="blocks-sidebar__close" aria-label="Close" type="button">x</button></div><div class="block-wizard__list-container"><ul class="block-wizard__list" role="list">
<li class="block-wizard__item" role="listitem"><button class="block-wizard__link" type="button"><div class="block-wizard__icon"></div>Magic text import</button></li>
<li class="block-wizard__item" role="listitem"><button class="block-wizard__link" id="lib-text" type="button"><div class="block-wizard__icon"></div>Text</button></li>
<li class="block-wizard__item" role="listitem"><button class="block-wizard__link" id="lib-divider" type="button"><div class="block-wizard__icon"></div>Divider</button></li>
</ul></div></div></div><div class="secondary-sidebar" id="secondary"><div class="secondary-sidebar__container"><div id="secondary-body"></div></div></div><div class="blocks-flyout" id="text-options" hidden><div role="button" tabindex="0" id="opt-paragraph"><img alt=""><span>Paragraph</span></div><div role="button" tabindex="0"><span>Paragraph with heading</span></div></div></div>
<script>
  let n = 0;
  function newBlock() {
    const sec = document.createElement('section');
    sec.className = 'block-wrapper blocks-renderer__item';
    sec.dataset.blockId = 'new' + (++n);
    sec.innerHTML = '<div contenteditable="true"><p><br></p></div>';
    return sec;
  }
  document.querySelector('.block-shortcut__block').addEventListener('click', () => document.querySelector('.blocks-lesson').appendChild(newBlock()));
  // Like Rise: the quick-add row isn't there while the library is open.
  const shortcutRow = document.querySelector('.block-shortcut');
  shortcutRow.remove();
  document.querySelector('.blocks-sidebar__close').addEventListener('click', () => { document.getElementById('portal').hidden = true; document.body.appendChild(shortcutRow); });
  window.openLibrary = () => { document.getElementById('portal').hidden = false; shortcutRow.remove(); };
  // Like Rise: a category's options open in a second panel beside the library.
  const secondary = document.getElementById('secondary');
  const setActive = (b) => document.querySelectorAll('.block-wizard__link').forEach((x) => x.classList.toggle('block-wizard__link--active', x === b));
  const closeSecondary = () => { secondary.className = 'secondary-sidebar'; document.getElementById('secondary-body').replaceChildren(); };
  document.getElementById('lib-divider').addEventListener('click', (e) => {
    setActive(e.currentTarget);
    document.getElementById('text-options').hidden = true;
    secondary.className = 'secondary-sidebar secondary-sidebar--open secondary-sidebar--secondaryOpen';
    secondary.style.cssText = 'position:fixed;top:0;left:300px;width:330px;height:100vh;overflow:auto;background:#fff;z-index:10';
    document.getElementById('secondary-body').innerHTML = '<div class="blocks-group"><ul class="blocks-group__list" role="list">' +
      ['Continue', 'Divider', 'Numbered divider', 'Spacer'].map((t) => '<li class="blocks-group__item" role="listitem"><button class="blocks-group__link" type="button" style="display:block;width:100%;padding:12px 30px;border:0;background:none;text-align:left"><span class="blocks-group__label" style="display:block;font:14px sans-serif;margin-bottom:6px">' + t + '</span><img class="blocks-group__img" alt="" style="width:270px;height:180px;background:#eee;display:block"></button></li>').join('') + '</ul></div>';
  });
  document.getElementById('lib-text').addEventListener('click', (e) => { setActive(e.currentTarget); closeSecondary(); document.getElementById('text-options').hidden = false; });
  document.getElementById('opt-paragraph').addEventListener('click', () => {
    document.getElementById('text-options').hidden = true;
    const b1 = document.querySelector('[data-block-id="b1"]');
    b1.parentNode.insertBefore(newBlock(), b1.nextSibling);
  });
</script>`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'riseup-e2e-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium', // new headless mode, which supports extensions
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT],
    viewport: { width: 1360, height: 900 },
  });
  await ctx.route('https://rise.articulate.com/**', (route) => {
    const editable = route.request().url().includes('/author/');
    route.fulfill({ status: 200, contentType: 'text/html', body: MOCK(editable) });
  });
  const errors = [];
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;

  // ================================================================ editor
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('editor: ' + e.message));
  const EDITOR = 'https://rise.articulate.com/author/TESTCOURSE123#/author/details/lesson1';
  await page.goto(EDITOR);
  const host = page.locator('riseup-panel');
  const launcher = host.locator('.launcher');
  await launcher.waitFor();

  // Drag the button to the top left; it should stay there after a reload.
  const lb = await launcher.boundingBox();
  await page.mouse.move(lb.x + 20, lb.y + 15);
  await page.mouse.down();
  await page.mouse.move(300, 200, { steps: 8 });
  await page.mouse.move(40, 30, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.reload();
  await launcher.waitFor();
  await page.waitForTimeout(300);
  const moved = await launcher.boundingBox();
  assert.ok(moved.x < 40 && moved.y < 40, 'launcher remembered at top left: ' + JSON.stringify(moved));
  await launcher.click();
  const panel = host.locator('.panel');
  await panel.waitFor();
  const pb = await panel.boundingBox();
  assert.ok(pb.y > moved.y && pb.x < 100, 'panel opens below and to the right of a top-left button');

  // ---- Styles
  await panel.locator('summary', { hasText: 'Blocks' }).click();
  await panel.locator('label.field', { hasText: 'Corner radius' }).first().locator('input').fill('16');
  await panel.locator('label.field', { hasText: 'Shadow' }).first().locator('select').selectOption('medium');
  await page.waitForTimeout(400);
  const blockStyle = await page.$eval('[data-block-id="b1"]', (el) => [getComputedStyle(el).borderTopLeftRadius, getComputedStyle(el).boxShadow]);
  assert.equal(blockStyle[0], '16px');
  assert.notEqual(blockStyle[1], 'none');
  await panel.locator('summary', { hasText: 'Scroll animation' }).click();
  await page.waitForTimeout(100); // the other section closes on the toggle event
  assert.equal(await panel.locator('details.acc[open]').count(), 1, 'one section open at a time');
  await panel.locator('label.field', { hasText: 'Blocks appear with' }).locator('select').selectOption('rise');
  await panel.locator('summary', { hasText: 'Course navigation' }).click();
  await panel.locator('label.field', { hasText: 'Menu' }).locator('select').selectOption('topbar');
  await panel.locator('label.field', { hasText: 'Bar colour' }).locator('select').selectOption('dark');
  await panel.locator('summary', { hasText: 'Floating space' }).click();
  await panel.getByLabel('Show a floating space learners can move around').check();
  await panel.locator('summary', { hasText: 'Lives and collectables' }).click();
  await panel.getByLabel('Use lives in this course').check();
  await panel.locator('label.field', { hasText: 'Icon' }).first().locator('select').waitFor();
  await shot(page, '1b-lives');
  await panel.getByLabel('Use lives in this course').uncheck();
  await panel.locator('summary', { hasText: 'Floating space' }).click();
  await shot(page, '1-styles');

  // ---- Text
  await panel.getByRole('tab', { name: 'Text' }).click();
  await panel.getByRole('button', { name: 'New style' }).click();
  await panel.locator('summary', { hasText: 'More effects' }).click();
  for (const [label, hex] of [['Gradient from', '#d84737'], ['Gradient to', '#7837a8']]) {
    const input = panel.locator('label.field', { hasText: label }).locator('input[type=text]');
    await input.fill(hex);
    await input.press('Tab');
  }
  await page.evaluate(() => {
    const p = document.getElementById('para');
    const r = document.createRange();
    r.setStart(p.firstChild, 0);
    r.setEnd(p.firstChild, 'Fire safety'.length);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await panel.getByRole('button', { name: 'Apply to selected text' }).click();
  await panel.locator('.status.ok').waitFor();
  await page.waitForTimeout(500);
  const hl = await page.evaluate(() => Array.from(CSS.highlights.keys()).filter((k) => k.startsWith('ru-hl-')).map((k) => CSS.highlights.get(k).size));
  assert.deepEqual(hl, [2], 'heading and paragraph occurrences marked in the editor');
  assert.equal(await page.locator('#para span').count(), 0, 'editor DOM is never modified');
  await shot(page, '2-text');

  // ---- Blocks: added only from Rise's Block library; the panel is for editing.
  await panel.getByRole('tab', { name: 'Blocks' }).click();
  await panel.locator('.howto-add').first().waitFor();
  assert.equal(await panel.locator('.tile').count(), 0, 'no gallery in the panel');
  assert.equal(await panel.locator('.code-box').count(), 0, 'no codes to copy');
  await shot(page, '3-blocks-tab');
  // "Copy Rise menu details" records the Block library's layout (read only).
  await panel.getByRole('button', { name: 'Copy Rise menu details' }).click();
  assert.equal(await panel.count(), 0, 'the panel gets out of the way while recording');
  const toast = host.locator('.toast');
  await toast.filter({ hasText: 'Recording Rise' }).waitFor();
  // A category's options open beside the library, outside its list (as in real Rise).
  await page.evaluate(() => { const d = document.createElement('div'); d.className = 'stand-in-secondary'; d.style.cssText = 'position:fixed;left:300px;top:0;width:200px;height:300px;background:#fafafa'; d.innerHTML = '<ul><li><button type="button" class="stand-in-option">Dotted line</button></li></ul>'; document.body.appendChild(d); });
  await page.waitForTimeout(800);
  await toast.getByRole('button', { name: 'Finish now' }).click();
  await toast.filter({ hasText: /Recorded 2 views/ }).waitFor();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await toast.getByRole('button', { name: 'Copy details' }).click();
  await toast.filter({ hasText: /Details copied|downloaded/ }).waitFor();
  const report = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (process.env.SHOW_REPORT) console.log(report.slice(0, 1500));
  if (report) {
    assert.match(report, /RiseUp menu report/);
    assert.match(report, /ul\.block-wizard__list \[role="list"\]/, 'report outlines the category list');
    assert.ok(!report.includes('RiseUp blocks'), 'RiseUp\'s own entry is left out');
    assert.ok(!/Acme/.test(report), 'nothing from the lesson');
    assert.match(report, /Appeared at: body[\s\S]*stand-in-option[^\n]*"Dotted line"/, 'records what opens beside the library');
  }
  await host.locator('.toast-x').click();
  await page.evaluate(() => document.querySelector('.stand-in-secondary').remove());

  // "RiseUp blocks" sits at the top of Rise's Block library; its list slides out beside the library.
  const libEntry = page.locator('#blocks-sidebar .riseup-lib-item button');
  await libEntry.waitFor();
  assert.equal(await page.locator('#blocks-sidebar .block-wizard__item').first().textContent(), 'RiseUp blocks');
  await shot(page, '5a-library');
  await libEntry.click();
  const pane = host.locator('.lib');
  await pane.locator('.lib-card').nth(2).waitFor();
  assert.deepEqual(await pane.locator('.lib-card').evaluateAll((els) => els.map((e) => e.getAttribute('data-riseup-type'))), ['animtext', 'timeline', 'lifepickup', 'lifechallenge', 'swipe', 'stats', 'pagediv', 'btndiv', 'scrolldiv'], 'only the offered blocks are listed, in Rise\'s sections');
  assert.deepEqual(await pane.locator('.lib-group').allTextContents(), ['Statement', 'Interactive', 'Knowledge check', 'Chart', 'Divider'], 'sections named and ordered like Rise\'s menu');
  assert.equal(await panel.count(), 0, 'the RiseUp panel stays closed');
  await page.waitForFunction(() => { const imgs = document.querySelector('riseup-panel').shadowRoot.querySelectorAll('.lib-pic'); return imgs.length === 9 && Array.from(imgs).every((i) => i.complete && i.naturalWidth > 0); }); // menu pictures load
  assert.equal(await pane.locator('.lib-search').count(), 1, 'a search box once there are more than six blocks');
  await page.waitForTimeout(400); // slide-out finished
  const box = await pane.boundingBox();
  assert.ok(Math.abs(box.x - 300) < 3 && Math.abs(box.width - 300) < 2, 'slides out from the library\'s edge, sized to its pictures: ' + JSON.stringify(box));
  const pic = await pane.locator('.lib-pic').first().boundingBox();
  assert.ok(Math.abs(pic.width - 260) < 3, 'pictures about 260px wide: ' + pic.width);
  await shot(page, '5b-library-pane');
  // Esc and other categories close it.
  await page.keyboard.press('Escape');
  await pane.waitFor({ state: 'hidden' });
  await libEntry.click();
  await pane.locator('.lib-card').first().waitFor();
  await page.locator('#lib-text').click();
  await pane.waitFor({ state: 'hidden' });
  assert.ok(await page.locator('#text-options').isVisible(), 'Rise\'s Text options stay open, as in real Rise');

  // RiseUp blocks also show inside Rise's own categories, marked RiseUp, above Rise's own.
  await page.locator('#lib-divider .riseup-cat-dot').waitFor();
  assert.equal(await page.locator('#lib-text .riseup-cat-dot').count(), 0, 'no dot where there are no RiseUp blocks');
  assert.equal(await page.locator('.riseup-lib-item .riseup-cat-dot').count(), 0);
  await page.locator('#lib-divider').click();
  const catItems = page.locator('.secondary-sidebar--open .riseup-cat-item');
  await catItems.nth(2).waitFor();
  assert.deepEqual(await page.locator('.secondary-sidebar--open .blocks-group__label').evaluateAll((els) => els.map((e) => e.textContent)),
    ['Page dividerRiseUp', 'Button dividerRiseUp', 'Scroll-down dividerRiseUp', 'Continue', 'Divider', 'Numbered divider', 'Spacer'], 'RiseUp blocks first');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.riseup-cat-item img')).every((i) => i.complete && i.naturalWidth === 540 && Math.round(i.getBoundingClientRect().width) === 270));
  await catItems.last().scrollIntoViewIfNeeded();
  await shot(page, '5e-in-category');
  {
    const n = await page.locator('[data-block-id^="new"]').count();
    await catItems.filter({ hasText: 'Page divider' }).locator('button').click();
    const t = host.locator('.toast.ok', { hasText: /Page divider added/ });
    await t.waitFor();
    assert.equal(await page.locator('[data-block-id^="new"]').count(), n + 1, 'added from inside Rise\'s category');
    await host.locator('.toast-x').click();
  }
  // Switched off in the Blocks tab: they go, and don't come back.
  await page.evaluate(() => window.openLibrary());
  await page.locator('#lib-divider').click();
  await catItems.first().waitFor();
  await launcher.click();
  await panel.getByRole('tab', { name: 'Blocks' }).click();
  await panel.locator('label.field', { hasText: 'Show them' }).locator('select').selectOption('bottom');
  await catItems.first().waitFor();
  assert.deepEqual(await page.locator('.secondary-sidebar--open .blocks-group__label').evaluateAll((els) => els.map((e) => e.textContent)).then((a) => a.slice(0, 1).concat(a.slice(-1))),
    ['Continue', 'Scroll-down dividerRiseUp'], 'or below Rise\'s blocks');
  await panel.locator('label.field', { hasText: 'Show them' }).locator('select').selectOption('top');
  await panel.getByLabel(/Also show RiseUp blocks in Rise/).uncheck();
  assert.equal(await catItems.count(), 0);
  assert.equal(await page.locator('.riseup-cat-dot').count(), 0, 'dots go too');
  await page.locator('#lib-divider').click({ force: true });
  await page.waitForTimeout(300);
  assert.equal(await catItems.count(), 0, 'stays off');
  await panel.getByLabel(/Also show RiseUp blocks in Rise/).check();
  await catItems.first().waitFor();
  await page.locator('#lib-divider .riseup-cat-dot').waitFor();
  await panel.locator('.head').getByRole('button', { name: 'Close' }).click();
  await page.locator('#lib-text').click();

  // Pick a block: it's added to the lesson and RiseUp's editor opens on it.
  const newBlocks = page.locator('[data-block-id^="new"]');
  const drawer = host.locator('.drawer');
  async function pick(label, where) {
    const n = await newBlocks.count();
    if (await panel.count()) await panel.locator('.head').getByRole('button', { name: 'Close' }).click();
    if (await drawer.count()) { await drawer.getByRole('button', { name: 'Done' }).click(); await drawer.waitFor({ state: 'detached' }); }
    await page.evaluate(() => window.openLibrary()); // the author opens Rise's Block library
    await libEntry.click();
    await pane.locator('.lib-card').first().waitFor();
    await pane.locator('.lib-card').filter({ has: page.locator('strong', { hasText: new RegExp('^' + label + '$') }) }).locator('.lib-pick').click();
    const toast = host.locator('.toast.ok', { hasText: where === 'here' ? label + ' added. Click it' : label + ' added at the end of the lesson' });
    await toast.waitFor();
    assert.equal(await newBlocks.count(), n + 1);
    assert.ok(await pane.isHidden());
    assert.ok(await page.locator('#blocks-sidebar').isHidden(), 'Rise\'s Block library is closed after adding');
    assert.equal(await panel.count(), 0, 'the RiseUp panel doesn\'t pop up');
    await toast.getByRole('button', { name: 'Edit now' }).click();
    await drawer.waitFor();
    assert.equal(await panel.count(), 0, 'editing uses the sidebar, not the RiseUp panel');
    const sel = where === 'here' ? '[data-block-id="b1"] + [data-block-id^="new"]' : '.blocks-lesson > [data-block-id^="new"]:last-child';
    return page.$eval(sel, (el) => el.textContent.trim());
  }
  const textCode = await pick('Animated text', 'here');
  assert.match(textCode, /^RiseUp block: Animated text\. Turn on the RiseUp extension to see this block\. \[\[RiseUp: animtext [a-z0-9]{6}\]\]$/, 'a friendly message for anyone without RiseUp, then the code');
  assert.equal(await drawer.locator('h2').textContent(), 'Animated text');
  await drawer.locator('label.field', { hasText: /^Text/ }).locator('textarea').fill('Fire triangle');
  await host.locator('.bv .ru-c-animtext', { hasText: 'Fire triangle' }).waitFor({ state: 'attached' }); // the block in the lesson updates
  // Choosing a Google font for the block adds it to the course's fonts, so it loads and publishes.
  await drawer.locator('label.field', { hasText: /^Font/ }).locator('select').selectOption('Lora');
  await page.waitForFunction(() => { const v = document.querySelector('riseup-panel').shadowRoot.querySelector('.bv .ru-at'); return v && /Lora/.test(v.getAttribute('style') || ''); });
  assert.ok(await sw.evaluate(async () => (await chrome.storage.local.get('riseup:course:TESTCOURSE123'))['riseup:course:TESTCOURSE123'].fonts.some((f) => f.family === 'Lora')), 'font added to the course');
  assert.equal(await drawer.locator('label.field', { hasText: 'Background' }).locator('select').inputValue(), 'none', 'new blocks have no background');
  assert.ok(await host.locator('.bv-editing').count() === 1, 'the block being edited is highlighted');
  await shot(page, '4-block-editor');
  await page.keyboard.press('Escape'); // leaves the text box
  assert.equal(await drawer.count(), 1);
  await page.keyboard.press('Escape'); // closes the sidebar
  await drawer.waitFor({ state: 'detached' });

  const timelineCode = await pick('Timeline', 'here');
  assert.match(timelineCode, /^RiseUp block: Timeline\. .*\[\[RiseUp: timeline [a-z0-9]{6}\]\]$/);
  const eventsBefore = await drawer.locator('.lf-item').count();
  await drawer.getByRole('button', { name: '+ Add' }).first().click(); // structural changes keep the sidebar open
  assert.equal(await drawer.locator('.lf-item').count(), eventsBefore + 1);
  // "Code block" makes a self-contained page of the block for a Rise Code block.
  await drawer.getByRole('button', { name: 'Code block' }).click();
  const cbToast = host.locator('.toast.ok', { hasText: /Code block page ready \(\d+ KB\)/ });
  await cbToast.waitFor();
  await cbToast.getByRole('button', { name: 'Copy HTML' }).click();
  await host.locator('.toast', { hasText: /Copied|downloaded/ }).waitFor();
  const cbHtml = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (cbHtml) {
    assert.match(cbHtml, /^<!doctype html>/);
    assert.match(cbHtml, /components-layout\.js/);
    assert.match(cbHtml, /"type":"timeline"/);
  }
  await host.locator('.toast-x').click();
  // The new block shows as the real block in the editor, not as its code.
  const timelineView = host.locator('.bv', { has: page.locator('.ru-c-timeline') });
  await timelineView.waitFor({ state: 'visible' });
  const vbox = await timelineView.boundingBox();
  const ebox = await page.locator('[data-block-id="b1"] + [data-block-id^="new"] [contenteditable]').boundingBox();
  assert.ok(Math.abs(vbox.y - ebox.y) < 2 && Math.abs(vbox.height - ebox.height) < 2 && ebox.height > 120, 'the text block makes room for the block and the view covers it');
  assert.equal(await page.$eval('[data-block-id="b1"] + [data-block-id^="new"] [contenteditable]', (el) => getComputedStyle(el).color), 'rgba(0, 0, 0, 0)', 'the code is hidden');
  await shot(page, '5c-library-inserted');

  // If the library's Text option can't be found, it goes at the end of the lesson instead.
  await page.evaluate(() => document.getElementById('lib-text').closest('li').remove());
  const statCode = await pick('Statistics', 'end');
  await host.locator('.bv-edit[aria-label="Edit Statistics"]').waitFor({ state: 'attached' });
  await drawer.getByRole('button', { name: 'Done' }).click();
  // "Copy block controls details" outlines the lesson blocks holding RiseUp blocks, without their words.
  {
    for (let i = 0; i < 3 && await drawer.count(); i++) { await page.mouse.click(1300, 880); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    await drawer.waitFor({ state: 'detached' });
    if (!(await panel.count())) await launcher.click();
    await panel.getByRole('tab', { name: 'Blocks' }).click();
    if (await panel.getByRole('button', { name: '← All blocks' }).count()) await panel.getByRole('button', { name: '← All blocks' }).click();
    await panel.getByRole('button', { name: 'Copy block controls details' }).click();
    const t = host.locator('.toast');
    await t.filter({ hasText: 'Recording Rise’s block controls' }).waitFor();
    await t.getByRole('button', { name: 'Finish now' }).click();
    await t.filter({ hasText: /Recorded \d+ views? of Rise’s block controls/ }).waitFor();
    await t.getByRole('button', { name: 'Copy details' }).click();
    await t.filter({ hasText: /Details copied|downloaded/ }).waitFor();
    const rep = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    if (process.env.SHOW_BLOCK) console.log(rep.slice(0, 1800));
    if (rep) {
      assert.match(rep, /RiseUp block controls report/);
      assert.match(rep, /RiseUp block 1 of \d+ sits in:/);
      assert.match(rep, /\(text editor: its content is left out\)/);
      assert.ok(!/\[\[RiseUp/.test(rep) && !/Acme/.test(rep), 'no lesson words in the report');
    }
    await host.locator('.toast-x').click();
  }

  // "Record Articulate requests" notes the shape of the page's own requests; "Stop and copy" reports them.
  {
    await launcher.click();
    await panel.getByRole('tab', { name: 'Blocks' }).click();
    await panel.getByRole('button', { name: 'Record Articulate requests' }).click();
    const rec = host.locator('.toast', { hasText: /Recording Articulate requests: \d+:\d\d left/ });
    await rec.waitFor();
    assert.equal(await panel.count(), 0, 'the panel gets out of the way; the countdown shows at the bottom');
    await page.waitForTimeout(1500);
    await shot(page, '9-recording');
    await page.waitForTimeout(300);
    await page.evaluate(() => fetch('/api/riseup-test?secret=1', { method: 'POST', body: JSON.stringify({ title: 'Acme secret' }) }).catch(() => {}));
    await page.waitForTimeout(800);
    await host.locator('.toast', { hasText: /1 noted/ }).waitFor();
    await rec.getByRole('button', { name: 'Stop and copy' }).click();
    await host.locator('.toast', { hasText: /Details copied|downloaded/ }).waitFor();
    const rep = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    if (process.env.SHOW_NET) console.log(rep);
    if (rep) {
      assert.match(rep, /RiseUp request report/);
      assert.match(rep, /POST https:\/\/rise\.articulate\.com\/api\/riseup-test\?secret/);
      assert.match(rep, /"title":"string"/);
      assert.ok(!/Acme/.test(rep), 'no values');
    }
    await host.locator('.toast-x').click();
  }

  // If Rise won't take a block at all, nothing is added and a report can be copied.
  await page.evaluate(() => { document.querySelector('.block-shortcut').remove(); document.querySelector('.blocks-sidebar__close').remove(); document.getElementById('portal').hidden = false; });
  await libEntry.click();
  await pane.locator('.lib-card').filter({ has: page.locator('strong', { hasText: /^Timeline$/ }) }).locator('.lib-pick').click();
  const fail = host.locator('.toast.error', { hasText: 'nothing was added' });
  await fail.waitFor({ timeout: 20000 });
  await shot(page, '5d-insert-failed');
  const reportDl = page.waitForEvent('download', { timeout: 3000 }).catch(() => null);
  await fail.getByRole('button', { name: 'Copy details' }).click();
  await host.locator('.toast.ok', { hasText: /Details copied|downloaded/ }).waitFor();
  await reportDl;
  await launcher.click();
  await panel.getByRole('tab', { name: 'Blocks' }).click();
  if (await panel.getByRole('button', { name: '← All blocks' }).count()) await panel.getByRole('button', { name: '← All blocks' }).click();
  assert.equal(await panel.locator('.item').count(), 4, 'the failed block isn\'t kept');

  // Blocks that are switched off in the menu still work in courses that already use them.
  await sw.evaluate(async () => {
    const k = 'riseup:course:TESTCOURSE123';
    const c = (await chrome.storage.local.get(k))[k];
    c.components.push(
      { id: 'flip01', type: 'flipcards', name: 'Flip cards', data: { cards: [{ front: 'Fire triangle', back: 'Heat, fuel and oxygen.', image: '' }, { front: 'Hazard', back: 'Anything that could cause harm.', image: '' }, { front: 'Risk', back: 'How likely harm is.', image: '' }] } },
      { id: 'sort01', type: 'sortcards', name: 'Sort into categories', data: {} });
    await chrome.storage.local.set({ [k]: c });
  });
  const flipCode = '[[RiseUp: flipcards flip01]]';
  const sortCode = '[[RiseUp: sortcards sort01]]';

  // "Paste" the codes into the lesson; chips appear beside them in the editor.
  markers = [flipCode, statCode, '[[RiseUp: hero zzzzzz]]', sortCode];
  await page.reload();
  await host.locator('.bv').nth(2).waitFor({ state: 'attached' });
  assert.deepEqual(await host.locator('.bv-edit').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))), ['Edit Flip cards', 'Edit Statistics', 'Edit Sort into categories']);
  await page.locator('[data-block-id="m2"]').scrollIntoViewIfNeeded();
  await host.locator('.chip').first().waitFor();
  assert.deepEqual(await host.locator('.chip').allTextContents(), ['Unknown block'], 'a code with no block keeps its chip');
  await page.evaluate(() => document.getElementById('portal').remove()); // library closed
  await page.locator('[data-block-id="m0"] [contenteditable]').click(); // clicking the block opens its editor
  await host.locator('.drawer h2', { hasText: 'Flip cards' }).waitFor();
  await host.locator('.drawer').getByRole('button', { name: 'Close' }).click();
  await page.locator('[data-block-id="m1"]').scrollIntoViewIfNeeded();
  await host.locator('.bv-edit[aria-label="Edit Statistics"]').click();
  await host.locator('.drawer h2', { hasText: 'Statistics' }).waitFor();
  await shot(page, '5-editor-chips');
  await page.locator('#rise-preview').click(); // Rise's Preview tidies the Edit sidebar away
  await host.locator('.drawer').waitFor({ state: 'detached' });

  // ---- Find
  await launcher.click();
  await panel.getByRole('tab', { name: 'Find' }).click();
  await panel.getByLabel('Find', { exact: true }).fill('Acme');
  await panel.getByLabel('Find', { exact: true }).press('Enter');
  await panel.getByText('1 match').waitFor();
  await panel.getByLabel('Replace with').fill('Globex');
  await panel.getByRole('button', { name: 'Replace all' }).click();
  assert.match(await page.textContent('#para'), /Globex facilities/);

  // ---- Colours
  await panel.getByRole('tab', { name: 'Colours' }).click();
  await panel.getByRole('button', { name: '+ Add current' }).click();
  await panel.locator('.swatches .swatch').first().waitFor();
  await panel.locator('summary', { hasText: 'Contrast check' }).click();
  assert.match(await panel.locator('.ratio').textContent(), /^\d+\.\d\d : 1$/);
  await shot(page, '6-colours');

  // ================================================================ preview
  const preview = await ctx.newPage();
  preview.on('pageerror', (e) => errors.push('preview: ' + e.message));
  await preview.goto('https://rise.articulate.com/share/TESTCOURSE123#/lessons/l2');
  await preview.waitForSelector('.ru-c-flipcards .ru-flip');
  assert.equal(await preview.locator('.ru-c').count(), 3, 'known codes become blocks');
  // Sort the cards, check, and the floating score picks it up.
  await preview.locator('.ru-w-chip').waitFor();
  for (let i = 0; i < 6; i++) await preview.locator('.ru-sc-choice').first().click();
  await preview.locator('.ru-c-sortcards button', { hasText: 'Check answers' }).click();
  await preview.locator('.ru-c-sortcards .ru-qfb', { hasText: 'of 6 correct' }).waitFor();
  assert.match(await preview.locator('.ru-w-label').textContent(), /Score\d+ \/ 10/);
  assert.notEqual(await preview.locator('.ru-w-label').textContent(), 'Score0 / 10', 'score recorded');
  assert.equal(await preview.evaluate(() => Array.from(document.querySelectorAll('p')).filter((p) => p.textContent.includes('[[RiseUp') && p.offsetParent !== null).length), 0, 'no codes visible to learners');
  assert.equal(await preview.locator('.ru-c-flipcards .ru-flip-text').first().textContent(), 'Fire triangle');
  await preview.locator('.ru-c-flipcards .ru-flip').first().click();
  assert.equal(await preview.locator('.ru-c-flipcards .ru-flip').first().getAttribute('aria-pressed'), 'true');
  const accent = await preview.$eval('.ru-c', (el) => getComputedStyle(el).getPropertyValue('--ru-accent').trim());
  assert.equal(accent, '#d84745', 'blocks pick up the course theme colour');
  assert.ok(await preview.locator('[data-block-id].ru-anim-rise').count() >= 3, 'blocks animate on scroll');
  // Blocks match the course: heading font, button shape, and dark block backgrounds.
  const look = await preview.$eval('.ru-c-flipcards', (el) => ({
    heading: getComputedStyle(el.querySelector('.ru-flip-front')).fontFamily,
    body: getComputedStyle(el).fontFamily,
    dark: el.classList.contains('ru-on-dark'),
  }));
  assert.match(look.heading, /Georgia/);
  assert.match(look.body, /Lato/);
  assert.equal(look.dark, false);
  assert.equal(await preview.$eval('.ru-c-stats', (el) => el.classList.contains('ru-on-dark')), true, 'block on a dark background adapts');
  assert.equal(await preview.$eval('.ru-c-stats .ru-stat-label', (el) => getComputedStyle(el).color), 'rgba(255, 255, 255, 0.75)');
  assert.equal(await preview.locator('#para span[data-riseup-rule]').count(), 1);
  // Top navigation replaces Rise's sidebar.
  await preview.locator('nav.ru-nav.ru-nav-dark').waitFor();
  assert.equal(await preview.locator('.nav-sidebar').isVisible(), false, 'Rise sidebar hidden');
  assert.equal(await preview.locator('.ru-nav-links [aria-current="page"]').textContent(), 'Spotting hazards');
  assert.ok((await preview.locator('[data-block-id="b1"]').boundingBox()).x < 400, 'content re-centred without the sidebar');
  await preview.locator('.ru-nav-links a', { hasText: 'Reporting' }).click();
  await preview.waitForFunction(() => location.hash === '#/lessons/l3');
  await preview.locator('.ru-nav-links [aria-current="page"]', { hasText: 'Reporting' }).waitFor(); // updates on the hashchange event
  await preview.waitForTimeout(1600);
  await shot(preview, '7-preview', { fullPage: true });

  // ================================================================ tools: publish
  // Another course's blocks: included too, so codes always find their block whichever course is chosen.
  await sw.evaluate(async () => chrome.storage.local.set({ 'riseup:course:OTHERCOURSE9': { courseTitle: 'Other', components: [{ id: 'zz9zz9', type: 'stats', name: 'Stats', data: {} }] } }));
  const tools = await ctx.newPage();
  tools.on('pageerror', (e) => errors.push('tools: ' + e.message));
  await tools.goto(`chrome-extension://${extId}/src/tools/tools.html#course=TESTCOURSE123`);
  await tools.locator('#course-summary').getByText('1 text style').waitFor();
  const zip = new JSZip();
  zip.file('index.html', '<html><head></head><body>launcher</body></html>');
  zip.file('scormcontent/index.html', MOCK(false));
  const zipPath = path.join(profile, 'course.zip');
  fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));
  const dl = tools.waitForEvent('download');
  await tools.setInputFiles('#zip-input', zipPath);
  const out = await (await dl).path();
  const patched = await JSZip.loadAsync(fs.readFileSync(out));
  const html = await patched.file('scormcontent/index.html').async('string');
  assert.match(html, /riseup\/components\.js[\s\S]*riseup\/riseup-runtime\.js/);
  assert.match(await patched.file('scormcontent/riseup/riseup-config.js').async('string'), /zz9zz9/, 'blocks from other courses are included');
  await tools.locator('#zip-status', { hasText: /RiseUp blocks \(\d+\) and styling added/ }).waitFor();
  // A Web export keeps the course in content/index.html.
  {
    const web = new JSZip();
    web.file('content/index.html', MOCK(false));
    const webPath = path.join(profile, 'web.zip');
    fs.writeFileSync(webPath, await web.generateAsync({ type: 'nodebuffer' }));
    const wdl = tools.waitForEvent('download');
    await tools.setInputFiles('#zip-input', webPath);
    const wz = await JSZip.loadAsync(fs.readFileSync(await (await wdl).path()));
    assert.match(await wz.file('content/index.html').async('string'), /riseup\/riseup-runtime\.js/);
    assert.ok(wz.file('content/riseup/riseup-config.js'), 'riseup folder sits next to content/index.html');
  }
  await sw.evaluate(async () => chrome.storage.local.remove('riseup:course:OTHERCOURSE9'));
  await shot(tools, '8-tools', { fullPage: true });

  // Back up everything, delete the course's settings, restore: the blocks come back.
  const bdl = tools.waitForEvent('download');
  await tools.click('#backup-all');
  const backupPath = await (await bdl).path();
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert.equal(backup.courses.TESTCOURSE123.components.length, 6);
  tools.once('dialog', (d) => d.accept());
  await tools.click('#delete');
  await tools.locator('#backup-status', { hasText: 'Deleted' }).waitFor();
  assert.equal(await sw.evaluate(async () => Object.keys(await chrome.storage.local.get('riseup:course:TESTCOURSE123')).length), 0);
  tools.once('dialog', (d) => d.accept());
  await tools.setInputFiles('#restore-input', backupPath);
  await tools.locator('#backup-status', { hasText: 'Restored 1 course' }).waitFor();
  assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('riseup:course:TESTCOURSE123'))['riseup:course:TESTCOURSE123'].components.length), 6);

  // Open the published course from disk: blocks work without the extension.
  const dir = path.join(profile, 'unzipped');
  for (const [name, f] of Object.entries(patched.files)) {
    if (f.dir) continue;
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), await f.async('nodebuffer'));
  }
  const lms = await ctx.newPage();
  lms.on('pageerror', (e) => errors.push('published: ' + e.message));
  await lms.goto('file://' + path.join(dir, 'scormcontent/index.html'));
  await lms.waitForSelector('.ru-c-stats .ru-stat');
  await lms.locator('nav.ru-nav').waitFor();
  assert.equal(await lms.locator('.nav-sidebar').isVisible(), false);
  assert.equal(await lms.locator('.ru-c').count(), 3);
  assert.equal(await lms.getByText('Turn on the RiseUp extension').filter({ visible: true }).count(), 0, 'the message for people without RiseUp is hidden with the code');
  assert.ok(await lms.getByText('Turn on the RiseUp extension').count() > 0, 'the message is in the course');
  await lms.locator('.ru-w-chip').waitFor();
  assert.equal(await lms.$eval('[data-block-id="b1"]', (el) => getComputedStyle(el).borderTopLeftRadius), '16px');

  // ================================================================ popup
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 320, height: 300 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await popup.getByRole('button', { name: 'Move the RiseUp button back to the corner' }).click();
  await shot(popup, '9-popup');
  await page.bringToFront();
  await page.waitForTimeout(400);
  const reset = await launcher.boundingBox();
  assert.ok(reset.x > 1000 && reset.y > 800, 'launcher back in the corner: ' + JSON.stringify(reset));

  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('e2e: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
