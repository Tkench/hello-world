// Checks that timeline points sit exactly on their line, even when the page
// styles lists and drawings the way course pages do. Run: npm run test:layout
const { chromium } = require('playwright');
const path = require('path');
const assert = require('node:assert/strict');
const R = path.join(__dirname, '..', 'src', 'shared') + '/';
const HOSTILE = 'ol{padding-left:40px;counter-reset:x} ol li{position:relative;padding-left:28px;margin-bottom:14px;counter-increment:x} ' +
  'ol li::before{content:counter(x) ".";position:absolute;left:0;top:0} svg{height:auto;max-width:100%} *,*::before,*::after{box-sizing:content-box}';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1000, height: 900 } });
  await p.setContent('<!doctype html><html><head><style>' + HOSTILE + '</style></head><body style="margin:0;padding:30px"><div id="host" style="max-width:860px"></div></body></html>');
  for (const f of ['config.js', 'components.js', 'components-more.js', 'components-extra.js', 'components-layout.js']) await p.addScriptTag({ path: R + f });
  await p.evaluate(() => { const st = document.createElement('style'); st.textContent = window.RiseUp.COMPONENT_CSS; document.head.appendChild(st); });
  for (const layout of ['roadmap', 'wave']) {
    for (const count of [2, 5, 9]) {
      const res = await p.evaluate(([layout, count]) => {
        const RU = window.RiseUp;
        const host = document.getElementById('host');
        host.innerHTML = '';
        const d = RU.TYPES.timeline.defaults();
        d.layout = layout;
        d.items = Array.from({ length: count }, (_, i) => ({ date: 'Step ' + (i + 1), title: 'Point ' + (i + 1), text: 'More about point ' + (i + 1) + '.', icon: 'star' }));
        host.appendChild(RU.renderComponent(document, { id: 'x', type: 'timeline', data: d }, { static: true }));
        // open a card above and one below the line: the points must stay on it
        document.querySelectorAll('.ru-tlx-btn')[0].click();
        if (count > 1) document.querySelectorAll('.ru-tlx-btn')[1].click();
        return new Promise((r) => setTimeout(() => {
          const svg = document.querySelector('.ru-tlx-wave svg');
          const out = Array.from(document.querySelectorAll('.ru-tlx-item')).map((li, i) => {
            const n = li.querySelector('.ru-tlx-node').getBoundingClientRect();
            const cx = n.left + n.width / 2, cy = n.top + n.height / 2;
            if (svg) { const s = svg.getBoundingClientRect(); return [cx - (s.left + (i + 0.5) / count * s.width), cy - (s.top + (i % 2 ? 112 : 48) * s.height / 160)]; }
            const g = li.querySelector('.ru-tlx-seg-bg').getBoundingClientRect();
            return [cx - (g.left + g.width / 2), cy - (g.top + g.height / 2)];
          });
          r(out);
        }, 600));
      }, [layout, count]);
      for (const [dx, dy] of res) assert.ok(Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5, layout + ' with ' + count + ' points: a point is off its line by ' + dx.toFixed(1) + ',' + dy.toFixed(1));
    }
  }
  await b.close();
  console.log('timeline layout: all points on their lines');
})().catch((e) => { console.error(e); process.exit(1); });
