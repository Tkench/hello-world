/*
 * RiseUp block -> one self-contained page for a Rise Code block.
 *
 * Rise stores a Code block's HTML inside the course, so Rise's own publishing
 * (Review 360, Share, LMS, Web) carries it everywhere without RiseUp. The page
 * holds the block's content, RiseUp's block code and styles, and draws the
 * block when it loads. It makes no outside requests (pictures must be inside
 * the block's own content). It tells the page around it how tall it is.
 *
 * buildCodeBlockHtml(comp, { css, accent, radius, bg, fontFamily }, files)
 *   files: { 'components.js': '...', ... } the shared scripts' source text.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RiseUp = Object.assign(root.RiseUp || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Order matters: components.js first, components-more.js (learner progress) before the others.
  const CODE_BLOCK_FILES = ['components.js', 'components-more.js', 'components-extra.js', 'components-layout.js', 'components-dividers.js', 'lives.js'];
  // Which file defines each offered block; a page carries only what its block needs.
  const DEFINED_IN = { stats: 'components.js', animtext: 'components-extra.js', swipe: 'components-extra.js', timeline: 'components-layout.js',
    pagediv: 'components-dividers.js', btndiv: 'components-dividers.js', scrolldiv: 'components-dividers.js', lifepickup: 'lives.js', lifechallenge: 'lives.js' };
  function filesFor(type) {
    const own = DEFINED_IN[type];
    if (!own) return CODE_BLOCK_FILES.slice();
    const need = new Set(['components.js', own]);
    if (own !== 'components.js' && own !== 'components-dividers.js') need.add('components-more.js');
    return CODE_BLOCK_FILES.filter((f) => need.has(f));
  }

  // Inline script/style text must not close its own tag early.
  const safeScript = (s) => String(s).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const safeStyle = (s) => String(s).replace(/<\/(style)/gi, '<\\/$1');

  function buildCodeBlockHtml(comp, opts, files) {
    const o = opts || {};
    const list = filesFor(comp.type);
    const missing = list.filter((f) => typeof (files || {})[f] !== 'string');
    if (missing.length) throw new Error('Missing RiseUp files: ' + missing.join(', '));
    const data = JSON.stringify({ id: comp.id, type: comp.type, data: comp.data }).replace(/</g, '\\u003c');
    const theme = JSON.stringify({ accent: o.accent || '', radius: o.radius == null ? 12 : o.radius }).replace(/</g, '\\u003c');
    const bg = JSON.stringify(o.bg || {}).replace(/</g, '\\u003c');
    const font = o.fontFamily ? 'font-family:' + String(o.fontFamily).replace(/[;{}<>]/g, '') + ';' : 'font-family:system-ui,-apple-system,"Segoe UI",sans-serif;';
    return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + String(comp.name || comp.type).replace(/[<>&"]/g, '') + ' (RiseUp)</title>\n' +
      '<!-- Made with RiseUp. Edit this block with RiseUp in Rise; changes here are replaced. -->\n' +
      '<style>html,body{margin:0;padding:0;background:transparent;' + font + 'color:#1d2330}#riseup-block{padding:8px 0}</style>\n' +
      '<style>' + safeStyle(o.css || '') + '</style>\n</head>\n<body>\n<div id="riseup-block"></div>\n' +
      list.map((f) => '<script>/* ' + f + ' */\n' + safeScript(files[f]) + '\n</script>').join('\n') + '\n' +
      '<script>\n(function () {\n' +
      '  var RU = window.RiseUp; var comp = ' + data + '; var theme = ' + theme + '; var bg = ' + bg + ';\n' +
      '  var style = document.createElement("style"); style.textContent = (RU.COMPONENT_CSS || "") + (RU.themeCss ? RU.themeCss(theme) : ""); document.head.appendChild(style);\n' +
      '  var host = document.getElementById("riseup-block");\n' +
      '  try { var node = RU.renderComponent(document, comp, { courseKey: "riseup-code-" + comp.id, bg: bg }); if (node) host.appendChild(node); }\n' +
      '  catch (e) { host.textContent = "This RiseUp block could not be shown."; }\n' +
      '  // Tell the page around this block how tall it is (for Code blocks that size to their content).\n' +
      '  var last = 0; function report() { var h = Math.ceil(document.documentElement.scrollHeight); if (h !== last) { last = h; try { parent.postMessage({ type: "riseup:height", id: comp.id, height: h }, "*"); } catch (e) {} } }\n' +
      '  if (window.ResizeObserver) new ResizeObserver(report).observe(document.body); window.addEventListener("load", report); setTimeout(report, 300);\n' +
      '})();\n</script>\n</body>\n</html>\n';
  }

  return { buildCodeBlockHtml, CODE_BLOCK_FILES, codeBlockFilesFor: filesFor };
});
