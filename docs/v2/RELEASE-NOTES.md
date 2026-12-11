# Life Tracker v2 — release notes

## v4.1.0 (2026-12-11) — reliability, offline, phone polish and hardening, no migration
Back up first (`sudo ./backup.sh`), then unpack `deploy-v4.1.0.tar.gz`, set `APP_VERSION=4.1.0` in `.env` and run `docker compose pull app && docker compose up -d app`. There is **no database migration** (the schema stays at migration 0012), so rollback from v4.0.0 is just setting `APP_VERSION=4.0.0` and running `docker compose up -d app`. `/healthz` should report `"version":"4.1.0"`. Android: `life-tracker-4.1.0.apk` ships on the release and installed apps offer it as an update.

### What changed for users

- **Keep notes work reliably offline.** Notes you write offline appear immediately on Keep with a `Waiting to sync` badge, can be reopened, edited, or deleted offline (with Undo), and grey out server-only actions (Share, Duplicate, Archive) until synced. If the server refuses an offline note or conflict copy, the app keeps your text on the device marked `Couldn't sync` instead of dropping it, and shows a clear error toast.
- **Keep checklists are easier and safer on phone.** Checklist rows leave room for the item text at 320 px, long unbroken words wrap instead of scrolling sideways, tapping the blank right side of a row no longer silently deletes it, and deleting an item offers Undo. In landscape, toasts stay clear of the Speak button.
- **Offline sync and sign-out behave honestly.** The offline badge tells you when edits are waiting to sync, two open tabs no longer double-send the same queued item, the queue retries automatically when the server returns, signing out offline stays in the app with an explanation, never-cached pages show the offline screen instead of a cached Today, and Settings forms submitted offline keep your typed values.
- **Pages save and undo without losing work.** Renaming a page groups your typing session into one Undo step, keeps body edits intact, and updates search; Move up/down has Undo; saving from two tabs respects revisions and Retry after a lost reply no longer throws false conflicts; leaving a page with failed unsaved changes warns you first. New pages focus the title right away (Enter jumps into the body), Escape closes menus cleanly, keyboard navigation works in the local graph, and Copy link only says "Link copied" when the clipboard write actually succeeds.
- **Databases handle edits across tabs and errors.** Two tabs editing the same cell no longer silently overwrite each other (the second tab keeps its draft and offers Reload), Tab and record-page navigation queue cell saves per row, failed saves keep your draft with Retry, changing a view setting no longer clobbers another tab's filters, failed loads show Retry instead of an endless skeleton, and filtered/sorted views refresh after inline edits.
- **More actions support Undo.** Deleting a database row, archiving/trashing/pinning a Keep note, ticking Done on an in-app reminder (including repeating items), and mobile Quick add now join the undo journal; a conflicting undo entry retires itself so earlier actions stay reachable.
- **Planner, repeats, item sheet, and printing.** Repeating `/both` entries show once on Today; dragging a second empty slot on Week no longer crashes or closes the popover mid-typing; repeating splits keep deleted dates, avoid overlapping duplicates, and ask scope when moved from Today; double-clicking a repeating block square ticks once; item history shows owner-local days and renamed type labels; 7-day print fits on one A4 page and omits hidden types.
- **Phone ergonomics and layout.** The mobile `+` Add sheet remembers your unfinished Plan or Quick note draft across closes/reloads (with a Clear button, cleared on sign-out); Duck Pond's `+` button has crisp contrast in light mode; key phone controls meet 48 dp targets; 320 px / 200% font layouts stay readable (quick-add placeholder, Slipped card, reminder snackbar, scrollable page editor toolbar); narrow desktop headers stay on one row with hover tooltips on shortened pinned titles, and wide page tables scroll sideways cleanly.
- **Backup, rollback, and hardening.** Pre-migrate backups write to `data/pre-migrate`, `restore.sh` recreates the container from `.env` cleanly on rollback, and a hardening pass covers server and client paths.

### What is not in this release

- **Database column menu improvements on phone** (`#541`) and **large-dataset planner loading/speed work** (`#546`) are deferred to a later release.
- **Region date/time formatting across all screens** (`#548`), **phone parity additions** (editing planner blocks, "Turn into" for page blocks, phone type filter `#553`, creating item types on phone `#606`), and **v4.0.0 re-audit polish/follow-up bundles** (`#549`–`#552`, `#554`, `#555`, `#557`–`#559`) are deferred.
- **Android shell fixes** — offline `Try again` reload (`#564`), cold-start Back on Add sheet (`#585`), main-frame 404 showing offline page (`#604`), and OS notification permission status (`#623`) — are not in this release.
- **Duck Pond header SSR flash** (`#572`), remaining parts of **Undo gaps** (`#542`) and **Duck Pond polish** (`#544`) remain open for follow-up.
- **Timed items on the day grid** (`#556`): closed by owner decision to keep timed items in the list only.
- Verified: 980 unit tests (1 skipped), 544 desktop e2e, 688 phone e2e runs (351 phone + 337 landscape, 14 skipped) — 0 failed, 0 flaky. No deployment or live data touched.

## v4.0.0 (2026-12-02) — the planner, Keep and wiki release: every v3.2 + v3.3 + v4.0 feature in one version, migration (0011, 0012)
Back up first (`sudo ./backup.sh`), then unpack `deploy-v4.0.0.tar.gz`, set `APP_VERSION=4.0.0` in `.env` and run `docker compose pull app && docker compose up -d app`. First boot runs **migrations 0011 + 0012** (seconds). `/healthz` should report `"version":"4.0.0"`; if the app does not start or health is 503, restore the backup. Migrations are forward-only, so rollback = set `APP_VERSION=3.1.2` **and** `sudo ./restore.sh <the pre-upgrade backup>`. Android: `life-tracker-4.0.0.apk` on the release; installed apps offer it as an update.

- **Planner actions + Slipped.** One Postpone list — Today · Tomorrow · Next weekday · +1 week · Pick date… — beside the date on desktop and in the phone row sheet; `Skip this one` on a repeating occurrence writes one excluded date. Postpone keeps the time, moves a multi-day span and detaches an occurrence; Skip cancels that occurrence's reminder. Undo restores the date or the occurrence. An overdue one-off item (and an overdue from-completion series) appears in a collapsible **Slipped · N** strip on Home and Today, with the same actions and `Move all to today` as one undo batch.
- **Repeats that count from when you finish.** The Repeat box gains `Next one counts from` → `Scheduled date` (default) / `When I finish it`, for daily or monthly rules with an interval and no end date/count. The series shows only its next date; marking it done files a history copy dated today and moves the series forward, with reminders recalculated. A normal repeat's series resets to `todo` after one occurrence is finished. Undo restores the old date and removes the copy.
- **Month calendar switch.** Settings › Item types has a `Month calendar` switch per type. Turning it off hides that type from the Month grid and the phone month only — Week, the day planner, Today, widgets, due chips, Slipped, digest, ICS and search still show it, and its reminders still fire.
- **Timetable: repeating planner blocks.** A planner block can repeat (block menu → Repeat + Ends after N times / on a date), e.g. a 3 pm–5 pm class every Friday for 14 weeks. Blocks never show on the Month calendar, so a timetable keeps it clean. Each date can be ticked, moved or deleted on its own, from that date on, or for the series (This one / Following / All, with Undo); a block reminder follows the series. Quick add: a repeat with a time and no `/calendar` makes a repeating block; `/both` repeats the block as well as the item. No migration (the `blocks.rrule` / `exdates` columns already existed).
- **Item types are yours.** Any type can be deleted, the five starting ones included; its items and blocks move to the type you pick (or No type), with one Undo.
- **Print a date range.** Desktop `/week` `⋯` → `Print…` opens a print page with From / To (up to 42 days). Each 7 days prints as one A4 landscape sheet in the type colours; the hours run from the earliest start to the latest end in the range, so empty mornings and evenings are not printed. No entry on phone.
- **Calendar feed (ICS).** Settings › Calendar feed makes one read-only URL (shown once) with Copy · Rotate · Turn off. It serves your own default-calendar items from 30 days back to 365 days ahead, repeats as `RRULE` + `EXDATE`, private items as `Busy` with no description. Public `GET /cal/<token>.ics`, rate-limited per IP, read-only, no outbound calls and no shared calendars; any bad or rotated token is the same 404.
- **Calendar import (ICS).** Settings › Import takes a `.ics` timetable or Google/Outlook export up to 1 MB, previews `N events · M repeating · K skipped` with a plain reason per skipped event, lets you choose a type and imports in one transaction. Re-importing matches by UID and updates title/time/rule; a UID missing from the file is left alone. One Undo entry removes inserts and restores updates. Over 2 000 events is refused.
- **Daily agenda digest.** Settings › Notifications gains `Daily agenda` (Off, or a time). At that local time the app sends one push — `4 items · 2 blocks · first 09:00` — through the existing push services, and nothing when the day is empty; it respects Planner notifications. The Android app also sets one exact digest alarm from `/api/native` and re-adds it on each sync and boot.
- **Voice note, Android only.** The Keep quick-note composer has a mic button on the Android app (the web app has no mic button). The APK now asks for the `RECORD_AUDIO` permission on the first mic tap: "Speech is turned into text by Android's speech service, on your phone when it can." "Life Tracker only listens while this button is on." Text is inserted at the cursor; nothing is recorded, stored or uploaded. The owner's real-phone dictation test is still outstanding, so this release does not claim it works on a device.
- **Type starter pack.** Settings › Item types → `Add a preset` offers Class (off the Month calendar), Errand, Health, Chore and Study, each with its colour and quick-add slug; disabled at the 10-type cap and a name already on the account is marked.
- **Keep Trash restore** works again for the owner (`/keep?scope=trash` → Restore), and **phone copy** no longer shows desktop keyboard hints: `Ctrl`/`Click`/`Esc`/`PC view`, the QuickAdd footer and the `N` shortcut only render for a precise pointer (mouse/trackpad).
- **Phone tap shields.** Rapid taps after "Save note" no longer reach the row revealed underneath, and rapid taps on a Today status square no longer change a different row (Home, Today and the item sheet tick once). Deliberate deletes keep their Undo.
- **Pages: icon, duplicate, cover.** Every page can carry one emoji from a curated set (button left of the title on desktop, page `⋯` on phone), and an uploaded image as a decorative cover (180 px banner, 120 px phone, hover/tap Change · Remove). `Duplicate` copies a page with new block ids and rebuilt links, directly below the source; a shared page's copy belongs to the duplicator at their root with no shares, and a database block is copied as schema only (no records). Duplicate and icon/cover changes have Undo.
- **Pages: blocks, links and backlinks.** `/callout` (4 tones + emoji), `/toggle` (saved open state) and `/toc` (live H1–H3 list) join the editor; `[[` opens the page picker with Recent and search, `+ Create page` makes a child and links it, and `Link to page` opens the same picker. `Linked from (n)` lists the pages that link here — one row per source, snippet included, archived sources greyed — and never shows a page the viewer cannot open.
- **Pages: local graph + templates.** Page `⋯` → `Local graph` draws this page plus one or two hops in a dialog (phone: full-screen sheet), following link and parent edges; a shared page shows only the viewer's own linked pages. `Make template` takes a page out of the sidebar but keeps it searchable; `New page ▾` and the phone Add sheet list templates and five starter pages — Log (table + calendar), Board, Collection (gallery), Schedule (calendar), Directory (table) — each with a one-line "use it for", each creating a normal independent copy with Undo.
- **Pages: Markdown import and export.** `Import Markdown…` (page `⋯` and `New page ▾`) takes a `.md` file or pasted text, explains the format, and gives a copyable prompt that makes ChatGPT, Claude or another app write your notes in it. It previews the `#` page tree and imports it under a chosen parent in one transaction, mapping headings, lists, to-dos, quotes, callout tones, fenced code, rule/tables, `<details>` toggles and `[[Title]]` links; `[[Title]]` that does not exist stays text. `Export Markdown` downloads one `.md` (or one parent-first file with sub-pages), with `[[Title]]` links, callout keywords, `<details>` toggles and a database snapshot of the first view. The `Imported N pages` toast Undo trashes everything the import created; export writes nothing.
- **Pages: block handles and to-do reminders.** Hover `⋮⋮` on a top-level block opens Delete · Duplicate · Turn into · Colour (callouts) with a keyboard path, drag moves blocks with a drop line, and Shift+click / Shift+↑↓ selects a range with a Delete · Duplicate bar (phone: long press selects). Any owner page to-do can carry exact-time reminders with a `🔔 Fri 09:00` chip; ticking or deleting the to-do cancels them.
- **Databases: board, calendar and gallery views.** `+` offers Table · Board · Calendar · Gallery. A board groups by a select property with drag, card `⋯` → `Move to`, `+ New` and Undo; a calendar picks a date property, shows records on their stored days and creates one from the `+` in a day's corner; a gallery shows page-cover cards at S/M/L with two chosen properties. Every view keeps its filter and sort, asks for 500 rows and says `Showing N of M`; record pages never leak into the planner. One toolbar holds the views and Filter · Sort · Property · Columns · ⚙ · New record; rename/delete view live in ⚙; row Open/✕ show on hover.
- **Safe auto-upgrade.** Before any migration runs on a database that holds data, the app writes a checked copy to `data/backups/pre-migrate-<NNNN>-<time>.db`. If that copy cannot be written and checked, it refuses to migrate and stays on the old schema. So a server that pulls releases on its own still has a rollback point (`restore.sh` takes the `.db`).
- **Duck Pond look (optional).** Settings › Preferences › `Look`: Classic (default, unchanged) or Duck Pond: a yellow header band with a wavy edge, Fredoka / Lilita One type, ink outlines and a duck mascot. The duck sits in the header, perches on the Home month card with what is left today, and shows in toasts and on the error page. It is set per device and is cosmetic only.
- **Clearer screens (UX audit #532–#536).** Pages, databases, the planner, Keep, Settings and sign-in now say what they are for and what to do next. Changes include:
  - Empty states with one action, and skeletons while a database loads.
  - Plainer words: `New` and `+ Column` instead of record / property; `Save as template`; `Move to Trash`; `My templates` / `Ready-made templates`.
  - Days left in Trash.
  - One-click `Add a Status column` / `Add a Date column`.
  - Busy labels on sign-in and sign-up, and Show password.
  - An error page with Try again.
  - Press feedback on every button.
  - Toasts that pause while you hover them or the tab is hidden; error toasts stay 8 s.
  - Desktop-only tips hidden on phone.
  Full list: `docs/v4/UX-AUDIT.md`.
- **Owner review fixes (2026-12-01).** A database block can no longer vanish from a page: a click inside it plus Backspace/Delete/typing used to replace it (records stayed, but the page lost them); now only the block menu removes it, after a confirm. The `/` and `[[` menus scroll with the arrow keys; the editor hint names `[[`; the page header lines up (icon, then `Add icon · Add cover`, then the title) and a cover no longer pushes `Add icon` up. A repeat's end is set in one place (`Repeat ends`; `Custom…` sets only the pattern) and rule edits queue; the multi-day field is `Last day`.
- Owner-review round verified locally (2026-12-01): lint + types, 943 unit, 512 desktop e2e on four clean shards, full phone + landscape run with its 14 failures fixed and those specs re-run green; a monkey test of random clicks + keys inside a database block no longer removes it. Real-data migration rehearsal still owed.
- Verified (R1): 944 unit tests, 510 desktop e2e, 650 phone e2e runs (332 phone + 318 landscape, 14 skipped), migrations on an empty DB + an upgraded v3.1.2 copy + a new seed, Android build and production smoke on the R1 site gate. No deployment or live data touched.

## v3.1.2 (2026-11-24) — bug-fix patch: offline data loss, repeat rules, phone + desktop accessibility, no migration
Back up first (`sudo ./backup.sh`), then set `APP_VERSION=3.1.2` in `.env` and run `docker compose pull app && docker compose up -d app`. Rollback is `APP_VERSION=3.1.1` plus `up -d`; no database migration and no restore needed. `/healthz` should report `3.1.2`. Android: installed apps offer the 3.1.2 APK update.

- **Offline + sign-out no longer lose edits:** a failed sign-out keeps queued edits (#313); sign-out waits for a pending notes autosave (#288); a lost reply or Retry no longer duplicates a Keep note (#308, #309); an offline note edit that lost to a newer server copy is saved as "(offline copy)" instead of reported as sent (#304); offline image attach says why it failed (#311); Home ticks and desktop quick add queue offline (#277); quick add typed when the session expired is kept and sent after sign-in (#305).
- **Repeating items:** "On date" end no longer cuts a series to one, an end before the start is refused, clearing a repeat after a tick and made-up `@date` links behave, "this and following" keeps relative reminders (#296, #295); a "This and following" edit no longer shows "Not found", and Undo puts the open item back on the original series, also after a reload (#362, #278); toast Undo after a tick or split no longer ends on "Not found" (#375); Back closes the Custom repeat panel first (#294).
- **Undo on phone:** ticking or editing in the item sheet or on Today shows the Undo snackbar (#293, #310); the "Undid" note has no `Ctrl+Z` hint (#363).
- **Quick add + reminders:** phone Add uses the day on screen (#290) and shows warnings such as an expired `/remind` (#291); emoji at the title cap are never split (#306); an impossible reminder time is refused and old bad rows no longer crash the item page (#287); Help › Quick add explains `every …`, `until <date>` and `for N weeks` (#303).
- **Phone:** Week and Month `⋯` › Done ticks the row again (#324); Keep checklist rows move and indent from a tap on the handle, 48 dp targets in the Add sheet, Keep checklist, database and graph list (#285); page pin/unpin toast says what happened (#348); long titles wrap (#289); slash menu and link picker stay above the keyboard (#282); overnight blocks show on the next day (#292); no desktop wording in Preferences (#301) or graph legend, stale "Offline" status clears, 404 title (#286); broken image previews show a filename card (#312); double tap on New page makes one page (#307); Back closes the welcome tour (#300).
- **Desktop accessibility:** dialogs keep focus and Escape closes the top one (#279); checklist Tab no longer traps focus (#281); accessible names contain visible text, external links are underlined (#284); database view filter/sort crash fixed and tablist/names valid (#297); tinted notes readable in dark (#299); 24 px targets in repeat controls, breadcrumbs and palette (#283); 24 h regions show 24 h times (#298); tour Quick add step points at the real button (#280).
- **Docs:** status/release tables, quick add grammar, product docs, ADRs, ops handoff, release checks, install steps and known issues match the shipped code (#272–#276, #302, #303, #364).
- Verified: 399 unit tests, 45 desktop e2e, 314 phone e2e, Android emulator smoke, per-issue repro pass (`docs/v3/QA-RUN-2026-11-23.md`). No deployment or live data touched.

## v3.1.1 (2026-11-20) — remove the mistaken timetable page, no migration
Back up first (`sudo ./backup.sh`), then set `APP_VERSION=3.1.1` in `.env` and run `docker compose pull app && docker compose up -d app`. Rollback is `APP_VERSION=3.1.0` plus `up -d`; no database migration and no restore needed. `/healthz` should report `3.1.1`.

- Removed the separate read-only `/timetable` page and its header, Week and More links (#270). The repeating-item rules and the item sheet already show the same event repeating; no other feature depends on the page.
- Kept the useful parts of the same QA work: repeat-end row (Never / On date / After N times), plain-language rule text, quick add `until <date>` and `for N weeks|months`, Keep restore, palette quick add, Duplicate actions, accessibility and layout fixes.
- Verified: 386 unit tests, 28 desktop e2e, 246 phone e2e, local desktop + Android smoke checks. No deployment or live data was touched by the release pipeline.

## v3.1.0 (2026-11-20) — QA-loop fixes, timetable, accessibility, no migration
Back up first (`sudo ./backup.sh`), then set `APP_VERSION=3.1.0` in `.env` and run `docker compose pull app && docker compose up -d app`. Rollback is `APP_VERSION=3.0.0` plus `up -d`; no database migration and no restore needed. `/healthz` should report `3.1.0`.

- Repeating items: notes edits now ask This / Following / All; exact-time reminders advance with the series (#243, #261).
- Quick add understands `until <date>` and `for N weeks|months`, writes `UNTIL`, and strips those words from the title; ordinary titles like "weekly report" stay intact (#262, #268). Full grammar: BUILD-NOTES § Quick add (N).
- Repeat row exposes Never / On date / After N times, and a read-only `/timetable` screen shows a 26-week class term with week and class jumps (#263). Far-future dates no longer 500 (#267).
- Keep Trash restore works for the owner (#244). Ctrl+K → Quick add works; blocks and items have a click/keyboard Duplicate action (#250, #251).
- Accessibility and layout: combobox/meter/label names, dark link contrast, 24 px calendar targets, eight colour names, full-width Pages and Keep, aligned separators, clearer no-time error (#245–#249, #252–#260).
- Verified: 386 unit tests, 28 desktop e2e (axe light/dark), 246 phone e2e, two full desktop + Android runs, and a two-pass security/bug audit.

## v3.0.0 (2026-11-18) — mobile overhaul + repeating items + security hardening, migration (0009, 0010)
Back up first (`sudo ./backup.sh`). Upgrade steps: SERVICE-HANDOFF §5 "v2.0.4 → v3.0.0".
- Hardening across push, sign-in, shared pages, upload limits, backups and the Android app (issues #22–#59).
- **New installs start invite-only.** Existing installs keep their sign-up mode.
- Settings › Users: **Disable** a member.
- New optional env: `UPLOAD_QUOTA_BYTES` (default 2 GB per person). Backups can be encrypted with `age` (SERVICE-HANDOFF §5).
- **Owner test fixes** (issues #61–#86):
  - Pages: Ctrl+Z works after toolbar clicks · wider page, bigger text · readable code blocks/links in dark.
  - Header: pinned pages without the icon, faint `|` between.
  - Keep: big note editor on PC · no browser form history · N no longer opens over a note · checklist rows drag to reorder, drag sideways to indent (phone: no button rows).
  - Calendar: names on two lines · delete ✕ visible in dark · ticking pops only that box.
  - Quick add: no /type = **No type** (no more Event default; ★ removed) · drag popups and phone Add look and work like N, with live slots incl. reminders · `/` list opens above the phone keyboard.
  - Phone Today: "To do today" card gone · hold a timeline item to delete (Undo).
  - Android: "To do today" widget removed (6 widgets).
  - Settings › Users: storage each person uses.
- **Phone system bars (#114):** browser bar and Android status / navigation bars follow Light, Dark and Auto; screen edges (cut-outs, gesture bar) respected.
- **App shortcuts + share (#117):** long-press the app icon for Add item, New note, Today; share text or a link into Life Tracker = a new Keep note to edit.
- **Reminder actions (#112):** Done · Snooze 10 min · Tomorrow on Android notifications, web push and the in-app reminder; tap opens the item sheet. Android: works offline, sent when back.
- **Open instantly offline (#105):** last-seen screens open with no signal; planner adds, ticks and edits wait ("Waiting to sync") and send when back. Clash: the server wins if it changed later, else the latest edit wins. Sign-out wipes the cache.
- **Repeating items & default reminders (#72, #73):**
  - Repeat daily, weekly, monthly (day of month or Nth weekday), yearly or custom weekdays (`every day`, `every weekday`, `every mon,wed,fri`), with optional end date or count.
  - Ticking one occurrence detaches that date as done; future ones stay to-do. Edit / delete asks: **This item**, **This and following** or **All items**.
  - Relative reminders fire before each occurrence; a reminder's Done ticks only that occurrence. Settings › Preferences: **Default reminder on new items**.
  - **Migrations 0009 (`users.hints_seen`) + 0010 (`users.default_reminder`)**: forward-only add-column. Back up first.
- **Fixes after review (#155–#211):**
  - Repeating items: "this and following" keeps the count and deleted dates · moving a series' date moves its weekday / day of month · no duplicate rows from Undo or a second tick · offline edits keep the scope you picked.
  - Reminders: notification Done / Snooze / Tomorrow keep a repeating chain going · every-2-years reminders advance · changing timezone moves reminders · missed reminders show one after another, none lost.
  - Offline: queued changes wait through a sign-in or server error instead of being dropped · offline copies expire (14 days), are capped and wiped when the session ends · Back on a failed note save keeps it on the device · item notes typed offline wait too.
  - Keep: nested checklists keep saving · Unarchive's Undo works.
  - Server: upload quota can't be beaten by a wrong size or parallel uploads · new database records show their values · an owner saving a shared page keeps the editor's images · restoring a page tree keeps it a tree · overnight blocks count on both days.
  - Android: signing out removes alarms, notifications, cached data and widget contents.
  - Backups: install paths with a quote refused · uploads archive checked before anything stops · a failed restore puts the old DB back.
- **Phone polish (QA loop #221–#232):** one Back from a page opened in the account menu · hold a Week row lifts it (no link preview) · 48 dp menus, `/` options, dialog fields, search rows · long titles stay in their cards · Keep tip on screen · long notes don't drag the sheet · tour step count · first tap after a swipe works.
- **Android sign-in:** a wrong password now says so (was "Can't reach Life Tracker").

## v2.0.4 (2026-11-14) — widgets v2 + phone fixes, no migration
From v2.0.x: pull the new image. The Android app offers the update by itself.
- **7 widgets**, all following Light / Dark / Auto and looking like the app: Today timeline (scrolls to now, tick things off), Keep (scroll your notes, + bottom-right), Now and next, Quick add, To do today, Countdowns, Week ahead.
- **Today:** ticks visible again · current row highlighted across · "Back to now" gone · easier ‹ › buttons.
- **Keep on phone:** note fills the screen, tools at the bottom · back / edge swipe closes the note and stays in Keep.
- No blue tap flash · snappier feedback (done pop, tick draws in, small vibration) · bigger touch targets.

## v2.0.3 (2026-11-14) — Android app, no migration
From v2.0.x: just pull the new image. The app needs this server (it reads the new `/api/native`).
- **Android app:** `life-tracker-2.0.3.apk` on this release. The site in an app, plus:
  - **Widgets:** Today timeline (from now on, `+` = quick add) and Keep notes (`+` = new note).
  - **Reminders ring on the phone** as alarms, app closed or not (no Chrome push needed).
  - **Updates itself:** asks when a newer version is out; Settings › Help › Check for updates.
- Today: past rows no longer fade their time label (hard to read).

## v2.0.2 (2026-11-14) — phone + push fixes, no migration
From v2.0.x: just pull the new image. From v1.1.0: go straight to 2.0.2 (same steps as 2.0.0, SERVICE-HANDOFF §5).
- **Push on Android Chrome:** sent as high priority (sleeping phones held it before) · repeat reminders alert again · PNG icon · the app re-sends this device's push link on every open (server lost it, or VAPID keys changed) · Send a test says why it failed · sign out turns push off on that device.
- **Phone header:** one row (logo · Search · theme · avatar), scrolls away · account menu opens on top.
- **Bottom bar:** real icons (More had none).
- **Today:** timeline starts at the top (first row / now) · current block no longer a white panel · past blocks stay readable.
- **Keep:** title + New note, full-width search, one swipe row of chips, 2 columns · **Shared with me** = shared notes as normal cards ("from X · view only").
- **Pages › Shared with me:** inside Pages with the page tree (old `/shared` forwards there).
- **Settings on phone:** sections = swipe chips, scrolls to the end, wide tables scroll in their card.
- **More:** Pinned pages · Browse · App, like the wireframe.
- Reminder links: block opens your local day (was the UTC day) · archived note opens in Keep archive.
- 404 / error page = card + Go home.

## v2.0.1 (2026-11-14) — fixes, no migration
From v2.0.0: just pull the new image. From v1.1.0: go straight to 2.0.1 (same steps as 2.0.0, SERVICE-HANDOFF §5).
- **Pages look like the wireframes:** page list with New page button, pin icons, tools list · page bar = path · save state · Pin · Share · ⋯ · text in a centred column (database pages full width) · tidy editor spacing, to-do boxes in line, calmer `/` menu.
- **Graph:** nodes were giant circles (graph library default) → normal size, every node named, readable in dark mode.
- **Header pins:** Settings › Preferences › Header pins = reorder (↑ ↓) + Unpin.
- **Phone All pages:** search by title + 5 recent pages.
- **No visible scrollbars** anywhere (scrolling still works).
- Grey helper text was showing in full ink in some places → now grey.
- Pin and Share moved from the page ⋯ menu to the page bar.

---

# v2.0.0

Caveman doc. From v1.1.0. **Migration release** (0003–0008, forward-only). Back up before you pull.

## New
- **Item types** you own: rename, recolour, add up to 10 (5 built-in kept, same data). ★ default type, "counts down" flag. Type bar hides types per person.
- **Preferences**: theme Light / Dark / Auto (by time), timezone, region (week start, 12/24 h), quick-add target, block length. Visible hours follow you to every device.
- **Undo** (Ctrl+Z / toast) for most changes. **Alt-drag** copies a block. Every drag has a button (Schedule…, Start/End).
- **Keep**: notes + checklists (nest 4), images, labels, binders, colours, pin, archive, Trash 30 days, search, Select mode.
- **Pages**: tree, block editor (`/` menu, tables, images, files, to-dos, links to pages), pins in the header (3), archive + "not opened in 90 days", Trash 30 days.
- **Databases** on pages: 8 property types, table view, sort + filters, saved views, records open as pages.
- **Graph** of linked pages (with list view).
- **Ctrl+K** search across Keep, Pages, items + actions.
- **Reminders**: `/remind 1d 2h` in quick add, on items/notes; in-app always, Web Push when the server has VAPID keys.
- **Sharing**: share one page or note with a person (view / edit), revoke any time. "Shared with me" page. Calendar sharing by code unchanged.
- **Phone**: bottom bar, Today (Now card, no-time list, timeline), + Add sheet, Keep, read-first Week + Month, More.
- **PWA**: install to home screen, offline page, offline badge, Keep edits wait offline and send later (clash = both copies kept).
- **Welcome tour** for new accounts (existing accounts skip it) + Settings › Help.
- **Old v1 data** (lists, people, ideas, places, goals, workouts): Settings › Account › "Bring them into Keep" (once, originals kept).

## Changed
- Existing users keep their theme (as a fixed Light/Dark); no tour for them.
- Planner blocks are a focusable group (screen readers), active nav pill readable in dark mode, other-month days readable.
- Request bodies over 1 MB refused (uploads: 25 MB).

## Ops (details in `docs/SERVICE-HANDOFF.md`)
- **Migration** on first boot: 6 SQL files, seconds on a few-MB DB. Rollback = v1.1.0 image + restore the pre-upgrade backup.
- New optional env: `UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`, `JOBS_ENABLED`, `REMINDER_POLL_INTERVAL_MS`. All unset = works, push off.
- New data: `data/uploads/` (files). `backup.sh` / `restore.sh` now include it.
- New outbound: HTTPS 443 to browser push services, only with VAPID keys.
- `/healthz` adds `jobs` and `reminderBacklog`.
- Still one replica (the reminder runner must not run twice).

## Not in v2.0 (→ v2.1)
Live co-edit (a clash shows "changed elsewhere", text kept) · Google Keep Takeout import/export · board/calendar/list/gallery database views · 2-hop local graph · reminders on page to-dos · swipe gestures (shipped in v3.0.0).

## Known limits / not verified
- Web Push tested on Edge (spike) only; Chrome/Android/iOS and from the homelab through the tunnel = check after deploy.
- Uploads on the real read-only container: covered by design (temp dir on the data volume), not run in Docker on the dev PC.
- Migration rehearsed on a built v1.1.0 DB (`tests/unit/rehearsal.test.ts`, in CI) and on an anonymised copy of the dev DB; **not on a copy of the live backup** (owner's call). Take the backup before pulling.

## Tests at release
Unit 340 · e2e 25 (incl. axe sweep, v1 regression) · lint + types clean · CI green on every phase PR (#5–#14).
