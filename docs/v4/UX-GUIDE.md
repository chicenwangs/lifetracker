# UX / UI guide — Life Tracker

Owner's 16 reference reels (2026-12-01), merged into one checklist. Caveman style. Paraphrased, not copied.
Source note: Instagram serves captions only. Reels 2, 4, 5, 6, 8, 9, 16 list their rules in the caption (used below).
Reels 1, 3, 7, 11, 13, 15 have no list in the caption; 10 and 12 are gated behind a comment; 14's caption is a
3-step "unslop" list. Video-only content is not in here.

## 1. Laws (why people act the way they do)
- **Aesthetic-usability**: good-looking feels easier. Polish is not optional.
- **Jakob's law**: people expect us to work like apps they know (Notion, Google Calendar, Todoist). Copy patterns.
- **Recognition over recall**: show the choices; never make people remember syntax (`/`, `[[`, quick add).
- **Paradox of the active user**: nobody reads docs first. Teach in context: hints, empty states, first-run tips.
- **Progressive disclosure**: essentials first, advanced behind ⚙ / ⋯ / "More".
- **Hick's law**: more choices = slower. Cut menus, group the rest.
- **Miller's law**: about 7 things at once. Chunk.
- **Cognitive load**: remove effort that does not help the task.
- **Default effect**: people keep the default. Pick good defaults.
- **Fitts's law / bigger hit areas**: big, close targets. Hit area may exceed the visual (pseudo-element). 24 px desktop, 48 dp phone.
- **Doherty threshold**: answer within 400 ms or show progress.
- **Postel's law**: accept messy input (quick add), store clean output.
- **Proximity / common region / similarity / uniform connectedness**: grouping by space, boxes, look and lines.
- **Von Restorff**: the one different thing gets noticed. One primary action per view.
- **Serial position**: first and last items are remembered. Put key actions at the ends.
- **Zeigarnik / goal-gradient**: show progress and what is left (counts, "3 of 5").
- **Peak-end**: finish flows well (clear success, undo, next step).
- **Tesler**: complexity can only move. Move it into the app, not onto the user.
- **Pareto / Occam**: polish the 20 % used most; prefer the simpler option.
- **Frequency of use**: the more often used, the less it should animate.

## 2. Motion
- Keep UI motion short: under 300 ms; 150 ms for presses.
- Ease-out for entering, ease-in for leaving; never linear for UI.
- Entrances: from scale 0.97 + opacity 0. Never from scale 0.
- Pressed buttons: scale 0.97, 150 ms ease-out.
- Animate `transform` and `opacity`, never `top/left/width`.
- Steppers / pages: slide in from the direction of travel, not a crossfade.
- Accordions / toggles: animate height (`interpolate-size: allow-keywords`).
- Wrong input: shake the field ~360 ms and mark it red.
- Theme switch: turn transitions off while the theme flips.
- Tooltips: delay only the first; the next ones show at once.
- Drags / flicks: hand off to a spring that keeps release speed; resistance past the ends.
- Staging: one thing moves at a time; draw the eye to it. Small anticipation and follow-through read as "alive".
- Respect `prefers-reduced-motion`.

## 3. Type
- Fluid headline size with `clamp()`.
- Tabs: reserve bold width so selection does not shift layout.
- Buttons/labels: optically centred text (cap-height trim where supported).
- Underlines: `text-underline-offset: 0.2em`.
- Card titles: clamp to 2 lines. File names: middle-truncate, keep the extension.
- Curly quotes and apostrophes. Small caps for acronyms. `hyphens: auto` in narrow columns.
- No orphans in headings (`text-wrap: balance`), `text-wrap: pretty` for body.

## 4. Colour and surfaces
- Tinted neutrals (grey with a hint of the brand hue), not pure grey.
- Gradients: few, subtle, same hue family.
- Dark mode: theme set before first paint (no flash).

## 5. States (where apps "stop talking")
- **Empty state**: say what this is, why it is empty, and the one action to start.
- **Loading**: skeletons that hold layout; never a blank area.
- **Error**: what happened + Retry. Never an endless spinner.
- **Busy button**: disable it and change its label ("Saving…").
- **Forms**: Enter submits; validate on blur/submit, live only after an error showed.
- **Toasts**: pause on hover and while the tab is hidden; always offer Undo for destructive acts.
- **Images**: fixed aspect ratio, no layout jump.
- **Anchors**: `scroll-margin-top` = sticky header height.

## 6. Nav
- One clear primary nav; phone = bottom bar where the thumb is.
- Current place always visible (active tab, breadcrumb).

## 7. Not slop (how AI-made UI gives itself away, and the fix)
- Stacking trends (glass + glow + gradient text + emoji headings + everything rounded) reads as slop; one or two is fine.
- Fix: pick fonts and colours on purpose, keep a small design system, match a reference app's restraint.
- "Done" is not "good": every screen needs a point of view — what is the one thing it is for?

## 8. Applying it here (checklist per screen)
1. What is this screen for, in one line? Is that line on the screen for a first-time user?
2. Empty, loading, error, offline, read-only: each says something useful.
3. One primary action, visually distinct.
4. Every hidden gesture/shortcut has a visible path or hint.
5. Press feedback < 150 ms; entrances < 300 ms; reduced motion respected.
6. Labels say what happens, not what the code calls it ("New record" → "New").
