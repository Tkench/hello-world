# RiseUp – handoff for a new session

Paste the "Prompt" section into a new chat. The rest of this file is the detail it points to.

## Prompt

I'm building **RiseUp**, a Chrome/Edge (Manifest V3) extension for Articulate Rise 360 that adds designed and interactive blocks, styling, navigation and publishing tools: my own product, similar in spirit to the "Mighty" extension but with its own name, code and branding (never copy or reverse-engineer Mighty's code). Branding follows my company's guidelines: dark grey #2B2B2B / #393939, light #F5F5F5, white, Poppins regular and bold, and a red-to-orange gradient (#F04F4D → #FFA34A, 45°) used only for small highlights.

The code is in the repo `tkench/hello-world`, folder `riseup/`, branch `claude/keen-fermat-30jbif` (keep working on that branch). Please read `riseup/HANDOFF.md` and `riseup/README.md` first, then look at `riseup/src/content/content.js` before changing anything.

Current version is 0.27.0. For the proof of concept nine blocks are offered: Statistics, Animated text, Timeline, Page divider, Button divider, Scroll-down divider, Collectable, Win or lose a life and Swipe cards, each with a menu picture (the other blocks are switched off in `ENABLED_BLOCKS` in `src/shared/config.js`, not deleted). Working in real Rise:
- "RiseUp blocks" appears at the top of Rise's Block library; clicking it slides out a list of RiseUp blocks with previews, and picking one adds it to the lesson.
- In the editor, each RiseUp block shows as the real block (not its code), with an Edit button that opens a white Rise-style Edit sidebar from the left; changes show live.

I'm not a developer, so explain things in plain language, keep the extension safe (it must never stop a course opening), and after each change: run the tests, bump the version, update the README, build the zip, commit and push, and send me the zip.

Next I'd like to: [write what you want next]

## How it works (short)

- Content scripts run on `https://rise.articulate.com/*` (all frames). Load order is in `manifest.json`.
- Blocks are stored per course in `chrome.storage.local` (`riseup:course:<courseId>`). Each block in the lesson is a Rise text block containing a code like `[[RiseUp: flipcards ab12cd]]` (since 0.26.1 preceded by a short message for people without RiseUp, same paragraph); Rise saves that text with the course.
- **Editor**: RiseUp never changes Rise's elements, apart from its one entry in the Block library list and typing the code into a new text block. Everything else is drawn in RiseUp's own shadow-root layers (`riseup-panel` element) plus injected style tags:
  - library list pane (`.lib`), block views over text blocks (`.bv`, sized via an injected style rule per `data-block-id`), Edit sidebar (`.drawer`), toasts, chips for unknown codes.
- **Preview / published course**: `src/runtime/riseup-runtime.js` replaces codes with the real blocks; it has a safety brake. The top frame only changes pages whose path is `/preview`, `/share` or `/review`, and never editable pages.
- **Publishing**: the tools page (`src/tools/`) patches an exported SCORM/xAPI/Web zip, adding a `riseup/` folder next to the course's index.html.

## Key files

- `src/content/content.js`: everything in the Rise editor. Sections: Rise editor integration (`RISE_UI` selectors, `ensureLibraryEntry`, `paragraphOption`, `insertIntoLesson` with its step log for the Copy details report), `buildPanel` (dark panel tabs, library pane, toasts, Edit sidebar `renderDrawer`/`panel.openBlock`, block views `panel.chips`/`positionViews`).
- `src/content/panel-css.js`: all styles for those layers.
- `src/shared/components*.js`, `course.js`, `nav.js`, `widget.js`: block types (`RU.TYPES`, each with label, kind, description, fields, defaults, render).
- `src/shared/css.js`, `config.js`, `package.js`: styles, config defaults/migration, zip patching.
- `src/shared/lives.js`: lives display, out-of-lives box, Collectable and Win or lose a life blocks.
- `test/unit.test.js` (node:test + jsdom), `test/e2e.js` (Playwright with a stand-in Rise editor that mimics the real one), `test/e2e-safety.js`.

## Real Rise details learned so far

- Block library: `#portal #blocks-sidebar`, list `.block-wizard__list > li.block-wizard__item > button.block-wizard__link`; close button `.blocks-sidebar__close`. Rise remembers the last open category (it may already be Text).
- Rise's Text options are not inside the category list; RiseUp looks for a visible "Paragraph" option anywhere outside the lesson.
- Lesson blocks: `.blocks-renderer__item[data-block-id]` (virtualized: `data-virtualized="mounted"`); text editors are TipTap `.tiptap.ProseMirror[contenteditable=true]`. Each text block's toolbar also says "Paragraph" (excluded).
- The quick-add row (`.block-shortcut__block[aria-label="Text"]`) isn't on the page while the library is open in a longer lesson; RiseUp scrolls to the end and closes the library to get it.
- Planned: RiseUp blocks inside Rise's own categories (e.g. dividers under Divider), as an optional setting with the RiseUp blocks entry kept as a fallback. First report (0.24.1): categories are `li.block-wizard__item > button.block-wizard__link` (Text, Statement, Quote, List, Image, Gallery, Multimedia, Interactive, Knowledge check, Survey, Chart, Divider, Block templates, Code, plus Generate AI block, Magic text import, and Custom block which expands `ul.block-wizard__item-parent`). Opening one adds `blocks-sidebar--secondaryOpen` to the sidebar and `block-wizard__link--active` to the button; the category's options are drawn outside `#blocks-sidebar`. Second report (0.24.2): the options are in `#portal .secondary-sidebar.secondary-sidebar--open > .secondary-sidebar__container > div > .blocks-group > ul.blocks-group__list > li.blocks-group__item > button.blocks-group__link` (span.blocks-group__label, img.blocks-group__img 270×180); during a switch the old group has `blocks-group--leave`. 0.25.0 adds RiseUp blocks to that list (0.25.2: at the top by default, setting `catPosition` top/bottom) (`ensureCategoryItems` in content.js; `CATEGORY_BLOCKS` in config.js), with a setting to switch it off. Not yet tried in real Rise.
- If an insert fails, the toast's **Copy details** button gives a step-by-step report; that's the best way to diagnose real-Rise problems.

## Routine

```bash
cd riseup
npm test                                   # unit tests
NODE_PATH=$(npm root -g) npm run test:e2e   # browser test (Playwright is pre-installed)
NODE_PATH=$(npm root -g) npm run test:safety
NODE_PATH=$(npm root -g) npm run test:layout   # timeline points stay on their lines
NODE_PATH=$(npm root -g) npm run test:netlog   # request recorder keeps shapes only
NODE_PATH=$(npm root -g) npm run test:codeblock   # blocks as Rise Code block pages
npm run package                            # builds riseup.zip
```

Bump `version` in `manifest.json`, update `README.md`, commit, `git push -u origin claude/keen-fermat-30jbif`, and send the zip. The user updates by unzipping over their riseup folder, reloading the extension in chrome://extensions or edge://extensions, and refreshing the Rise tab.

## Open items

- Next: Publish to Review 360 with RiseUp (get a Web export from Rise, add RiseUp, upload to Review 360 as a new item). Review 360's upload does NOT accept the `-riseup.zip` (tried by hand). First request report (Rise's own Publish to Review 360, 0.26.1): it is done on Articulate's servers. The browser sends `POST rise.articulate.com/api/rise-runtime/manage/content/:id/publish/review` ({bundles, title} → {exportId, url}), then polls `POST /api/rise-packages/api/packages` ({ids}) until the job is finished; the job record includes `location`, `outputKey`, `settings.reviewPublishUrl`, `reviewPublishSinglePackageUrl`, `reviewContentUrl`. Review items are listed via `GET api.articulate.com/review/items?includeItemSlug&productFilter` (bearer token). The package never passes through the browser, so RiseUp can't add its blocks to Rise's own publish. Second report (0.26.4): Web export = `UPDATE_COURSE_DEBOUNCE` (saves exportSettings) then `POST rise.articulate.com/api/rise-runtime/build/:id/raw` (export settings + bundles + websocketSessionId → {jobId}); the page then moves to /manage and the finished zip is announced over a websocket (conveyor.articulate.com). Probably the same `rise-packages/api/packages` polling gives the zip's `location` (not yet confirmed). Review 360 video upload = `GET api.articulate.com/yurl?acl&keyPrefix&fileName` (bearer token → {key, type, url}) then `PUT` the file to the signed S3 url (`review/transcode/...`). The call that creates the Review 360 item after the upload was not captured (recording stopped mid-upload). Third report (0.26.4, small video): after `yurl` + `PUT` to `review/transcode/...` there is no separate "create item" call; Review 360's servers create the item from the uploaded file (the upload address decides how it's processed). So there is no browser-side, documented route to put a modified Rise course into Review 360; getting there would mean guessing Articulate's internal upload paths, which we decided not to do. The user points out Mighty manages it without special permission, so 0.26.5's report showed Rise publishes to Review 360 through private internal addresses (`360-review.360.prod.art-internal.com/priv/items`, `.../single-package`) that browsers can't reach, and Review items are served from Articulate's CDN (`format: cdn`). So the browser route is to put blocks INTO the course: Rise Code blocks. 0.27.0 adds Edit sidebar › Code block (self-contained page per block). Confirmed by the user: a RiseUp Code block page (Statistics) works in Rise and in Review 360 via Rise's own Publish. Next: then automate inserting/updating Code blocks (needs the Code block's edit screen) and publishing from a prepared copy like Mighty's "Create a new item" hint suggests. Fallback route: store each block's content inside the course (planned step 2) and let RiseUp run on 360.articulate.com, so reviewers who have RiseUp installed see real blocks in Review 360 (others see the friendly placeholder). Never study Mighty's code; only Articulate's own pages.

- Proof of concept: Statistics, Animated text, Timeline, the three dividers (in `components-dividers.js`) and Swipe cards are offered (`ENABLED_BLOCKS`). Other blocks are switched off, not deleted. Lives (`src/shared/lives.js`, Styles › Lives and collectables): a lives display plus the Collectable and Win or lose a life blocks; listens for `riseup:score` from RiseUp questions and `riseup:life` from collectables; state saved in the progress store under `lives`. Statistics has Strip and Spotlight layouts; Timeline (now in `components-layout.js`) has Roadmap, Wave, Steps and Vertical layouts, animates on, and shows more information when a point is selected.
- Placement of blocks: inserts land where the library was opened when Rise's Paragraph option is found, otherwise at the end of the lesson.
- Next: move RiseUp's Edit into Rise's own block controls. Waiting on a block controls report from real Rise (Blocks tab › Copy block controls details, 0.25.5).
- Not yet checked in real Rise: how the Edit button and sidebar sit alongside Rise's own block controls; the published-course selectors in `css.js` and `nav.js`. A published Web export zip would help verify them.
