# RiseUp

A Chrome extension that adds what Articulate Rise 360 doesn't do itself. Courses published with RiseUp's styling work for learners without the extension.

## What it adds, and what it leaves to Rise

Before building, Rise's current features were checked (November 2026) so RiseUp doesn't duplicate them.

| Area | Rise already does (left to Rise) | RiseUp adds |
| --- | --- | --- |
| Course styling | Theme colours, theme fonts, block backgrounds and padding, Block Defaults with Apply to All (Labs) | Block corner radius and shadow, image corner radius, button radius / letter case / weight, heading letter case / weight, link colour and underline, custom CSS |
| Text | Heading and body font (including uploaded WOFF fonts), size, line height, letter spacing, colour | Text styles for **any word or phrase**: any Google Font, weight, italic, small caps, letter case, gradient text, shadow, highlight |
| Find and replace | Nothing built in (a beta has been mentioned in the community) | Find and replace in the open lesson, and **course-wide** find and replace through Rise's XLIFF translation export/import |
| Colour | Colour fields with hex input; brand colours with Brands (beta) | Eyedropper that picks from anywhere on screen, saved palettes, recent colours, WCAG contrast checker |
| Design templates | Fixed block types and layouts | Hero banner, stat row with counting numbers, timeline, quote card, section header |
| Interactive blocks | Accordion, tabs, flashcards, labelled graphic, sorting, knowledge checks | Flip card carousel (3D carousel or stacked deck, with arrows, dots, swipe and keyboard), flip cards, image hotspots, put-in-order (drag or arrow buttons), think-then-reveal, before/after image slider, reflection with saved and downloadable answers |
| Questions | Knowledge check and quiz blocks (scored, reported to the LMS) | Single and multiple choice practice questions in four styles (List, Tiles, Pills, Scenario speech bubble), with feedback per option, correct/partly right/incorrect feedback, 1–3 or unlimited attempts, show-the-answer and shuffle. Not reported to the LMS |
| More activities | Sorting and matching knowledge checks | **Sort into categories** (one card at a time into 2–4 lanes, drag, click or number keys, feedback at the end), **Complete the sentence** (drag words into gaps, several right words per gap, distractors), **Conversation scenario** (chat or phone call, rated replies, trust meter, endings) |
| More interactions | Labelled graphic, process | **Pop-up** (button, card or link opening a dialog), **Torch hotspots** (darkened image explored with a torch, with a Lights on option), **Image blender** (slider blends between several images), **Collectable** items |
| Data | Charts as images | **Data story**: donut, column or bar chart that builds on scroll, with highlighted headline, data point and callout |
| Engagement | None | **Magnifier** (lens shapes, adjustable zoom), **Animated text** (six effects), **Stats reveal** (infographic numbers counting up, Learn more pop-ups), **Reflection timer**, **Confidence check** (before/after, remembers the first answer), **Yes or no swipe cards**, **Animated checklist**, **Note prompt**, **Certificate** (save as PDF or print), **ten course dividers** |
| Layout and reveal | Tabs, accordion, labelled graphic, process | **Tabs** (underline, pills, side), **Click to reveal** (cards, numbered, minimal), **Interactive timeline** (horizontal points, expanding cards, stepper), **Scratch card**, **Labelled graphic** (text tags, numbered list, drag to points, drag to areas), **Text with definitions** (hover definitions and pop-up links), **Click-to-reveal checklist**, **Card layout** (2 or 3 columns or rows, images, looping video, tags, bullets, link or pop-up buttons) |
| Backgrounds | Block background colours | **Block backgrounds** for every RiseUp block (image or colour, overlay, inside the column or full width, padding, parallax), with a course default; **Course background**: one image fixed behind the whole course while learners scroll, with blocks frosted, solid, or seamless (no block backgrounds at all, Rise's or RiseUp's, with text switching to white on dark overlays) |
| Floating space | None | Optional draggable dock with tabs for a **score**, a **collection**, a **lesson menu**, a **notepad** (downloads as a PDF) and a **checklist**; progress kept on the learner's device |
| Course structure | Cover page with lesson list | **Course menu** block (numbered tiles, tall panels, list with progress ring, tiles over an image): sections ticked off as learners finish them, optional locking in order, and a "Section complete / Back to menu" banner at the end of each section; **custom start page** replacing Rise's cover (photo, split or bold designs, title, subtitle, "what you'll learn", duration, logo, Start and Continue) |
| Navigation | Left sidebar menu | Optional top bar (lessons across the top, Lessons dropdown when there are many) or top bar with a full-screen numbered menu; light, dark or course-colour; logo, title and progress line. Built from Rise's lesson links; leaves the course unchanged if it can't find them |
| Animation | None | Blocks fade, rise, zoom or slide in as learners scroll; respects the device's reduced-motion setting |

## Install (developer mode)

1. Download or clone this repository.
2. In Chrome or Edge, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `riseup` folder.
3. Open a course at rise.articulate.com. A **RiseUp** button appears at the bottom right. Drag it anywhere; it remembers where you put it. The toolbar menu can move it back to the corner.

## Using it

- **Styles tab**: course-wide styling. Changes show immediately in the editor.
- **Text tab**: add Google Fonts, create a text style, select a phrase in your course, and click **Apply to selected text**. Every occurrence of that phrase gets the style. In the editor it's marked with a dotted underline. The full style shows in Rise's Preview and in the published course.
- **Find tab**: searches the open lesson. **Replace all** goes through Rise's own editing, so Rise saves the change. Text in blocks that aren't editable yet is listed, but has to be clicked into first.
- **Blocks offered (proof of concept)**: only **Statistics**, **Animated text** and **Timeline** are offered, in that order (`ENABLED_BLOCKS` in `src/shared/config.js`). Each has a menu picture in `images/blocks/` (`BLOCK_IMAGES`), shown about 260px wide, one per row, in a 300px-wide menu (`LIB_WIDTH` in `content.js`). The other block types stay in the code, switched off, so courses that already use them still show and work; add a type's name to `ENABLED_BLOCKS` to offer it again. With six or fewer blocks the menu has no search box or group headings.
- **Statistics block**: two layouts. *Strip* (default): small heading, heading, numbers in a row with captions and thin dividers that draw on, a dotted pattern, and an optional note and source underneath; numbers rise in one after another and count up. *Spotlight*: big centred numbers in the accent colour with uppercase labels, accent bars between them and a soft panel; each number pops in, then its label slides up. A number is typed in one box (98%, 12.4K, 4.9/5, £2.5m, 1,280) and only the number counts up. Older blocks with separate before/after fields still show correctly. The sequence takes about four seconds. No animation for learners who ask for reduced motion, or in the editor.
- **Animated text block**: ten effects: words rise in, slide in from the side, scale up; letters fade in; typewriter (letters keep their place, so lines don't jump); highlighter pen (one stroke behind each run of picked-out words, drawn left to right and neat across line breaks); punchline (words pop in, then a solid box sweeps across the key words with a pointer, text turning to a contrasting colour); warning panel (frame draws on, a label tab pops in, text fades up); decode; colour shimmer. *Words to pick out* (phrases separated by commas) are coloured in every word-based effect. Its colours, font and sizes are protected from the course's own text styles, the Warning panel text is centred, and the effects run about half as slow again as before so learners don't miss them. Settings: font (course heading or body font, fonts in the course, or popular Google fonts, which are added to the course so they load and publish), size (medium, large, extra large or an exact pixel size), weight, text colour and highlight colour.
- **Timeline block**: four layouts. *Roadmap*: cards alternate above and below a line; a progress line (each point's own colour) fills as each point lights up. *Wave*: a curved line draws itself while points light up and cards appear above and below. *Steps*: numbered arrow-shaped stages slide in one after another. *Vertical*: coloured cards alternate down a centre line that fills as learners scroll; points arrive as they come into view. Selecting a point opens its card in place to show more information (Roadmap and Wave cards open away from the line, which stays put; Steps opens a box under the arrow; Vertical cards open downwards); selecting it again closes it, several can be open at once, and arrow keys move between points. Horizontal timelines with more points than fit scroll sideways (arrows and faded edges show there's more) and follow the drawing as they animate, until the learner takes over. Each point has a date or step, title, more information, an icon and an optional colour; colours are either one per point or the course colour. An optional "Now" marks progress. *Progress line* (Roadmap, Wave, Vertical): either the whole line fills as the timeline appears (stopping at "Now" if set), or it starts empty and fills up to the furthest point the learner has opened, remembered on their device. The wave is drawn at its real width so its fill ends exactly at a point. Roadmap and Wave cards are about two points wide (neighbours alternate above and below the line, so they don't overlap). The timeline shields itself from course list, drawing and sizing styles so points stay on the line; `npm run test:layout` checks this against hostile page styles. Older timelines (date, title, text) still show.
- **Scroll-triggered animations** (Statistics, Timeline, Animated text and others) start once the block is properly on screen: its top at 65% of the screen height or higher, or all of it showing (half of it inside frames that can't report the screen size).
- **Rise's Block library**: blocks are added only from Rise's Block library. A **RiseUp blocks** entry sits at the top of it; clicking it slides out RiseUp's blocks beside the library (inside it when there's room), grouped and searchable, each with a live mini preview, name and description. Clicking one adds it to the lesson where the library was opened (a Rise text block holding the block's code, typed through Rise's own editing), with sample content and no background (Style → Background: None; the course default or a custom background can be chosen there). If that place can't be found it goes at the end of the lesson. RiseUp looks for Rise's Paragraph option anywhere outside the lesson (Rise keeps the Text category open between visits, so it isn't clicked again if its options are showing). At the end of the lesson it scrolls down, and closes the library if needed, so Rise draws its quick-add row. RiseUp watches for Rise's new block itself, scrolls to it and activates it before typing, and retries clicks with full pointer events. Once the block is in, RiseUp closes Rise's Block library (Rise leaves it open after a Paragraph is added this way) and scrolls to the new block. A short message confirms it (with Edit now); the panel doesn't pop up. If neither works, nothing is added and the message offers Copy details: a step-by-step report of what Rise did, with an outline of the Block library's elements (Rise's own UI, no course content). Another category, Esc or closing the library hides the list. The RiseUp panel no longer has a block gallery, codes to copy or an Insert button: its Blocks tab lists the course's blocks for editing and holds the Block look settings.
- **Real blocks in the editor**: in Rise's editor, a text block holding a RiseUp block shows the actual block (at its real size, with sample or edited content) instead of its code. RiseUp draws it in its own layer over the text block and uses a style rule to give the text block room and hide the code; Rise's elements are not changed. Clicking it, or its Edit button, opens the Edit sidebar. Rise's bars, menus and sidebars stay on top. A code that doesn't match a block in the course still shows an "Unknown block" chip.
- **Course colour**: blocks use the course's theme colour, found by ignoring greys on Rise's brand-coloured elements (`pickAccent`). The colour seen while editing is saved with the course (`componentTheme.courseAccent`) and used by Preview and the published course, so they match the editor. An override colour (Blocks → Block look) or a block's own colours always win.
- **Preview**: clicking Rise's Preview closes RiseUp's Edit sidebar, block list and panel.
- **Editing like Rise**: each RiseUp block in the editor has an **Edit** button, and clicking the block works too. A white Rise-style sidebar slides in from the left with the block's content fields (and Style: background), and every change shows on the block in the lesson straight away. The block being edited is outlined. Done, the close button or Esc closes it; Delete removes the block from RiseUp. The dark RiseUp panel is no longer used to edit blocks; its Blocks tab lists the course's blocks (clicking one opens the sidebar) and holds the Block look settings.
- **Blocks tab**: pick a design template or interactive block, fill it in with a live preview, and click **Copy code**. Paste the code (for example `[[RiseUp: flipcards k3x9q2]]`) into its own Rise **Text** block. In the editor the code gets an **Edit** chip beside it; in Preview and the published course the block appears in its place. Blocks automatically match the course: they read the Rise theme colour, heading and body fonts, text colour and button shape from the lesson, and switch to light text on dark block backgrounds. Turn this off, or override the colour, under **Blocks → Block look**. Uploaded images are resized and packed into the published course.
- **Colours tab**: pick from screen, copy hex codes into Rise's colour fields, keep palettes, check contrast.
- **Publish & tools** (button in the panel, or the toolbar icon):
  1. **Publish with RiseUp styling**: publish from Rise as normal (SCORM, xAPI, cmi5, AICC or Web), drop the zip in, and upload the `-riseup.zip` it gives you. Fonts can be included in the package so the course doesn't need Google Fonts at runtime.
  2. **Course-wide find and replace**: export the course's translation file (XLIFF) from Rise, replace text here, import the new file back into Rise.
  3. **Back up and share settings** as JSON.

**Safety:** in the Rise editor, RiseUp never changes Rise's own page: it only adds its own styles, highlights, Edit chips and panel. Blocks, menus and styled text are only drawn in Rise's Preview (a frame, or a page at a preview/share address) and in published courses, and the runtime stops itself if the page keeps undoing its changes. `npm run test:safety` checks this against a stand-in app that re-renders whenever anything else touches it.

**Back up:** settings and blocks live in this browser only, and removing the extension deletes them. Use **Back up** in the panel (or **Back up all courses** in Publish & tools) and **Restore a backup** to bring them back.

Settings and blocks are stored per course in the browser (`chrome.storage.local`). A block's code only works in browsers that have that course's RiseUp settings, so use **Export settings** / **Import** to share a course with your team, and keep exports as a backup.

The interface follows the Omniplex Learning brand guidelines: Dark grey surfaces, Poppins (bundled in `fonts/` under the SIL Open Font License), and the red-orange gradient for small highlights only.

## How it works

- `src/content/`: the panel and live styling inside Rise. It never edits Rise's own content (Rise could save the extra markup). Inside the editor, styled phrases are shown with the CSS Custom Highlight API. In previews, they're wrapped in spans.
- `src/shared/nav.js`: the top navigation. It rebuilds the menu from Rise's `#/lessons/…` links and hides Rise's sidebar only when it can tell it apart from lesson content.
- `src/shared/components-more.js`: the later blocks (sorting, gap fill, pop-up, collectable, torch, blender, conversation, data story) and learner progress.
- `src/shared/components-extra.js`: the third set of blocks and the small PDF writer used for notes.
- `src/shared/components-layout.js`: the fourth set of blocks (tabs, reveal, timelines, scratch card, labelled graphic, definitions, card layout).
- `src/shared/course.js`: the course menu block, lesson completion tracking, section-end banners and the custom start page.
- `src/shared/widget.js`: the floating space.
- `src/shared/components.js`: the blocks: form schema, defaults, rendering and styles for each type. Author text is always inserted as text, never HTML.
- `src/runtime/riseup-runtime.js`: the script added to published courses (and run in Rise's Preview). It swaps block codes for blocks, runs scroll animations and applies text styles as Rise renders each lesson.
- `src/shared/`: logic shared by all parts, covered by unit tests: CSS generation, text rules, colour contrast, XLIFF, package patching and font download.
- `src/tools/`: the publish, XLIFF and backup page.

### Rise's markup

Rise's page structure isn't a public API and can change without notice. Every selector that depends on it is in `SELECTORS` at the top of `src/shared/css.js`, plus `courseIdFromUrl` in `src/shared/config.js`. **These still have to be checked against a live Rise account.** The automated tests use a stand-in page, not real Rise. If a style doesn't apply in Rise, inspect the element and update `SELECTORS`.

## Development

```bash
npm install
npm test            # unit tests
npm run test:e2e    # loads the extension in Chromium against a mock Rise page (needs Playwright)
npm run package     # riseup.zip for the Chrome Web Store
```

## Before publishing to the Chrome Web Store

- "Rise" is an Articulate trademark, and a product called "Rise Up" (an LMS, riseup.ai) already exists. Check the name before a public listing.
- Add a privacy policy. RiseUp sends nothing anywhere except requests to Google Fonts for the fonts you add.
