# Life Tracker UI/UX audit (read-only)

Method: I read UX-GUIDE.md, then the markup, strings and CSS hooks of the files you listed. I did not run the app. Line numbers are from the `lt-v4-fix` tree. Severity: H = user lost or misled, M = friction, L = polish. "Rule" is the UX-GUIDE section or law. The raw count is 59 findings. The Pages/Databases bias is deliberate.

**Summary of why it "doesn't communicate":**
1. Pages and databases use jargon and silent actions. Examples are "record", "property", "view", "Make template", "Local graph", "Linked from", and the bare "▤" button.
2. No Pages screen explains what it is for. Only the empty index does, and only when the tree is empty.
3. Feedback is mostly toast-only, there are no loading skeletons, and phone screens still show desktop words.
4. Motion exists (lt-fade, lt-pop, lt-rise, lt-done) but is barely applied. Most components have zero transition or animation. Press feedback is limited to `.btn`.

Two coordination notes for the batches:
- `app/src/lib/client/toast.svelte.ts` (the toast store) is not in any batch. UX-56 needs it, so give it to Batch E.
- Strings for the "record" to "item" rename in UX-17 and UX-19 appear in both `DatabaseView.svelte` and `BoardView.svelte`. They are in batch B for that reason.

---

## BATCH A: Pages
Files: `routes/pages/**` (layout, index, [id], graph, shared, archive, trash), `lib/editor/*` (PageEditor, SlashMenu, LinkMenu, extensions), `NewPageMenu.svelte`, `MarkdownImport.svelte`, `LocalGraph.svelte`.

**UX-01 H. `routes/pages/[id]/+page.svelte` ~771 (backlinks heading "Linked from (3)").**
- Problem: the heading doesn't say what it is, and the section vanishes when there are no backlinks. A user never learns that `[[` links create two-way links.
- Fix: rename it to "Linked from (3) pages" and add a one-line `title` or hint: "Other pages that link here." Add a faint `.hint` line above the section when empty: "Nothing links here yet. Type [[ in another page to link to this one." Phone copy: "Type [[ in another page…" is already phone-safe.
- Rule: §8.1 (what is this for), Paradox of the active user.

**UX-02 H. `routes/pages/+layout.svelte:159` (tree empty state "No pages yet.").**
- Problem: it is a dead-end hint. The nearby buttons are tiny.
- Fix: replace it with "No pages yet. Pages are notes that can link to each other and nest. Tap New page ▾ to start." plus a `btn primary sm` "New page" that calls `create(null)`.
- Rule: §5 empty state.

**UX-03 H. `routes/pages/+layout.svelte:105` (New database button is the glyph "▤").**
- Problem: a cryptic icon. The title appears only on desktop hover, and on phone nothing explains it.
- Fix: change the visible text to "New database" at `.mini`/`.btn sm` size (or put "Database" in the New page ▾ menu next to "Blank page"). Keep aria-label. Delete the `▤` glyph.
- Rule: Recognition over recall, §8.6.

**UX-04 H. `routes/pages/+layout.svelte:60-64, 160-164` (foot links "Knowledge graph / Shared with me / Archive / Trash").**
- Problem: jargon with no explanation of what each is. "Archive" vs "Trash" is only explained on the Trash page.
- Fix: add `title` attributes: "Graph: every page and its links", "Pages others shared with you", "Hidden but kept", "Deleted, restorable for 30 days". On the phone "All pages" view, show these as 4 rows with a one-line `.hint` each (48 dp rows).
- Rule: Recognition, §8.1.

**UX-05 H. `routes/pages/+page.svelte:18` ("Tip: Ctrl+K searches…").**
- Problem: it says "Ctrl" on phone and breaks the phone rule. The phone "All pages" view also has no first-run lines for slash or [[.
- Fix: wrap the Ctrl+K tip in `{#if $finePointer}`. Add a second tip line for everyone: "In a page, type / for blocks and [[ to link another page." On phone also show "Tap Search in the top bar to search the text inside pages."
- Rule: CLAUDE.md phone rules, Paradox of the active user.

**UX-06 H. `routes/pages/+page.svelte:10-17` (index).**
- Problem: it says "Pages" and "Your second brain starts here…", which is marketing-ish and doesn't say what to do first.
- Fix: new copy: "Pages are notes you can nest and link. Start with a blank page or a template." Show three buttons: New page (primary), "From a template", "Import Markdown". When the tree is non-empty, also list the 5 most recently opened pages as links. The `recent` data is already loaded in the layout.
- Rule: §8.1, §8.3 (one primary action).

**UX-07 H. `lib/editor/PageEditor.svelte:174` (confirm text "Ctrl+Z puts it back…").**
- Problem: it names Ctrl+Z on phone, where there is no Ctrl.
- Fix: branch on `phoneEnv`. Phone: "Remove this database from the page? Its records are kept." Desktop: keep the Ctrl+Z wording.
- Rule: Phone rules ("No Ctrl text on phone").

**UX-08 H. `PageEditor.svelte:935` (toolbar hint "Type / for blocks · [[ to link a page").**
- Problem: it is `.desk` only. On phone the only help is the "Type / to add a block" placeholder, which disappears on the first keystroke, and phones have no discoverable path to `[[`.
- Fix: add a "+" button at the start of the phone toolbar that opens the same insert list as `/` (reuse `ITEMS`). Add a "Link" menu entry that inserts `[[`.
- Rule: Recognition over recall, §8.4 (hidden gestures need a visible path).

**UX-09 H. `PageEditor.svelte` ~1465 (empty-page placeholder only covers an empty first paragraph).**
- Problem: the user sees "Type / to add a block" but nothing says where to type the title or what blocks exist.
- Fix: change the placeholder to "Write something, or type / for blocks". Add a "Add content" row of 3 chips under the title on a brand-new page: "Heading", "To-do list", "Database". Each chip inserts the block. Show it only while the doc is empty.
- Rule: Recognition, Paradox of the active user.

**UX-10 M. `PageEditor.svelte:936-960` (⋮⋮ block handle, desktop only).**
- Problem: a user must hover to find it. There is no first-time hint and the handle has no tooltip.
- Fix: add `title="Drag to move · click for options"` to `.bh` (desktop). Show a one-time `.hint` "Hover a block to drag it" via `localStorage` key (wrapped in try/catch).
- Rule: §8.4, Paradox of the active user.

**UX-11 M. `PageEditor.svelte:906-925` (Strike, Inline code and Link have `title` only, no aria-label; "Link" is text, others are glyphs).**
- Problem: inconsistent labels and tooltips, and the icons are mixed (B I U S </>, then the word "Link").
- Fix: add `aria-label`s ("Strikethrough", "Inline code", "Link") and `title` with shortcuts for fine pointers. Keep the rest as is.
- Rule: Recognition over recall.

**UX-12 M. `PageEditor.svelte:483-499` (slash items "Database: table of records", "Link to page: internal", "Image: upload").**
- Problem: hints are inconsistent. Some are shortcuts (`#`, `-`), some are descriptions, and "table of records" is jargon.
- Fix: use descriptions throughout: Database "A table you can filter, or view as board or calendar"; Link to page "Link another page"; Image "Upload a picture"; Heading 1 "Big heading"; To-do list "Checkboxes". Keep the shortcut in a quiet second column.
- Rule: §8.6, Recognition.

**UX-13 M. `SlashMenu.svelte:48` and `LinkMenu.svelte` footer (`.keys` "↑↓ move · Enter insert · Esc cancel").**
- Problem: the footer is displayed only for fine pointers. "No results" is bare.
- Fix: keep the footer desktop-only. Change "No results" to "No block matches. Keep typing, or press Esc to type / as text." (desktop) / "No block matches" (phone). Add `lt-pop` entrance (see UX-58).
- Rule: §5 empty state, phone rules.

**UX-14 M. `LinkMenu.svelte` rows ("+ Create page "x"").**
- Problem: users may not realise this makes a new real page. After a click, the only feedback is a toast.
- Fix: change the row to "Create new page "x"" with a trailing `.hint` "(blank, linked here)". Keep the toast.
- Rule: Peak-end, §8.6.

**UX-15 M. `routes/pages/[id]/+page.svelte:460-469` (save state indicator).**
- Problem: "Saved" appears and sticks, so users can't tell what changed or when. There is nothing between "Saving…" and "Saved" to confirm persistence after reload. Idle shows nothing.
- Fix: show "Saved just now" then fade to "All changes saved" after 3 s. Add a brief `lt-pop` on the first transition to Saved. In idle with an offline state show "Offline: changes wait to save".
- Rule: Doherty, Peak-end.

**UX-16 M. `[id]/+page.svelte:471-483` ("Pin" and "Share" buttons).**
- Problem: "Pin" is unexplained (pinned to what?). The title is "Pin to header", but touch users can't see titles.
- Fix: rename the visible label to "Pin to top bar" or add a toast on first pin that says "Pinned: it shows in the top bar. Up to 3." (the message exists only for the 4th pin).
- Rule: Recognition, §8.6.

**UX-17 H. `[id]/+page.svelte:735-753` (record page: "← Back to {db}" and a bare `<dl>` of properties).**
- Problem: when a user opens a database row it just looks like a page with a small property list. It doesn't say "this is a row in a database" and doesn't use the word users know.
- Fix: add a header line above the list: "Row in {dbTitle}" and rename "← Back to {db}" to "← All {n} in {db}". Replace the word "properties" in any visible copy with "fields". Add a small section label "Details" above the `<dl>`.
- Rule: §8.1, §8.6.

**UX-18 M. `[id]/+page.svelte:720-733` (Move to…: a bare `<select>` appears inline with no confirmation).**
- Problem: the select shows up unlabeled in the middle of the page. On a phone it is easy to miss.
- Fix: style `.moveto` as a card with a heading "Move this page" and use `BottomSheet` on phone. Toast "Moved" already exists. Add the destination name: `Moved to "{target}"`.
- Rule: Peak-end, phone rules.

**UX-19 M. `[id]/+page.svelte:604-609` (starter hint "This is a template copy. Rename it and start adding." and "Template · edits don't change pages made from it").**
- Problem: the first reads as a notice about copies, not a welcome. The second uses a loose "pill" that could be read as an error.
- Fix: first: "New page from a template. Give it a title, then edit freely." Second: "This is a template. Changing it won't change pages already made from it." Both as `.hint` with an `lt-rise` entrance, and dismissible with ✕.
- Rule: Paradox of the active user, §8.6.

**UX-20 M. `[id]/+page.svelte:441-449` (archived banner).**
- Problem: the text is long and punctuation-heavy: "Archived · it's out of the sidebar and search, links and the graph still work."
- Fix: "Archived. Hidden from the page list and search. Links to it still work." with the Restore button first.
- Rule: Cognitive load.

**UX-21 M. `[id]/+page.svelte:562-564` (Export Markdown).**
- Problem: it is a silent action. On desktop the file downloads without any toast, and nothing says where it went. Phone shows raw Markdown in a sheet with a primary button "Copy", and no "Copied" feedback.
- Fix: on desktop, `showToast('Exported "{title}.md"')`. In the phone sheet, add `Copied` feedback: after the click, set the label to "Copied" for 1.5 s (same pattern as `MarkdownImport`'s `copied`).
- Rule: Peak-end, §5 busy button.

**UX-22 M. `[id]/+page.svelte:548-550` ("Local graph" menu item).**
- Problem: jargon, and the sheet title is "Links around {page}", a different phrase for the same feature.
- Fix: rename the menu item to "Show links around this page" and keep the sheet title as is.
- Rule: §8.6.

**UX-23 M. `[id]/+page.svelte:529-546` ("Make template" / "Stop being a template").**
- Problem: users don't know what a template does or where it goes. The phrase "Stop being a template" is odd.
- Fix: rename to "Save as template" / "Turn back into a page". The success toast says: `Saved as template. Find it under New page › From template.`
- Rule: Recognition, §8.6.

**UX-24 M. `[id]/+page.svelte:381-395` (trash/delete).**
- Problem: the menu says "Delete…" but the toast says "Moved to Trash". The label is stronger than the action.
- Fix: rename the menu item to "Move to Trash" and keep the Undo toast.
- Rule: §5 toasts, §8.6.

**UX-25 M. `routes/pages/trash/+page.svelte:26-35` (rows).**
- Problem: no "days left" count, no empty-state action, and "Restore" gives only the toast "Restored" without a link to the page.
- Fix: show "28 days left" using `deletedAt + 30d`. Toast: `Restored "{title}"` with an action "Open". Empty state: "Trash is empty. Deleted pages wait here for 30 days."
- Rule: Goal-gradient, Peak-end.

**UX-26 M. `routes/pages/archive/+page.svelte` (167 lines, not read in depth) and `shared/+page.svelte:14`.**
- Problem: the Shared page's lead paragraph runs 3 sentences, with the Keep link buried at the end.
- Fix: shorten: "Pages other people shared with you." Put "Notes shared with you are in Keep" as a separate `.hint` row with the link. Add an entrance animation to rows (see UX-58).
- Rule: Cognitive load.

**UX-27 H. `routes/pages/graph/+page.svelte:58, 82-107` (graph screen).**
- Problem: the page has a title but no one-line purpose. Instructions sit under the graph as a hint. The legend shows both "Click" and "Tap" spans, and `.desk` is hidden on touch, so that is fine, but "Dragging only moves it on screen." is jargon-light yet confusing.
- Fix: add under the h1: "Each dot is a page. Lines show links and nesting. Pick a page to see what it connects to." Rename the toggle "Show as list instead" to "List view" / "Graph view". Move the interaction hints into a `?` popover.
- Rule: §8.1, Paradox of the active user.

**UX-28 M. `graph/+page.svelte:70-77` ("Scope" `<select>` "Whole workspace" / "Around {page}").**
- Problem: "Scope" and "workspace" are jargon. "Around the selected page" is disabled until you select, with no explanation why.
- Fix: label "Show"; options "All pages" / "Only near {page}". When disabled, add `title="Select a page first"`.
- Rule: §8.6.

**UX-29 H. `lib/components/NewPageMenu.svelte:129-131` ("No templates yet. Use ⋯ › Make template on any page.").**
- Problem: it points at a menu item and uses "⋯" and "›" glyphs, which on phone are hard to find. It names "Make template", and the label is changing (UX-23).
- Fix: "No templates yet. Open a page, then choose ⋯ › Save as template." Show "Starter templates" first in the list when there are none.
- Rule: Recognition, §5.

**UX-30 M. `NewPageMenu.svelte:93` ("New page ▾" label and the two submenu rows "From template ▸", "Starter templates ▸").**
- Problem: it is unclear how "Starter templates" differs from "From template" (the former are built-in, the latter are the user's own). Choosing a template then asks "Put under" with no description.
- Fix: rename "From template" to "My templates" and "Starter templates" to "Ready-made templates". Add a one-line `.hint` under each, e.g. "Built in: meeting notes, project plan…" (read from `STARTERS`).
- Rule: Hick's law, §8.6.

**UX-31 M. `NewPageMenu.svelte:61 (busy), 152 (starter click)`.**
- Problem: creating a page from a starter shows no loading feedback beyond disabling the row.
- Fix: change the clicked row's label to "Creating…" and add `aria-busy`. The new page is shown with `starterHint` (UX-19).
- Rule: Busy button.

**UX-32 M. `lib/components/MarkdownImport.svelte:213, 218` ("No pages found — nothing to import" with a disabled Import).**
- Problem: it says what failed but not what a valid file looks like. The "How the format works" `<details>` is closed.
- Fix: in the empty-result state, open the format details and show: "Start each page with a # heading." Rename "Choose another file" to "Pick a different file".
- Rule: §5 error (what happened + what to do).

**UX-33 L. `MarkdownImport.svelte:280-289` ("Bring notes from ChatGPT, Claude or another app").**
- Problem: it is useful but buried inside a `<details>`, and the prompt is a raw `<pre>`.
- Fix: keep it, but add a one-line summary: "Copy this prompt into your AI app and paste its answer here." Also toast "Prompt copied".
- Rule: Progressive disclosure.

**UX-34 M. `lib/components/LocalGraph.svelte:113-122` (Depth 1 / Depth 2 segmented control), line 146 (empty state).**
- Problem: "Depth" is jargon. The empty state names `[[]]`, which is code-like.
- Fix: "Nearby" / "Two steps out" with a hint. Empty copy: "No links yet. In another page, type [[ and pick this page to link it here." (no `<code>`).
- Rule: §8.6.

**UX-35 L. `LocalGraph.svelte:136-137` (loading `.ph` placeholder with `aria-busy` and no visible text).**
- Problem: a blank block while loading.
- Fix: add a shimmer skeleton with the same height as the graph and a visually-hidden "Loading links…" status.
- Rule: §5 loading.

**UX-36 L. `routes/pages/+layout.svelte:127, 108-114` (tree expand ▸/▾ glyphs, « hide button).**
- Problem: toggles change with no animation, the child list pops in, the "«" button is a cryptic glyph, and `.mini` buttons are small for phone (check 48 dp, the CSS hook exists globally).
- Fix: animate the child `<ul>` with `lt-fade` + `interpolate-size` height, add `aria-label` text "Hide page list" (exists) and a visible label on phone. Add press feedback class (see UX-52).
- Rule: Motion §2.

**UX-37 M. `routes/pages/[id]/+page.svelte:313-322` (Archive).**
- Problem: users don't know the difference from Delete at the moment of choosing. The menu shows "Archive" and "Delete…" next to each other.
- Fix: add `title`/second-line hints in the menu: Archive "Hide, but keep", Move to Trash "Deleted after 30 days". Toast for archive: `Archived "{title}". Find it under Pages › Archive.` with Undo.
- Rule: Recognition, Peak-end.

**UX-38 L. `routes/pages/[id]/+page.svelte:642, 645-684` (icon / "Add icon" / "Add cover" row).**
- Problem: icon and cover affordances only appear on desktop and look like faint text.
- Fix: keep them, but add a `+ Add icon` / `+ Add cover` visible style with hover lift, and on phone surface them in the ⋯ sheet (already there). Add a `lt-pop` to the IconPicker (see UX-58).
- Rule: Aesthetic-usability.

**UX-39 M. `[id]/+page.svelte:795` (`onbeforeunload` with only `dirty()`; offline save).**
- Problem: if the user is offline the page shows "You're offline" only inside the ⋯ menu, so editing offline looks normal until a save fails.
- Fix: show a persistent "Offline: changes will save when you're back" chip in the `.state` slot (reuse the `online` flag already in the file).
- Rule: §8.2 offline state.

---

## BATCH B: Databases
Files: `lib/database/DatabaseView.svelte`, `BoardView.svelte`, `CalendarView.svelte`, `GalleryView.svelte`, `DbCell.svelte`.

**UX-40 H. `DatabaseView.svelte:392, 859` ("New record" / "+ New record"), plus BoardView:125 (toast "New record"), CalendarView ("New record", "+ New record on {date}").**
- Problem: "record" is database jargon. The guide calls it out by name (§8.6).
- Fix: use "New" on the toolbar button, "+ New" on the table row, and "New item"/"Item added" in toasts. Keep "record" only in `aria-label`s where the context makes it clear. Footer count: "12 rows" instead of "12 records".
- Rule: §8.6.

**UX-41 H. `DatabaseView.svelte:314` ("Loading database…") and the whole load path.**
- Problem: plain text, no skeleton, and the layout jumps when the table arrives.
- Fix: render a skeleton: a title bar, a tab bar and 4 grey rows (a CSS shimmer using opacity/transform only). Keep "Loading database…" as visually-hidden status text.
- Rule: §5 loading.

**UX-42 H. `DatabaseView.svelte:735-864` (table with zero rows).**
- Problem: a new database shows column headers and a single "+ New record" row. It doesn't explain what a database is or what to do next. There is no empty state.
- Fix: when `d.rows.length === 0 && writable`: in the body show "Nothing here yet. Add your first row to start. Each row is also its own page." with a primary "Add first row" button. For view-only users: "This database has no rows yet."
- Rule: §5 empty state, §8.1.

**UX-43 H. `DatabaseView.svelte:349-375` (toolbar "+ Filter", "+ Sort", "+ Property", "Columns", ⚙).**
- Problem: five tools with equal weight, and "Property" is jargon. The ⚙ appears for `access !== 'edit'` only (line 377), so edit-sharers lose it.
- Fix: rename "+ Property" to "+ Column" and "Columns" to "Show/hide columns". Move Sort and Columns behind a "⋯" or "More" on phone (progressive disclosure). Verify the ⚙ condition. It looks inverted, since owners should see it and viewers should not.
- Rule: Hick's law, Progressive disclosure, §8.6.

**UX-44 H. `DatabaseView.svelte:349-357` (the view-add "+" button) and the tab labels with emoji glyphs (`VIEW_ICON`).**
- Problem: users don't know "view". The "+" button has only a tooltip. It is also not clear that Table/Board/Calendar/Gallery are different looks at the same data.
- Fix: label the tab row start with a quiet "View:" on desktop and change the "+" to "+ Add view" (text) with the panel heading "Show this data as…". The panel's four buttons get one-line captions: "Table: rows and columns", "Board: cards in columns", "Calendar: by date", "Gallery: cards with cover".
- Rule: §8.6, Recognition.

**UX-45 M. `DatabaseView.svelte:426-436` ("Match all/any" pill, "Clear all").**
- Problem: "Match all" is a toggle that looks like a label, with only a `title` explaining it.
- Fix: label "All filters must match" / "Any filter can match", and show it only when 2+ filters exist (already).
- Rule: §8.6.

**UX-46 M. `DatabaseView.svelte:444-491` (filter panel).**
- Problem: the form uses "Column…" placeholder options and "Add filter" with no result feedback.
- Fix: placeholder "Choose a column"; after Add, the panel closes and the new pill animates in (`lt-pop`). Show a count in the footer: "3 of 12 shown".
- Rule: Peak-end, Zeigarnik.

**UX-47 M. `DatabaseView.svelte:541-549` (Add property panel).**
- Problem: the text field "Property name" and 9+ type buttons all fire on click. The type buttons add the property immediately with the typed name. If the name is empty, it silently defaults.
- Fix: caption "Name it, then pick a type to add it." After adding, toast `Added column "{name}"` and focus the new header. Empty name: use the type label as the placeholder (e.g. "Date").
- Rule: Peak-end, silent action.

**UX-48 M. `DatabaseView.svelte:701-707, 724-730` ("Board groups cards by a select property." / "Calendar needs a date property.").**
- Problem: explains the limit but uses "select property" jargon, and the button only opens the generic Add panel.
- Fix: "A board needs a column to sort cards by, like Status." button "Add a Status column" that adds a select column with options To do / Doing / Done in one click. Calendar: button "Add a Date column" that adds a date column in one click.
- Rule: Tesler (move complexity into the app).

**UX-49 M. `DatabaseView.svelte:838-851` (row actions "Open" and "✕").**
- Problem: "✕" deletes a row. It is a tiny glyph button and sits beside "Open". It has an `aria-label` but no visible text and no Undo state is visible here (check `deleteRecord`).
- Fix: make delete a `⋯` menu (Open, Delete) on phone, and keep ✕ on desktop with `title="Delete row"`. Confirm that `deleteRecord` shows an Undo toast, and add one if not.
- Rule: §5 toasts (always Undo for destructive).

**UX-50 M. `DatabaseView.svelte:753-806` (column header menu: "Options (comma between)").**
- Problem: clumsy phrase, and editing select options by typing a comma list is hard to discover.
- Fix: label "Choices, separated by commas", with a live preview of coloured chips underneath. After commit, toast "Saved".
- Rule: §8.6.

**UX-51 L. `DatabaseView.svelte:866-871` (footer "12 records · showing 100 · Load more").**
- Problem: tiny `.hint` text, with the Load more button as a quiet "soft".
- Fix: change to "Showing 100 of 240 · Load 100 more" as a `btn sm`. Skeleton rows while loading more.
- Rule: Zeigarnik, Doherty.

**UX-52 M. `lib/database/BoardView.svelte` (cards, columns, "+ New" at line 366).**
- Problem: there is no add/remove animation for cards, and no empty-column text (an empty column is just blank).
- Fix: empty column shows a dashed drop zone "Drop a card here, or + New". Cards use `lt-pop` on entrance and a 120 ms slide on move. Line 246's `hint` "Moving "x". Tap a column." is good, keep it and add a "Cancel" button.
- Rule: Motion §2, §5 empty state.

**UX-53 M. `lib/database/CalendarView.svelte:135-137` (aria labels "‹ Previous month", `title="New record"`), 189-211 (day list).**
- Problem: "New record" tooltips; on phone, tapping a day shows a list under the grid but the grid doesn't indicate which day is selected strongly. No "today" jump.
- Fix: tooltip "Add on {date}"; add a "Today" button between the month arrows; highlight the selected day with the accent ring. Empty-day text "Nothing on {date}" instead of "No records.".
- Rule: Jakob's law (Google Calendar), §8.6.

**UX-54 M. `lib/database/GalleryView.svelte:35` ("No records yet.").**
- Problem: it is a bare hint, with no way to add the first card from here.
- Fix: "No cards yet. Use New (top right) to add one." Show a dashed placeholder card with a "+" tile, which calls `addRecord`. Images should keep a fixed aspect ratio (CSS says 16:9, fine). Add `lt-fade` on card entrance.
- Rule: §5 empty state.

**UX-55 L. `lib/database/DbCell.svelte:50, 53, 90, 111` (empty cell "—", "No options yet. Add them from the column menu." and the warn icon).**
- Problem: the "—" for empty is quiet. Select cells with no options give instructions that don't say how to find the column menu.
- Fix: "No choices yet. Click the column name to add some." / phone: "Tap the column name to add choices." The warn `title` becomes visible text "Doesn't fit this column" on focus.
- Rule: Paradox of the active user.

---

## BATCH C: Planner
Files: `routes/+page.svelte`, `routes/today/+page.svelte`, `routes/week/+page.svelte`, `DayPlanner.svelte`, `MonthCalendar.svelte`, `WeekCalendar.svelte`, `ItemView.svelte`, `QuickAdd.svelte`, `SlippedList.svelte`.

**UX-56 H. `lib/components/MonthCalendar.svelte:336-339` (footer: "Square: empty = not started · ▶ = in progress · ✓ = done · drag an item… · double-click a day to add") and `DayPlanner.svelte:687-691`, `routes/week/+page.svelte:327-330` ("Drag on empty time, then type a title (/type, /calendar work too) …").**
- Problem: they are dense one-line instruction walls. They say "drag", "double-click" and "/type" on a phone (`.foot` is hidden at <700px in week only; Month's isn't clearly hidden), and nobody reads a paragraph.
- Fix: hide them on phone (`{#if $finePointer}`), shorten them on desktop to two chips each: "Double-click a day to add" and "Drag to move". Replace the status-square legend with a one-time hint on first visit. Phone gets its first-run tip via `GestureHint` (already in the codebase).
- Rule: Phone rules, Cognitive load, Paradox of the active user.

**UX-57 H. `routes/+page.svelte:137-178` (Home).**
- Problem: there is no page heading, and the planner has no empty-day message in this file. A new user sees a month grid and a time grid with no "what is this for / what do I do first".
- Fix: add a visually-hidden `<h1>Home</h1>`. In `DayPlanner` when the day has no blocks and no due items, render one line over the grid: "Nothing planned for {day}. Drag on the timeline or press + to add." (phone: "Tap + to add."). Show it only until the first item exists.
- Rule: §8.1, §5 empty state.

**UX-58 H. `routes/today/+page.svelte:372-378` ("Nothing planned." + "+ Add something").**
- Problem: it reads flat and a bit scolding. It doesn't explain where "something" goes (a block? a task?).
- Fix: "Nothing planned for today. Add a task or block off some time." Button "Add to today" (primary, keep). Add `lt-rise` entrance. When items exist, show progress "2 of 5 done" (Zeigarnik) in the header.
- Rule: §5 empty state, Goal-gradient.

**UX-59 M. `lib/components/SlippedList.svelte:67-69` ("Slipped · 3", "Move all to today").**
- Problem: "Slipped" is unexplained jargon, and a one-click "Move all" is a bulk action with no preview. The toast does offer Undo.
- Fix: "Overdue · 3" (or keep "Slipped" with a `title` "Planned for a past day, not finished"). Button "Move all to today". Row swipe hint: `GestureHint` once.
- Rule: §8.6, Recognition.

**UX-60 M. `lib/components/QuickAdd.svelte:321-322` (kbd row "Enter add · / options · ↑ last", shown only for fine pointers).**
- Problem: it is correctly desktop-only. But `/` options and `/type` syntax are only learnable from the footer text, and a phone user has no discoverability at all.
- Fix: add a phone row of 3 tappable chips under the input: "Time", "Type", "Repeat" that insert the matching command text. Show a placeholder that gives an example, e.g. `Dentist tomorrow 3pm`. Check that the existing `placeholder` already says this.
- Rule: Recognition over recall, Postel's law.

**UX-61 M. `lib/components/ItemView.svelte:929-931` ("Click to write. Markdown works." / "Tap to write notes"), 916-921 ("Esc or click away to finish").**
- Problem: the phone variant is correct, but "Markdown works: # heading, - list, **bold**, [link]" in the placeholder uses syntax users don't know.
- Fix: shorten to "Write anything. Use - for a list, # for a heading." (desktop only) and `Add notes` on phone. Keep "Esc or click away" desktop-only (it already branches on `phone`; verify).
- Rule: Phone rules.

**UX-62 M. `ItemView.svelte:626` ("Loading…", "Could not load this item.").**
- Problem: the failure copy has no Retry. A permanent spinner-like text.
- Fix: add a "Try again" button, and a skeleton of a title bar plus 3 lines.
- Rule: §5 error and loading.

**UX-63 M. `ItemView.svelte:826` (title tip "Shows as Busy to anyone you share with") and the "Keep secret" wording (SettingsSharing).**
- Problem: sharing semantics are hidden in a `title`, which touch users never see.
- Fix: put the sentence beneath the checkbox as a `.hint`, visible always.
- Rule: Paradox of the active user.

**UX-64 L. `routes/week/+page.svelte:224, 349-352` (phone hint "Swipe sideways…", "Not scheduled" section).**
- Problem: "Not scheduled" panel copy ("All-day items this week with no time blocked. Drag onto the grid to block time…") is a paragraph.
- Fix: "Not scheduled" subtitle: "Items with a date but no time slot. Drag one onto the grid to give it a time." (desktop) and phone: "Tap ⋯ › Schedule".
- Rule: Cognitive load.

**UX-65 L. `routes/today/+page.svelte:243-255` (date title is a button "Today ▾" with the weekday above).**
- Problem: it is a good pattern, but nothing shows that tapping it picks a day.
- Fix: keep the ▾ but add a "Today" jump chip when not on today, and `lt-fade` between days (slide in from the direction of travel).
- Rule: Motion §2 (steppers slide), Jakob's law.

**UX-66 L. `DayPlanner.svelte:494-510, 540-554` (blocks, ✕ delete title="Delete").**
- Problem: delete is a tiny ✕ with only a title; blocks have no entrance or removal animation.
- Fix: ✕ becomes a "⋯" menu on phone (exists via `menuFor`), and removal shows the Undo toast (verify). New blocks use `lt-pop`.
- Rule: Motion §2, §5 toasts.

---

## BATCH D: Keep, Settings, Auth, Error
Files: `routes/keep/+page.svelte`, `lib/components/KeepNote.svelte`, `routes/settings/**`, `AuthShell.svelte`, `routes/login/+page.svelte`, `routes/signup/+page.svelte`, `routes/setup`, `routes/+error.svelte`.

**UX-67 H. `routes/+error.svelte:11-18`.**
- Problem: it shows the raw `page.error.message`, which can be a technical string, and has no Retry. It only offers "Go home". No entrance motion.
- Fix: for non-404, show "Something went wrong on our side." as the main line and put the technical message into a collapsed "Details". Buttons: "Try again" (`location.reload()`) primary, "Go home" secondary. 404: "We can't find that page. It may have been deleted or moved." plus "Pages" and "Home" buttons. Add `lt-rise`.
- Rule: §5 error (what happened + Retry).

**UX-68 M. `routes/keep/+page.svelte:305, 286, 363-375` (labels, binders, empty states).**
- Problem: Keep's empty states are good. The side nav terms "binder" and "label" aren't explained (what is a binder?). "Add labels inside a note." is the only hint.
- Fix: add a `title` on "New binder": "A binder groups notes, like a folder." Empty binder text should keep the existing instruction but replace the "▣" glyph with the word "Binder".
- Rule: §8.6.

**UX-69 M. `routes/keep/+page.svelte:262-266` ("Select" toggle).**
- Problem: "Select" turns on a bulk mode, but nothing says what it does.
- Fix: label "Select notes", and on enable, show "Tap notes to select them" in the bulkbar.
- Rule: Paradox of the active user.

**UX-70 M. `KeepNote.svelte:634, 685-691` (aria "Move … up (Alt+↑)", drag title "Drag to move · sideways to indent").**
- Problem: `title` with "Alt+↑" etc. is OK for desktop only, but touch users have no way to know checklist items can be indented.
- Fix: keep as is for desktop. Phone: add the existing Indent/Outdent buttons visibly in a "⋯" row on the focused item (they exist: 697-703; make sure they are visible on phone).
- Rule: §8.4.

**UX-71 L. `KeepNote.svelte:806` (save state "Saving… / Saved / Offline").**
- Problem: same as Pages (UX-15).
- Fix: use the same wording as Pages ("Offline: will save when you're back").
- Rule: consistency.

**UX-72 M. `lib/components/AuthShell.svelte:13-16` (brand is a bare icon, h1 is sr-only).**
- Problem: a first-time user sees an icon and a form with no name or purpose line.
- Fix: show "Life Tracker" in text under the icon plus a one-line subtitle: "Your planner, notes and pages in one place." Keep it on both login and signup.
- Rule: §8.1.

**UX-73 M. `routes/login/+page.svelte` (form).**
- Problem: errors display as `.alert` below the button, away from the failing field. The submit gives no busy state ("Signing in…") and no show-password toggle.
- Fix: move the alert above the button, and set the button to "Signing in…" and disabled during submit (use `enhance` `submitting` state). Add a "Show password" checkbox. Shake the form on error (see UX-80).
- Rule: §5 forms, busy button, Motion (wrong input shake).

**UX-74 M. `routes/signup/+page.svelte:31, 35, 56, 71`.**
- Problem: the invite code field uses "INV-XXXX-XXXX-XXXX" as a placeholder, so some users type it literally. Validation is on submit only.
- Fix: make the placeholder "Paste your invite code". Validate on blur for username and password length. Same busy label "Creating account…".
- Rule: §5 forms.

**UX-75 M. `routes/settings/+layout.svelte:19-30` (settings side nav).**
- Problem: on phone it is a nav column with `Settings` h2; users can't tell which sub-page they are on after navigating deeper, and there is no back to the list.
- Fix: on phone, show the settings list as the index page and a "‹ Settings" back link at the top of each sub-page.
- Rule: §6 (current place always visible).

**UX-76 M. `routes/settings/preferences/+page.svelte:49, 62, 71` (toasts say just "Saved").**
- Problem: "Saved" doesn't say what was saved.
- Fix: `Saved: theme`, `Saved: timezone`, etc. (or inline "Saved" next to the changed control that fades).
- Rule: §8.2, Peak-end.

**UX-77 L. `routes/settings/sharing/+page.svelte:42, 116` ("1 · Share my calendar", "2 · Enter their code").**
- Problem: numbered headings imply a sequence, but they are two independent actions (give vs receive).
- Fix: "Share my calendar" / "See someone else's calendar". Placeholder "LT-XXXX-XXXX-XXXX" becomes "Paste their code".
- Rule: Cognitive load.

**UX-78 L. `routes/settings/types/+page.svelte:232, 265` ("Off = hidden on Month, still on Week, Today and reminders.").**
- Problem: terse and cryptic.
- Fix: label the checkbox "Show on Month view" and drop the "Off =" hint.
- Rule: §8.6.

---

## BATCH E: Global motion and feedback
Files: `app/src/app.css`, `lib/components/UndoToast.svelte`, plus `lib/client/toast.svelte.ts` (add this file here, it is in no other batch).

What already exists: tokens `--ease`, `--t-fast: 120ms`, `--t: 220ms`; keyframes `lt-fade`, `lt-pop` (translateY(-4px) scale(0.98), good), `lt-rise`, `lt-done`, `lt-ping`; a global `prefers-reduced-motion` block at ~695 (good); a view transition; `.btn` hover and active. Almost nothing outside `.btn` uses them.

**UX-79 H. `app.css` ~635-643 (`.btn:active` is translate(-2px, 2px) + shadow, other button classes have no press feedback).**
- Problem: `.mini`, `.tool`, `.soft`, `.pill`, menu items (`[role=menuitem]`), tabs, segmented buttons and `.t` toolbar buttons feel dead when pressed.
- Fix: add one global rule, `button:not(:disabled):active, [role=menuitem]:active, a.btn:active { scale: 0.97; transition: scale 150ms var(--ease); }`. Use the `scale` property so it doesn't fight existing `transform`s. Exclude draggable handles (`.bh`, `.lt-lifted`).
- Rule: Motion §2 (pressed scale 0.97, 150 ms).

**UX-80 M. `app.css` (no error shake).**
- Problem: wrong input gives no motion cue.
- Fix: add `@keyframes lt-shake { 20%{translate:-6px} 40%{translate:5px} 60%{translate:-3px} 80%{translate:2px} }` and `.shake { animation: lt-shake 360ms var(--ease) }`; invalid `.input[aria-invalid=true]` gets the red border. Authors apply the class on form error (UX-73).
- Rule: Motion §2.

**UX-81 M. `app.css` (no popover/menu entrance utility).**
- Problem: `lt-pop` exists but SlashMenu, LinkMenu, NewPageMenu `.pop`, `.menu.card`, IconPicker, database `.panel`/`.pmenu`, Dialogs and BottomSheets don't use it.
- Fix: add a shared rule: `.slash, .link, .pop, .menu, .pmenu, .cmenu, [role=menu]:not(.sheetmenu), [role=listbox] { animation: lt-pop 140ms var(--ease) both; }` (entrance from scale 0.98, opacity 0). Batches A/B should not need to edit for this.
- Rule: Motion §2 (entrances scale 0.97, not 0).

**UX-82 M. `app.css` (no list add/remove motion, no skeleton).**
- Problem: rows, cards and tree items appear instantly.
- Fix: add `.lt-skel { background: linear-gradient(90deg, var(--rule), var(--card), var(--rule)); background-size: 200% 100%; animation: lt-shimmer 1.2s linear infinite; border-radius: 8px; min-height: 1em }` (uses `background-position`, which is an exception; or use an opacity pulse `lt-pulse` to stay within the transform/opacity rule). Add `.lt-enter { animation: lt-rise 200ms var(--ease) both }` that batches A-D can apply to new rows.
- Rule: §5 loading, Motion.

**UX-83 M. `app.css:215-218` (`:focus-visible` is one 2 px `--ink` outline everywhere).**
- Problem: it is fine for keyboard, but toolbar and chip buttons in dark mode can lose contrast against `--card`.
- Fix: use a two-tone ring: `outline: 2px solid var(--ink); outline-offset: 2px; box-shadow: 0 0 0 4px var(--page-base)`. Add `:focus:not(:focus-visible){outline:none}`. Verify `.input:focus` (line ~645, `outline: none`) still gets a visible ring.
- Rule: accessibility, Aesthetic-usability.

**UX-84 L. `app.css` (no type polish).**
- Problem: headings and card titles can orphan, and there are no 2-line clamps for card titles.
- Fix: `h1,h2,h3 { text-wrap: balance } p, li { text-wrap: pretty }`, `a { text-underline-offset: 0.2em }`, `.card h3 { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden }`.
- Rule: §3.

**UX-85 L. `app.css` (no height animation for disclosure, no `scroll-margin-top`).**
- Problem: `<details>`, backlinks, tree expand and filter panels jump open.
- Fix: `:root { interpolate-size: allow-keywords } details::details-content { block-size: 0; overflow: clip; transition: block-size 200ms var(--ease), content-visibility 200ms allow-discrete } details[open]::details-content { block-size: auto }`. Add `:target, [id] { scroll-margin-top: 64px }`.
- Rule: Motion §2, §5 anchors.

**UX-86 L. `app.css:~526-535` (`main .card` fades in on every page, with nth-child delays).**
- Problem: it replays on each navigation of high-frequency screens (Home, Today, Pages). That is more motion than the guide wants for frequent use, and the first card on a page that already has content flashes.
- Fix: restrict to `main .card:only-child, .box.card` (the lonely panels, errors and auth), and drop the delay stagger beyond the second card.
- Rule: Frequency of use.

**UX-87 M. `lib/components/UndoToast.svelte` + `toast.svelte.ts:22-41` (single slot, 5 s timer, never paused).**
- Problem: the toast disappears while the user is reading it or hovering Undo, and when the tab is hidden. A new toast replaces the old one with no transition, so a user who triggered two actions only sees the second.
- Fix: in `toast.svelte.ts`, expose `pauseToast()`/`resumeToast()` that clear and restart the timer. In UndoToast, call them on `pointerenter/leave`, `focusin/out` and `visibilitychange`. Add a thin progress bar (a transform scaleX animation of the remaining time, `animation-play-state` tied to pause). On replace, key the `{#each}` on `t.id` so `lt-rise` replays.
- Rule: §5 toasts (pause on hover and when the tab is hidden).

**UX-88 M. `UndoToast.svelte:44-51`.**
- Problem: errors and info use the same visual weight, so an error is easy to miss, and errors auto-dismiss after 6 s with no dismiss button.
- Fix: error toasts get a left red bar and an icon, a visible "✕" close button (48 dp phone), and `ms: 8000`. Success toasts stay at 5 s.
- Rule: §5 error.

**UX-89 L. `UndoToast.svelte:226` (leave animation).**
- Problem: the toast enters with `lt-rise` but is removed instantly.
- Fix: add a `transition:fly`-style 120 ms fade/translate out using Svelte's `out:` (ease-in). Respect reduced motion (already global).
- Rule: Motion §2 (ease-in for leaving).

---

## Missing small features (users of Notion / Todoist / Google Calendar expect these)

1. **Page duplicate and "Recent" on desktop sidebar.** Recent only exists on the phone All-pages view. Add a "Recent" group at the top of the tree.
2. **Slash menu recents and `/` search aliases.** Typing `/todo`, `/h1`, `/img` finds nothing unless the title matches (only `toc` is aliased). Add `keys` to items.
3. **Page title search / filter in the desktop tree.** The filter box exists only on the phone index. Notion has sidebar search.
4. **Today shortcut and "Today" button in Database CalendarView** (Google Calendar has it). The Month view has `ontoday`, the database calendar does not.
5. **Database: "Duplicate row" and "Sort by clicking a column header".** Both are one-line adds and match Notion.
6. **Todoist-style completion feedback:** a short "2 of 5 done" count on Today and a subtle ✓ pop when the last item is done (`lt-done` exists).
7. **Keyboard shortcut cheat sheet (`?`)** on desktop. The shortcuts are scattered (Ctrl+K, Ctrl+Z, Alt+arrows, slash) and none is listed anywhere.
8. **Copy link to a block / heading anchor and `scroll-margin-top`.** The ⋯ menu only copies the page link.

---

## Not checked
- I did not read `archive/+page.svelte`, `extensions.svelte.ts`, `BottomSheet`, `Dialog`, `IconPicker` or `ShareDialog`. Some findings (UX-13, UX-81) assume they have no entrance animation.
- I did not verify phone visibility of `.foot` and `.tip` in MonthCalendar and DayPlanner. Check the CSS before applying UX-56.
- The ⚙ condition in UX-43 (`access !== 'edit'`) may be intentional. Confirm with the author before changing it.
