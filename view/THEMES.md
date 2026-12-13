# Themes

The look of Wavehouse comes from one list of named values: colours, sizes, corners, line
thicknesses, the font. A theme is a data file with that list. Nothing in the screens' code has a
colour of its own; it asks for a value by name.

There is no theme picker yet. The default theme is applied at start-up, and a theme can be tried
from the browser console (see "Trying a theme").

## Where things are

| File | What it is |
|---|---|
| `data/themes/default.json` | The default theme. Every value, with a line saying what it colours. This is where the look lives. |
| `view/theme.js` | The loader: applies a theme to the page, at start-up and again whenever asked. |
| `view/style.css`, the `:root` block | A copy of the default theme's values. Test pages under `tools/` do not load a theme, and the very first frame is drawn before the file arrives; both use this copy. |
| `view/widgets/dom.js` | `token`, `tokenNumber`, `tokenPx`: how canvas drawing code reads a value. |

## How a theme file is shaped

```json
{
  "format": 1,
  "id": "default",
  "name": "Wavehouse Dark",
  "values": [
    { "name": "accent", "value": "#e8b24a", "about": "The one accent: values, \"on\", the selected thing.", "group": "Accent" },
    { "name": "seq-cell-w", "value": "1.5rem", "about": "Width of one step.", "group": "Sequencer sizes" }
  ]
}
```

- `values` is a flat list. Each entry has a `name`, a `value`, and for people an `about` (what it
  colours) and a `group` (only for reading; the loader ignores it).
- Every value becomes a CSS variable on the page called `--<name>`: `accent` is `--accent`.
- A theme of your own only needs the values it changes. Everything it leaves out comes from the
  default. For such a theme the short form is fine:

```json
{
  "format": 1,
  "id": "teal-night",
  "name": "Teal Night",
  "values": { "accent": "#4cc2b2", "accent-bright": "#8fe3d7", "bg-app": "#0b1012" }
}
```

### What a value can be

| Kind | Examples | Notes |
|---|---|---|
| A colour | `#e8b24a`, `rgba(232, 178, 74, 0.13)` | Anything CSS takes as a colour. |
| A size | `1.5rem`, `2px` | `rem` follows the window (1rem is 12px in a small window, up to 16px in a big one), so prefer it for anything that should grow with the window. |
| A plain number | `1.6`, `0.42` | Line thicknesses in px and strengths from 0 to 1. The `about` line says which. |
| A shadow | `0 0.6rem 1.6rem rgba(0, 0, 0, 0.55)` | A whole CSS box-shadow. |
| A font list | `system-ui, "Segoe UI", sans-serif` | Only fonts the PC already has: no web fonts (project rule 2). |
| Another value | `var(--accent)` | Points at another value, so changing `accent` changes this too. |

## Trying a theme

Open the game, press F12 for the console, and use `GAME.debug.theme`:

| Call | What it does |
|---|---|
| `GAME.debug.theme.names()` | Every value of the default theme, with what it colours. `console.table(GAME.debug.theme.names())` reads well. |
| `GAME.debug.theme.set('accent', '#4cc2b2')` | Changes one value of the theme that is on now. |
| `GAME.debug.theme.apply({ values: { accent: '#4cc2b2', 'seq-cell-w': '2rem' } })` | Applies a theme: the default, with these values over it. It returns how many values were written and an `unknown` list (names the default does not have, so a misspelt name shows). |
| `GAME.debug.theme.apply(await (await fetch('data/themes/mine.json')).json())` | Applies a theme file. |
| `GAME.debug.theme.reset()` | Back to the default. |
| `GAME.debug.theme.current()` | The theme that is on now, as name and value. |
| `GAME.debug.theme.check()` | Compares `default.json` with its copy in `style.css`. An empty list means they agree. |

A theme can be applied as often as you like while the game runs: the page follows at once, every
canvas is drawn again, and sizes are worked out afresh.

## Adding a value

When a screen needs a colour or a size that has no name yet:

1. Pick a name that says what it is for, not what it looks like (`seq-bar-line`, not `grey-4`).
   Values that belong to one screen start with that screen (`seq-`).
2. Add it to `data/themes/default.json` with a `value`, an `about` line and a `group`.
3. Add the same name and value to the `:root` block in `view/style.css`, in the same group.
4. Use it:
   - in a stylesheet: `background: var(--seq-bar-line);`
   - on a canvas: `ctx.fillStyle = W.token('--seq-bar-line');`, a number with
     `W.tokenNumber('--draw-curve-w', 1.6)`, a size in px with `W.tokenPx('--seq-cell-w', 18)`
     (the second argument is used only if the value is missing).
5. Run `GAME.debug.theme.check()`. It must give an empty list. The game also says so in the
   console at start-up when the two files differ.

Canvas code must read values inside its draw function (not once when the file loads), so a theme
applied later shows. `W.token` remembers what it read until the theme changes, so reading a value
for every step of a loop costs nothing.

## What is themed and what is not yet

Fully from the theme: the sequencer (grid, ruler, lane, row menu, the instruments' lines), the
piano roll and its lane (the `roll-` values), the playlist (lanes, ruler, blocks, markers, the
loop: the `pl-` values), the pattern lists and the pattern picker (the group "Patterns", next
part), the mixer and the effects racks
(strips, effect names, the limiter's sign, the EQ picture, the gain-reduction meter: the `mx-` and
`fx-` values), the shared controls (knobs,
faders, toggles, choices, number boxes, meters, tabs, drawing areas, piano strip), every panel
background, line, text colour, accent, modulation colour, track colour, shadow and corner, the
floating windows with their desk and tray (the next part), and the synth window (the part after).

## Patterns, instruments' lines and lanes

A pattern is shown in several places, always with the same looks. Its values are the group
"Patterns" of `data/themes/default.json`; the stylesheet is `view/patterns.css`.

| Part | Values | Notes |
|---|---|---|
| A pattern's own colour | `pattern-default` | A pattern's colour is one of the 12 track colours (`track-0` ... `track-11`), chosen in its menu; new patterns take them in turn. `pattern-default` is for a pattern that was given none. The screens pass the colour on as `--pattern-color`. |
| A pattern in a list | `pat-row-h`, `pat-mark`, `pat-text`, `pat-text-empty` | The round mark is filled when the pattern has notes and a ring when it is empty; an empty pattern's name is fainter. |
| The picked pattern | `pat-picked-bg`, `pat-picked-line`, `pat-picked-text` | The same look in the playlist's pattern list and in the top bar's list. |
| The pattern list (playlist) | `pat-list-w`, `pat-list-w-compact`, `pat-gap`, `pat-items-pad` (each with a `-compact` twin), `pat-drop-line` | `pat-drop-line` shows where a dragged pattern would land. The `-compact` values are used while Compact is on (item 74, below). |
| The picker (top bar) | `pat-picker-w` | |
| The picked pattern's name in a window's head | `pat-chip-bg` | In the sequencer and the piano roll. |
| Blocks of the picked pattern on the playlist | `pl-block-current`, `pl-block-current-w` | A bright line along their top. |
| Two blocks of one pattern over each other | `pl-block-quiet-wash`, `pl-block-quiet-hatch`, `pl-block-quiet-hatch-gap`, `pl-block-quiet-edge` | Item 73, top plays first: the part of the lower block that is quiet (the higher lane plays it) is dimmed and hatched. `pl-block-twice` and `pl-block-twice-ink` (the old "2x" mark) are no longer used. |
| A muted block, a lane's own colour (song format 15) | `pl-block-muted-gray`, `pl-block-muted-bright`, `pl-lane-tint`, `pl-lane-strip-w` | A block muted with the Mute tool is drawn grey (a canvas filter: how grey, how bright). A lane with a colour of its own shows it as a strip down the left of its name and a tint behind the name. |
| A block of an empty pattern | `pl-block-empty-text` | |
| The playlist's lanes | `pl-row`, `pl-row-alt`, `pl-lane-line`, `pl-lane-text`, `pl-names-w`, `pl-names-w-compact` | A lane has no colour of its own: lanes are free. |

An instrument's line in the sequencer (group "Sequencer sizes" and "Sequencer colours"):

| Part | Values | Notes |
|---|---|---|
| The names column | `seq-names-w`, `seq-fold-w`, `seq-knob`, `seq-mix-slot-w`, and the room in a line: `seq-ctl-gap`, `seq-light-gap`, `seq-line-gap`, `seq-line-pad`, `seq-line-end-pad`, `seq-name-pad`, `seq-new-btn-pad`, `seq-roll-btn-w`, `seq-menu-btn-w` | `seq-mix-slot-w` is the room for the mixer number box between the pan knob and the name (the box's own values are the `route-` ones, below). The width of the block of controls is worked out from these in `view/sequencer.css` (`--seq-ctl-w`). Item 74: `seq-names-w` and each room value has a `-compact` twin, used while Compact is on (see below). |
| Compact (item 74) | every `-compact` value above (`seq-names-w-compact`, `pat-list-w-compact`, `pl-names-w-compact`, ...) | One switch, a Compact button in the Sequencer's head and in the Playlist's head, kept on this PC (on at first). While it is on, `.seq.is-compact` and `.playlist.is-compact` point each value at its `-compact` twin (`view/sequencer.css`, `view/playlist.css`); the plain values are the roomy look. Code that measures reads the twin by name (`sequencerPane.js` `layout`). |
| The light (mute) | `seq-light-on`, `seq-light-glow`, `seq-light-off`, `seq-light-edge` | Lit while the instrument plays. |
| An instrument's name | `seq-name-open`, `seq-meter-h` | The name is in `seq-name-open` while the instrument's window is open; a level line `seq-meter-h` high runs along its foot (the meter's own colours). A friend who has the instrument picked shows as a dot (`friend-dot`, as everywhere) at its right end. All three are laid over the name, so nothing moves (item 56, in place of the Tracks column). |
| A step | `seq-cell-w`, `seq-cell-min-w`, `seq-step-h`, `seq-step-gap`, `seq-step-gap-x`, `seq-step-ratio` | A step's cell is `seq-cell-w` wide, but gets narrower in a narrow window (never under `seq-cell-min-w`) so a whole bar stays in view. Item 76: steps stand up: a step takes `seq-step-h` of its row's height and the cell's width less `seq-step-gap-x` at each side; on a tall line it is made shorter so it is never thinner than `seq-step-ratio` (width over height). The cell is narrower than `seq-row-pad-h` is tall. |
| A note picture | `seq-picture-bg`, `seq-picture-line` | |
| The last line | `seq-new-row`, `seq-row-new-h` | |
| A sound being dropped | `seq-drop-line`, `seq-drop-fill` | The line the sound would land on. |

The piano roll's ghost strip (drum hits, or in a drum kit's roll every other instrument, along
the bottom): `roll-ghost-line-h`, `roll-ghost-strip-bg`, `roll-ghost-strip-alpha`.

Values that are no longer used but still in the file, so a theme that names them does not show
up as misspelt: `pl-row-picked` and `pl-quiet-alpha` (the playlist's rows were tracks once).

Taken out: the 14 `clips-` values of the Clips window, which is no longer part of the game. They
are written down, with their values, in `archive/clip-grid/README.md`.

## The mixer tracks, their slots and the mixer number (stage 2b)

The Mixer window shows the master and the 16 numbered mixer tracks as strips, and beside them the
slots of the picked strip (`view/mixerPane.js`, `view/slotColumn.js`, styles in `view/mixer.css`).
The number that links an instrument to its mixer track (on its line in the sequencer and in the
instrument window's bar) and its menu are `view/mixRoute.js`.

| Part | Values | Notes |
|---|---|---|
| A strip | `mx-strip-w`, `mx-master-w`, `mx-strip-pad`, `mx-row-gap`, `mx-head-h` | Skinny (item 54). Top to bottom: its number, its name on its side with a meter beside it, its light, its pan knob, its fader, its slot marks. 16 strips scroll sideways under the master, which stays at the left after the tall meter. |
| The strips' shades (item 88) | `mx-strip-bg`, `mx-strip-bg-alt`, `mx-strip-hover-bg`, `mx-strip-picked-bg`, `mx-strip-picked-line`, `mx-master-bg`, `mx-master-line`, `mx-master-hover-bg`, `mx-master-picked-bg`, `mx-master-color` | The numbered strips take turns between two greys (odd `mx-strip-bg`, even `mx-strip-bg-alt`), the sequencer's way; the master has its own dark steel blue and a blue colour bar (`mx-master-color`, also the master's colour in route lines). Under the pointer and picked (ringed in `mx-strip-picked-line`) win over both shades. The turns are counted in `view/mixer.css` (`:nth-child`: the master is the first strip). |
| Slim strips (item 89) | `mx-strip-w` 2.3rem, `mx-master-w` 3.3rem, `mx-pan-knob` 1.95rem, `mx-cap-w` 1.6rem, `mx-big-w` 4rem, `mx-strip-gap`, `mx-pad`, `mx-more-w` | About a fifth narrower than before (2.9, 3.5, 2.15, 1.9, 4.3rem), so the mixer takes less of the desk: the default layout's mixer is narrower in the l and xl sizes (data/layouts.json) and shows as many strips as before. `mx-more-w`: the strip's menu button over its number. No compact twin: narrower than this the pan knob and the fader cap get fiddly. |
| The name and its meter | `mx-name-w`, `mx-name-gap`, `mx-meter-bar-w`, `mx-name-quiet` | The name runs up its column (read from the bottom up); a track with no name shows "Mixer track N", faint. |
| The fader | `mx-fader-share`, `mx-cap-w`, `mx-cap-h` | The strip fader (`view/widgets/fader.js`, variant `strip`): a cap on a thin line. `mx-fader-share` is a plain number: how tall the fader is next to the name. |
| The pan knob | `mx-pan-knob` | Only the dial; its value shows in its hover hint and at the tall meter. |
| The light (mute and solo) | `mx-light-hit`, `mx-light-size`, `mx-light-on`, `mx-light-glow`, `mx-light-off`, `mx-light-edge`, `mx-light-solo`, `mx-light-solo-glow`, `mx-light-quiet-alpha`, `mx-light-hover` | Lit while it plays, dark when muted, the solo colour when soloed, dimmed when another mixer track is soloed. |
| The master's limiter sign | `mx-limit-w`, `mx-limit-h`, `mx-limit-idle`, `mx-limit-on`, `mx-limit-ink` | A column of its own beside the master's meter, at the top (the master is a little wider for it). |
| The tall meter | `mx-big-w`, `mx-big-bar-w`, `mx-big-scale-w`, `mx-big-bg`, `mx-big-val-bg` | At the left of the strips: the picked strip's level (the dB numbers beside it; a short meter shows fewer of them), its number in its colour, its fader level and pan as numbers in boxes of fixed width. |
| A mixer track's colour | `mx-default-color` | A mixer track has one of the 12 track colours (its strip menu) or none: then this one. The screens pass it on as `--strip-color` (strips) and `--route-color` (the number box, its menu, the effects page line). |
| Who plays into the picked strip | `mx-who-h`, `mx-chip-h`, `mx-chip-font`, `mx-chip-bg`, `mx-chip-wash` | At the top of the slot column, in room of a fixed height: a chip per instrument in that instrument's colour (two rows of two; more than four show three and "+N more"). Every strip's hover hint names them too. |
| A strip nothing plays into | `mx-unused-alpha` | Drawn faint, so the strips in use stand out at a glance (a strip another mixer track is routed into is in use). Its foot and its "goes nowhere" sign stay clear. |
| A short mixer | `mx-name-min-h`, `mx-row-gap-short` | The least height of a strip's name column (in a short mixer the fader gives room first), and the air between the parts of a strip when the strips are under 22 rem tall (that height is written in `view/mixer.css`, a container query). |
| Routes at the foot of a strip (step 53b) | `mx-route-knob`, `mx-route-arrow-w`, `mx-route-arrow-h`, `mx-route-arrow`, `mx-route-arrow-bg`, `mx-route-arrow-line`, `mx-route-arrow-hover`, `mx-route-refused-alpha`, `mx-socket` | With a mixer track picked, the foot of every other strip shows an arrow (it does not go there: a click routes it there too) or a small knob (it does: how much). `mx-route-knob` is also the height of that row, so an arrow turning into a knob moves nothing. A dimmed arrow (`mx-route-refused-alpha`): that route would close a loop. The picked strip shows a dot (`mx-socket`, in its colour) where its lines start. |
| The route lines | `mx-route-lane-h`, `mx-route-line-w`, `mx-route-edge-w`, `mx-route-line-edge`, `mx-route-line-min-alpha` | Curved lines from the picked strip's dot to each of its knobs, in the picked track's colour, running in the room kept under the strips (`mx-route-lane-h`). `mx-route-line-w` and `mx-route-edge-w` are plain numbers (px): the line and the dark edge under it. A line is as strong as its route's amount, never fainter than `mx-route-line-min-alpha`. |
| A track that goes nowhere | `mx-nowhere`, `mx-nowhere-bg`, `mx-nowhere-w`, `mx-nowhere-h` | A small red sign (a ring with a line through it) over the slot marks of a mixer track with no route left: it is silent. `mx-nowhere` also colours the slot column's words then. |
| A strip's slots, as marks | `mx-mark-h`, `mx-mark-empty`, `mx-mark-full`, `mx-mark-off` | Ten small marks along its foot. |
| The slot column | `slot-col-w`, `slot-row-h`, `slot-num-w`, `slot-knob`, `slot-bg`, `slot-empty-bg`, `slot-empty-text`, `slot-line`, `slot-hover-bg`, `slot-picked-bg`, `slot-picked-line` | Empty slots have a dashed edge. |
| Which way the sound runs | `slot-flow-line`, `slot-flow-text`, `slot-foot-h` | The line with an arrow down the left of the slots, and the words above and under them. The words under them say where the sound goes then (the master, other mixer tracks, or nowhere), in room of `slot-foot-h` (three lines; the rest is in their hover hint). |
| Dragging a slot | `slot-drop` (and `mx-drop` on a strip) | A solid ring: it moves into a gap; dashed: it swaps. |
| A compressor in a slot | `slot-gr`, `slot-gr-h` | A thin bar under its name; its controls show the rack's meter (`fx-gr`). |
| The picked slot's controls | `slot-edit-w` | Beside the slot column in a wide mixer, under it in a narrow one. The controls themselves are the effects rack's (`fx-` values). |
| The mixer number box | `route-box-w`, `route-box-h`, `route-box-w-bar`, `route-box-h-bar`, `route-more-w`, `route-bg`, `route-wash`, `route-line`, `route-text`, `route-master-text` | Tinted with its mixer track's colour; "M" (the master) is plain. `-bar` sizes are the instrument window's. |
| Its menu, the effects page line | `route-menu-w`, `route-list-h`, `route-note-text` | |

No longer used, kept so a theme that names them is not called misspelt: `mx-rack-w` (the rack
beside the strips became the slot column), the ten `mx-fx-` values of the effect names that strips
used to show, and since item 54 (the skinny strips) `mx-button-h` (the M and S buttons became the
light), `mx-readout-h` (the level in dB under each fader moved to the tall meter) and `mx-col-gap`
(strips are one column). `mx-limit-h` is in use again: the height of the limiter's sign.

Still written in `view/mixer.css`: the heights at which the tall meter shows fewer dB numbers
(a container query on its scale), the room its numbers leave for the meter's clip light, the
height under which the strips pack closer (22 rem), and the size of the glyphs in the route arrow
and the "goes nowhere" sign (a little under their boxes). How deep each route line dips (the
nearest one shallowest, so many lines fan out without crossing) is worked out in
`view/mixerPane.js` from the room the lane has.

## The desk, the windows and the tray

The workspace is a desk of floating windows (`view/windows.css`). Their values are the group
"Windows" of `data/themes/default.json`. Each part has names of its own, so a theme can paint
them differently:

| Part | Values | Notes |
|---|---|---|
| The desk behind the windows | `desk-bg`, `desk-mark`, `desk-mark-step` | `desk-bg` is used as a whole CSS `background`: a colour now, and the place a later theme puts a picture (`url(...) center / cover`). `desk-mark` is the faint dot pattern drawn over it; `transparent` turns it off. |
| A window's edge and body | `win-bg`, `win-line`, `win-line-front`, `win-line-w`, `win-radius`, `win-shadow`, `win-shadow-front`, `win-behind-wash`, `win-drag-line` | The window in front has its own edge colour and shadow. `win-behind-wash` is a thin veil over windows that lie behind (alpha 0 for none). |
| A window's title bar | `win-bar-h`, `win-bar-bg`, `win-bar-bg-front`, `win-bar-line`, `win-bar-text`, `win-bar-text-front`, `win-bar-sub`, `win-bar-sub-front`, `win-bar-mark`, `win-bar-mark-front`, `win-front-line`, `win-front-line-w` | Front and behind each have a value. The two backgrounds may be any CSS background. `win-front-line` is the thin line along the top of the window in front (the instrument window has it too). |
| The tool row and the buttons | `win-tools-bg`, `win-tools-h`, `win-btn-w`, `win-btn-h`, `win-btn`, `win-btn-front`, `win-btn-hover`, `win-btn-hover-bg`, `win-btn-on`, `win-btn-on-bg`, `win-close-hover`, `win-close-hover-bg` | |
| Moving and resizing | `win-edge-grip`, `win-corner-grip`, `win-guide`, `win-guide-w`, `win-guide-glow` | The grips are how it handles (how wide the band is that resizes), the guide is the line a window catches on. |
| The top bar's window buttons | `win-toggle-on`, `win-toggle-front`, `win-toggle-front-text` | |
| The tray along the bottom | `tray-h`, `tray-gap`, `tray-bg`, `tray-line`, `tray-caption` | `tray-bg` may be any CSS background. |
| A shrunk instrument's bar | `traybar-h`, `traybar-w`, `traybar-min-w`, `traybar-radius`, `traybar-bg`, `traybar-bg-hover`, `traybar-line`, `traybar-line-hover`, `traybar-line-picked`, `traybar-name`, `traybar-sub`, `traybar-stripe-w`, `traybar-meter-w` | The stripe is the track's colour. |
| The column at the left | `side-w` | The sound browser (item 56: the Tracks column that sat above it is gone; its value `side-tracks-max` went with it). |

The instrument window keeps its own bar (the `synwin-` values below) as its title bar; from the
"Windows" group it takes the edge, the shadow, the corners, the buttons and the front line.

Not theme values: how far apart tiled windows sit, how near an edge must be to catch, and the
smallest size of each window. Those are how the desk handles, not how it looks: `gap`, `snap` and
`min` in `data/layouts.json`. The z-order numbers of the frames and the drawn icons of the window
buttons are in `view/windowArea.js`.

## The synth window and the drum panel

Their values are in three groups of `data/themes/default.json`:

| Group | What it holds |
|---|---|
| Synth window (`synwin-`) | The window itself: its bar, the page buttons, the blocks of the Sound page, the modulation band and its tabs, the drag handles of the sources, the foot strip, the hint line, and the Mix, Effects, Routes and Setup pages. Sizes too: the band's height, the foot's, the smallest a picture gets. |
| Synth panel (`synth-`, `filter-`, `env-`, `scope-`, `fav-`) | What is drawn inside: the two filter curve colours, the envelope hover, the scope's trace, the small captions and lines of control groups, how faint a control is while it does nothing. |
| Drum panel (`pad-`) | The marks on the drum pads (`pad-sound`: a pad that plays a sound of the bank, stage 3b). |

**A background of its own for every block.** Each block and zone asks for its own value, even
where they share a colour today, so a theme can paint them differently:

- Sound page: `synwin-bg-sub`, `synwin-bg-osc1`, `synwin-bg-osc2`, `synwin-bg-osc3`, `synwin-bg-noise`,
  `synwin-bg-filter1`, `synwin-bg-filter2` (and `synwin-bg-block` for a block added later).
- Modulation band: `synwin-bg-macros`, `synwin-bg-env`, `synwin-bg-lfo`, `synwin-bg-note`, `synwin-bg-voice`.
- The rest: `synwin-bg` (the ground between the blocks), `synwin-head-bg` (the bar), `synwin-bg-foot`,
  `synwin-bg-mix`, `synwin-bg-mix-filter`, `synwin-bg-mix-out`, `synwin-bg-fx`,
  `synwin-bg-routes`, `synwin-bg-setup`.

These are used as a whole CSS `background`, so a value may be a colour, a gradient, or later a
picture (`url(...) center / cover`). Nothing in the layout sits on a block's background that
would hide a picture: the head of a block has its own value (`synwin-blk-head-bg`), and the
pictures of the sound (wave, filter curve, envelope, LFO) have theirs (`display-bg`). Picture
themes are not built yet: a theme is still one file of values, with no place for its own files.

**One colour for "picked", one for modulation.** Everything that is picked or on uses the accent
(`synwin-page-on`, `synwin-tab-on`, the lit arcs); everything that is a modulation source or
route uses the modulation colour (`synwin-handle`, `fader-mod`, the knob ring).

**The synth window is one picture at every size.** The panel is always laid out at its design
size (102 x 49 rem) and drawn bigger or smaller as a whole with its window, like a plugin with a
size setting: every size in it grows and shrinks alike, text and lines included, from 75% (never so
far that 1rem is drawn under 10.5px) up to 200%. So the proportions you see at the design size (the
wave pictures, the blocks, the band, the foot) are the look at every size: nothing stretches. The
window keeps the panel's shape while it is resized; where it cannot (maximised, a layout that gives
it the whole desk), the panel is centred and the window's own background shows round it
(`synwin-surround`, any CSS background). A theme does not have to do anything for the scale: give
sizes as you would for the design size. What a theme maker should know:

- A size value that makes the panel need more room (a taller `synwin-band-h`, a wider
  `synth-knob-w`, bigger text) can push it past 102 x 49 rem, and then names are squeezed at every
  size, because the room is always the design size. Size values that take room away leave empty
  room instead. The numbers (design size, floor, largest scale) are the instrument window's
  "kinds" in `data/layouts.json`; look at the views `synth-win-at` and `synth-win-at-full` of
  `tools/shots.html` (`&s=1`) after changing sizes.
- Lines of 1px stay 1px on the screen in a small window (the browser does not draw thinner), so
  thin lines look a little heavier there; in a large window they grow with the rest.
- A picture used as a background is scaled with its block.
- The menus (a control's menu, a block's menu, the preset list, the LFO shape list, the target
  list, the mixer number's menu, an effect's menu) are not scaled: they keep their usual size.
- Only when the browser window itself is too small for the floor does the panel fold (its
  oscillators and filters become tabs, the band shrinks to its tabs): the last resort.

Four older values are no longer used, because the pictures now take the room the window gives
them instead of a fixed height: `synth-wave-h`, `synth-curve-h`, `synth-env-h`, `synth-scope-h`.
They are still in the file so a theme that names them does not show up as misspelt.

## The sampler window, the sound picker and the drum symbols (stage 3b)

Their values are in four groups of `data/themes/default.json` (stylesheet: `view/sampler.css`;
the wave picture and the drum piano roll's tabs read them on their canvases):

| Group | What it holds |
|---|---|
| Sampler window (`smpwin-`) | A background of its own for every block and zone of the sampler window: `smpwin-bg-sample` (the sound box, the wave, Play and Loop), `smpwin-bg-pitch`, `smpwin-bg-filter`, `smpwin-bg-amp` (Volume envelope), `smpwin-bg-menv` (Mod envelope), `smpwin-bg-lfo`, `smpwin-bg-voice`, `smpwin-bg-fx` (its Effects page). Like the synth's, each is a whole CSS `background`, so it may later be a picture. Also the band's height (`smpwin-band-h`), the width of the Pitch and Filter column (`smpwin-side-w`) and the colour of the big root key name (`smpwin-root`). Heads, edges, paddings and the hint line are the synth window's (`synwin-`) values: the two windows are one family. |
| Sampler wave (`smp-`) | The wave picture: the wave where it plays (`smp-wave`) and outside (`smp-wave-dim`, with the shade `smp-outside`), the Start and End marks and tags (`smp-mark`, `smp-mark-ink`), a mark under the pointer (`smp-hot`), the loop (`smp-loop`, its bar's words `smp-loop-ink`, its tint `smp-loop-fill`, the crossfade `smp-xfade`), the fades (`smp-fade`), the moving lines where notes read the sound (`smp-read`), the time strip (`smp-ruler`, `smp-ruler-bg`), the size of its small words (`smp-wave-font`), and the root key lit on the small keyboard (`smp-key-root`). The thumbnails of the sound picker use `smp-wave` and `smp-wave-dim`. |
| Drum symbols (`drum-icon`) | The line art of the drum symbols on the drum pads, the sequencer's drum rows and the drum piano roll's tabs (`drum-icon`), the sound symbol of a pad that plays a sound of the bank (`drum-icon-sound`, also in the browser and the picker), their size (`drum-icon-size`) and line thickness (`drum-icon-w`, in the symbol's own 20 x 20 grid). |
| Also | `env-delay` (Synth panel: the delay stage of an envelope picture), `pad-sound` (Drum panel: the edge mark of a pad on a sound), `roll-tab-bg`, `roll-tab-hit`, `roll-tab-icon`, `roll-drum-row-min` (the drum piano roll's tabs and the lowest its rows get; `roll-pads-w` grew to 7.4rem for the symbols), `seq-sampler-icon` (the sampler symbol on its line in the sequencer). |

**The symbols are paths, not pictures.** Each drum symbol is SVG path text in
`view/drumIcons.js`, drawn as lines in the theme's colours on the page and on canvases alike. A
theme can recolour and thicken them; drawing different symbols means editing that file.

**The sampler window is one picture like the synth's**, with its own design size (86 x 46 rem
inside), a lower floor (66%) and the same largest scale (200%): the instrument window's "kinds" in
`data/layouts.json`; look at the views `smp-win-at` (`&s=1`), `smp-win-min` and `smp-win-small` of
`tools/shots.html` after changing sizes.

## Players' own sounds, the settings and the question on the way into a room (stage 4)

Their values are the group "Loaded sounds" of `data/themes/default.json` (stylesheet:
`view/ownsounds.css`; the drum piano roll's tabs and the sampler's wave read some of them on their
canvases).

| Value | What it colours or sizes |
|---|---|
| `own-missing` | The "no sound here" mark: a sound a friend loaded that this PC does not have. Its symbol (a struck-through sound frame), its words, the edge of a pad, a chip or a drum tab that has it, the dashed line on an empty wave picture |
| `own-missing-fill` | The tint under such a pad, sequencer line or row, list row or drum tab |
| `own-coming` | A sound on its way: its mark (an arrow into a tray), its progress bars, "Reading…", and the Online panel's lines of what is moving |
| `own-coming-fill` | The tint under something on its way, and the empty part of a progress bar |
| `own-file` | The symbol of a loaded sound (a sheet with a wave) in the lists and the picker, and the mark beside a player who takes sounds |
| `own-mark-h`, `own-mark-size` | The height of a mark badge and the size of its symbol |
| `own-bar-h` | The height of a progress bar |
| `own-drop`, `own-drop-fill` | The dashed edge and the tint of a place a sound file from the PC is dragged over (where it would land) |
| `own-note-bg` | The ground of a quiet note about a load ("This song already had this very sound…") |
| `own-refused`, `own-refused-fill` | The words, edge and ground of a refusal sentence (a file that was not loaded), of "cannot be removed", and of a room that does not share sounds |
| `setting-w` | The widest the settings panel gets (title screen, Song ▸ Settings) |
| `agree-w`, `agree-backdrop`, `agree-yes-edge` | The question "Take the sounds your friends load into the song?": its widest, the shade behind it, the edge of its "Yes" answer |

The marks are on purpose a colour of their own (not the accent, not the meters' red), so a missing
sound never reads as "picked" or as "too loud". A theme that changes `own-missing` should keep it
clear of `accent` and of the track colours.

## Record, metronome and count-in (item 57)

Their values are the group "Record and metronome" of `data/themes/default.json` (stylesheet:
`view/style.css`, beside the top bar's buttons). The metronome, the count-in and Snap use the top
bar's usual looks (`tbtn`, `pill-btn`; lit with the accent).

| Value | What it colours |
|---|---|
| `rec` | The record button's dot while Record is on, and its whole face while recording (Record on and the music playing) |
| `rec-dim` | The record button's edge while Record is on and the music is stopped |
| `rec-ink` | The dot on the lit face while recording |

`rec` is on purpose its own red, close to but apart from `meter-clip`: a theme may tie them
together (`var(--meter-clip)`), or keep "recording" clear of "too loud".

The MIDI keyboard's list in Settings (`view/ownsounds.css`, `.midi-pick`) uses the accent for the
picked keyboard's dot and `warn` for "not available" and "not allowed".

## Automation (item 58)

Its values are the group "Automation" of `data/themes/default.json` (stylesheet: `view/auto.css`;
the playlist draws a clip's block from the same values on its canvas). A clip has a colour of its
own on purpose, so a clip's block never reads as a pattern's; a block given its own colour (the
block menu) draws its line in that colour instead.

| Value | What it colours |
|---|---|
| `auto` | The line and the points in the Automation window, the line on a clip's block, the read-out under the pointer |
| `auto-fill` | The shade under the line (window and block) |
| `auto-line-w` | How thick the line is in the window (a block draws it about half as thick) |
| `auto-point-r` | A point's size in the window (its radius) |
| `auto-point-hot` | A point or a ring under the pointer |
| `auto-handle` | The ring in the middle of a stretch that bends it |
| `auto-block-bg` | A clip's block on the playlist, behind its line |
| `auto-play-line` | Where the song is inside the clip while it plays |

The grid of the window uses the playlist's lines (`pl-bar-line`, `pl-beat-line`, `pl-step-line`).

## The playlist's tool row (item 95)

The Playlist's head starts with its tool row: the magnet (the snap; a click opens its menu) with
the name of the snap in force, then one square button per mouse tool (Draw, Paint, Mute, Slice,
Select, Playback). The symbols are our own line art (`view/toolIcons.js`), drawn in the button's
colour; the tool in use is lit.

| Value | What it is |
|---|---|
| `pl-tool-size`, `pl-tool-gap` | A button's height (and a tool button's width), and the room between two tool buttons. |
| `pl-tool-icon`, `tool-icon-w` | A symbol's size, and the thickness of its lines (in its own 20 x 20 grid). |
| `pl-tool-ink`, `pl-tool-ink-hover`, `pl-tool-hover` | A symbol, a symbol under the pointer, and the button under the pointer. |
| `pl-tool-ink-on`, `pl-tool-bg-on`, `pl-tool-line-on` | The tool in use (and the magnet while its menu is open): its symbol, its button, its edge. |
| `pl-snap-name` | The name of the snap in force beside the magnet. |
| `pl-snap-dot`, `pl-snap-dot-off`, `pl-snap-sep` | In the menu: the round mark of the snap in force, the empty mark of the others, the line between groups. |
| `pl-snap-fine` | A snap in the menu that cannot be picked yet (finer than the whole 16th steps blocks sit on). |

The Playlist's grouping (item 91, its playlist half), in the look of the other windows: the head's
tools sit in shaded clusters (tools and snap | Block, + Marker, Loop | Follow | the zooms and Fit |
Compact), the pattern list is a section with a caption band, each pattern has a stripe in its own
colour, the lane names take turns in two greys, the ruler has a stronger line every fourth bar and
the marker lane at its top is a band.

| Value | What it is |
|---|---|
| `pl-cluster-h`, `pl-cluster-pad`, `pl-cluster-bg`, `pl-cluster-line`, `pl-cluster-btn-h` | A cluster: its height (the head's inside, so the head keeps its height), its room left and right, its box, its edge, and a button's height inside it. |
| `pl-pat-sec-bg`, `pl-pat-head-bg`, `pl-pat-head-line`, `pl-pat-head-stripe` | The pattern list's ground, its caption band, the line under the band and the band's stripe. |
| `pl-pat-stripe-w`, `pl-pat-row-alt`, `pl-pat-picked-edge` | The width of a pattern's colour stripe (and the caption's), every second row a touch lighter, the thin edge round the picked pattern. |
| `pl-name-bg`, `pl-name-bg-alt` | The lane names, odd and even lanes. A lane with its own colour is tinted over these. |
| `pl-ruler-bar4` | The ruler's line at every fourth bar. |
| `pl-marker-band`, `pl-marker-band-line` | The marker lane at the top of the ruler, and the line under it. |

## The hint bar and the top bar's bands (item 59)

The hint bar sits at the top left, in the top bar's second row: for whatever is under the pointer it
shows a name, its value now, the mouse moves (dimmer, at the right) and one plain sentence. Its words
live in `data/hints.json`, not here. It has a fixed height and its two lines never wrap: long words
are cut with an ellipsis, so nothing beside it ever moves.

| Value | What it is |
|---|---|
| `hint-bar-w-min`, `hint-bar-w-max` | Its least and most width. It takes the room the row has left, between these. |
| `hint-bar-h` | Its height (two lines). |
| `hint-bar-bg`, `hint-bar-line` | Its ground and edge. |
| `hint-bar-fs-top`, `hint-bar-fs-text` | Text size of the first line (name, value, mouse moves) and of the sentence. |
| `hint-bar-name`, `hint-bar-value`, `hint-bar-how`, `hint-bar-text`, `hint-bar-idle` | Colours of the name, the value, the mouse moves, the sentence, and the line it shows over nothing. |

The top bar has two rows of a fixed height (`topbar-row-h`) at every width, so the windows below it
never jump when the browser window is resized. What fits is picked by the room the bar has, in rem
(plain numbers):

| Value | Band below it |
|---|---|
| `topbar-band-wide` | The window buttons fold into a "Windows" menu. |
| `topbar-band-mid` | The song's name and menu move to the second row; the game's name, the count-in's caption, the Voices / Load captions and the master meter are left out (the play-test number stays). |
| `topbar-band-snug` | The low end of the middle band: the count-in's caption, the position's caption ("Bar") and the game's name are left out and the pattern picker and the song's name narrow (`pat-picker-w-snug`, `song-name-w-snug`, the name also in the narrow band), so Tap tempo, the Loop switch, Clone and the time (item 86) fit. |
| `topbar-band-tight` | A very small window: also the Voices / Load readout, the position's caption and the thin lines inside the clusters go, the tempo's digits are the plain size (from the narrow band on), and the hint bar (`hint-bar-w-tight`) and the pattern picker (`pat-picker-w-tight`) get narrower. |

### The top bar's look (items 85, 86)

The controls of the top bar sit in shaded clusters (`view/topBar.js`, `.topbar-cluster`): the song;
the transport with loop and record, then the metronome, count-in and snap; Pattern / Song with the
pattern picker; the position and the time (one sunken box); the tempo with Tap; then, on the second
row, the windows with undo and redo (Online beside them); the load, the meter, your volume and fullscreen.

| Value | What it is |
|---|---|
| `topbar-bg`, `topbar-line`, `topbar-shadow` | The bar's background (any CSS background), the line under it and the shade under that. |
| `topbar-cluster-bg`, `topbar-cluster-line`, `topbar-cluster-top` | A cluster's box, its edge and the faint light along its top. |
| `topbar-cluster-h`, `topbar-cluster-pad`, `topbar-cluster-gap` | A cluster's height (the row's), the room inside it left and right, and between its parts. |
| `topbar-cluster-div` | The thin line between the parts of one cluster (and between the bar and the time). |
| `topbar-btn-bg`, `topbar-btn-line`, `topbar-btn-text` | A button inside a cluster: its face, its edge (none: the box is the edge), its picture or word. Lit and hover looks are the shared ones. |
| `topbar-readout-bg`, `topbar-readout-line` | The sunken boxes: position and time, tempo, voices and load. |
| `topbar-pos-text`, `topbar-time-text` | The bar position's digits and the time's (item 86: "00:00", minutes and seconds; tenths too, "00:00.0", in the wide band). |
| `topbar-bpm-text`, `topbar-bpm-fs`, `topbar-bpm-fs-narrow`, `topbar-bpm-line` | The tempo (Jon: "Make the BPM more standout"): its digits in the accent, their size (the biggest of the bar, in the same box height; a little smaller in the narrow and tight bands), and its box's quiet accent edge. |
| `topbar-unit-text` | The small captions in those boxes ("BAR", "BPM"). |

## The Browser's sections (item 84)

The Browser (`view/browserPane.js`) is six sections on a darker column: This song's sounds, My
sounds, Synth sounds, Drum kits, Sampler presets, Built-in sounds. Each is a box whose caption is a
band with a thin stripe in the section's colour. The look is only the Browser's: the same lists in
an instrument's preset list keep theirs.

| Value | What it is |
|---|---|
| `browser-bg`, `browser-sec-gap` | The column behind the sections, and the room between two sections. |
| `browser-sec-bg`, `browser-sec-line` | A section's box and its edge. |
| `browser-head-bg`, `browser-head-line`, `browser-head-text`, `browser-head-h` | The caption band: its ground, the line under it, its words, its height. |
| `browser-stripe-w` | The width of the stripe at the left of the caption band. |
| `browser-sec-own`, `browser-sec-mine`, `browser-sec-synth`, `browser-sec-kits`, `browser-sec-smp`, `browser-sec-bank` | Each section's stripe colour. Synth, kits and sampler take the kind colours of item 83 (`kind-icon-*`). |
| `browser-row-text`, `browser-row-alt` | A sound's name, and every second line a touch lighter (counted over the lines a search leaves). |
| `browser-row-hover`, `browser-row-hover-text` | The line under the pointer and its name. |
| `browser-row-current`, `browser-row-current-mark` | The line of the sound the selected instrument uses, and its name. A sound being heard keeps the shared bar at its left. |
| `browser-tag`, `browser-sub-text`, `browser-sub-line`, `browser-help-text` | A sound's tag, the group captions inside Built-in sounds and the line after them, the help sentence at the end. |

Item 94: every caption band is a tab. A click on it folds the section to the band, and the next
click opens it again. This song's sounds and My sounds start folded. What the player picks is kept
in the settings save on this PC (`browserFolded`), never in the song.

| Value | What it is |
|---|---|
| `browser-head-hover` | The caption band under the pointer. |
| `browser-fold-mark`, `browser-fold-mark-size`, `browser-fold-mark-w` | The arrow at the left of the band (▾ open, ▸ folded; folded or under the pointer it takes the section's colour), its size, and the room kept for it so the name never moves. |
| `browser-fold-pad-l`, `browser-fold-pad-r` | The room before the arrow and after the name on the band. |
| `browser-fold-track` | The letter spacing of the name on the band (a touch tighter, so "This song's sounds" fits beside its arrow). In a very narrow Browser the name ends in "…"; the arrow and the count never go. |
| `browser-fold-count` | The count after the name of This song's sounds and My sounds ("My sounds · 3"); nothing when the section is empty. |

## Phone mode (item 64)

Phone mode (`view/phone.css`, on a small touch screen or with `?phone=1`) shows one window at a time
with the phone bar of tabs at the foot. Its values are in the group "Phone (item 64)".

| Value | What it is |
|---|---|
| `phone-touch` | The least height and width of anything a finger taps (buttons, tabs, the sequencer's rows). |
| `phone-fs-min` | The smallest text: the two smallest text sizes are raised to it. |
| `phone-row-h`, `phone-gap`, `phone-pad` | A row of the phone's top bar; the room between and round its parts and the More sheet's. |
| `phone-tab-h`, `phone-tab-h-low` | The phone bar's height on a tall screen (symbol over name) and a low one (symbol beside name). |
| `phone-tab-fs`, `phone-tab-icon`, `phone-tab-icon-w` | A tab's name size, its symbol's size and line width. |
| `phone-bar-bg`, `phone-bar-line` | The phone bar and the line along its top. |
| `phone-tab-ink`, `phone-tab-ink-on`, `phone-tab-bg-on`, `phone-tab-mark-w` | A tab; the tab on show, its background and its accent line. |
| `phone-sheet-bg`, `phone-sheet-shadow` | The More sheet under the top bar. |
| `phone-sticky-on-bg`, `phone-sticky-on-ink` | A sticky Shift / Ctrl / Alt while it is latched. |
| `phone-knob`, `phone-seq-knob` | Knobs in phone mode; a knob on a sequencer line. |
| `phone-seq-cell-w`, `phone-seq-names-w`, `phone-seq-names-w-narrow` | A sequencer step's width; its names column on a wide screen and on a phone held upright. |
| `phone-seq-new-h-narrow` | The sequencer's last line (the add buttons in two rows) on a phone held upright. |
| `phone-mx-strips-h`, `phone-mx-fader-share`, `phone-mx-unused-alpha` | The mixer's strips: their height, the fader's share of it, and how strong a strip nothing plays into is drawn. |

## Groups at a glance (item 91)

Busy screens are grouped by colour, in the Browser's language of item 84: each box keeps its
caption band, and the band carries a thin stripe in its group's colour at its left with a faint
tint of that colour fading along it; the box's edge takes a touch of the same colour. Nothing
moves: the stripe and tint lie over the band. The groups (CSS variable `--grp` on the box):

| Group | Where |
|---|---|
| `grp-sound` | What makes the sound: sub, oscillators, noise (Sound and Mix pages), the sampler's Sample, the drum panel's Pads and Pad. |
| `grp-filter` | The filters (synth and sampler). |
| `grp-mod` | What moves things: macros, envelopes, LFOs, note sources, the Routes page, the sampler's envelopes and LFO. The violet of the drag handles and of the rings a route draws on its knob, so a source and what it drives read as connected. |
| `grp-voice` | How notes are played and leave: Voicing, Output, the Setup page, glide, the sampler's Pitch and Voices, the kit's own knobs. |
| `grp-fx` | Effects: the chain and the rack on the Effects page (each effect's name row has the stripe too), the instrument window's effects section. |
| `grp-list` | Lists to pick from (the drum kits). |
| `grp-off` | The stripe of a block that is switched off. |

| Value | What it is |
|---|---|
| `grp-stripe-w` | The stripe's width. |
| `grp-wash`, `grp-wash-reach` | How strongly the band takes the colour at its left (a percentage), and how far along it the tint fades out. |
| `grp-edge` | How much of the colour the box's edge takes (a percentage). |
| `grp-cluster-bg`, `grp-cluster-line`, `grp-cluster-pad`, `grp-cluster-h` | A shaded cluster of controls (`.tool-cluster`, `W.toolCluster`): the tool rows of the sequencer (pattern length; grid and swing; Lane and Compact) and the piano roll (tool and snap; scale and chord; ghosts, tools and follow; zooms and lane), and the synth's glide in its foot. Its box, its edge, the room inside it, its height (the tool row's inside, so the row keeps its height). |
| `grp-sec-bg`, `grp-sec-line`, `grp-head-bg`, `grp-dlg`, `grp-dlg-head-h` | A section of a dialog (Export: "What to export", "File"; Settings: each group): its box, its edge, its caption band, the band's stripe colour and height. |
| `mx-side-bg`, `mx-side-head-h` | The mixer's insert side: its own shade, and the height of its caption bands. The picked track's band has a stripe in the track's colour; the picked slot's band the effects' stripe. |
| `sound-styles-gap`, `sound-styles-line` | The thin line that sets the styles row (All styles, Trap, ...) apart from the kinds row, and the room under it. |
| `preset-sheet-w`, `preset-cell-min-w` | An instrument's preset list: its width and the least width of a column, so a whole name fits beside its kind. |

The Browser's search boxes say what they find (`data/hints.json`): the synth sounds' box "Name,
kind or style" (`browser.searchHolder`), the other lists "Name or kind" (`browser.searchHolderKind`),
My sounds "Search by name" (`browser.searchHolderName`).

## Values that hold still (item 51)

A value that changes while the player works (the tempo, a knob being dragged, a name, a count, a
mark that comes and goes) must never move or resize what is beside it. Where that takes a fixed
width, the width is a theme value of the group "Steady widths" of `data/themes/default.json`. A
theme that uses bigger text may need to raise these; one that makes them smaller cuts more names
short (with …). `tools/steady-check.html` proves that nothing moves: run it after changing them.

| Value | What it keeps still |
|---|---|
| `knob-value-bg`, `knob-value-pad` | A knob's value while it is moved or pointed at lies over the name, centred, on this small ground, and may reach past the knob's sides: only the name sets a knob's width. |
| `song-name-w` | The song's name in the top bar and the field that renames it (a long name is cut short; the whole name shows when pointed at). |
| `online-btn-w`, `room-chips-w` | The Online button (also when it shows the room's code) and the room kept beside it for the players' marks (four, the room's limit). |
| `synwin-id-w` | The instrument window's bar: the track's colour, name and kind (a long name is cut short). |
| `synwin-page-count-w` | The room kept on the Effects and Routes page buttons for their count. |
| `synwin-src-count-w` | A source tab's route count (two digits); its room is kept beside the handle while it has no route. |
| `pat-chip-w` | The picked pattern's name in the sequencer's and the piano roll's head. |
| `seq-swing-value-w` | The sequencer head's Swing value ("100 %"). |
| `roll-scale-w`, `roll-chord-w` | The piano roll's Scale and Chord buttons, also when they name a scale or a chord (the snap dot lies in room kept at the Scale button's end). |
| `roll-lane-value-w` | The piano roll lane's read-out: the note's name (cut short when long), then its value. |
| `roll-lane-value-num-w` | Inside it, the room for the value itself ("100%", "L 100", "×4.00", "1000 ms"; item 58), so the name keeps its place whichever lane is shown. |
| `pl-block-btn-w` | The playlist's Block button ("12 blocks"). |
| `own-mark-w` | A mark with words ("No sound", "Soon", "40%") beside a sampler's sound or a pad's; its place is kept while there is no mark. |
| `smp-sound-box-w` | The sampler's sound box (the line about the sound takes what is left, cut short). |
| `smp-root-name-w`, `smp-root-say-w` | The sampler's root key ("F#-1") and the words after it ("middle C", "key 127"). |
| `pad-plays-box-w` | The drum panel's "Plays" box. |
| `pad-type-w` | The Drum box in the head of the drum panel's pad (it gives way first in a narrow window). |
| `title-note-h` | The title screen: the room for three lines of what online play has to say under the buttons. |
| `count-value-w` | The count-in button's word by the transport ("Off", "1 bar", "2 bars"; item 57). |
| `midi-list-h` | Settings, MIDI keyboard: the room for the list of keyboards (it scrolls when longer), so plugging one in moves nothing under it. |
| `pan-law-say-h` | Song ▸ Settings, Pan law: the room for the line saying what the picked law means (item 58), so changing the choice moves nothing under it. |
| `auto-axis-w` | The Automation window: the room at the left for the values of the top, the middle and the bottom of the line's travel (item 58). |
| `auto-value-w` | The Automation window: the read-out of the place and value under the pointer ("1.4.1 · 7.60 kHz"), right-aligned, so nothing beside it moves. |

Done without a value of its own: a choice with no width given is as wide as its longest entry (every
entry lies unseen in the same place, `view/widgets/choice.js`); a knob whose name follows another
setting (a filter's or a drum's "extra" knob) is as wide as its longest name; "More" / "Back", the
title screen's "Sound on" / "Muted" likewise; things that come and go beside others keep their place
unseen (the class `is-unseen` in `view/style.css`) instead of being hidden; the playlist's pattern
list and the synth's route list keep the room for a scroll bar (`scrollbar-gutter: stable`).

## Knobs, faders, switches and tabs: where a theme's own art would go

The controls are built so that what is only looks sits apart from what the hand and the sound
depend on. Nothing here loads pictures yet; this says where the seam is.

**Knobs** (`view/widgets/knob.js`). A knob is drawn in layers, back to front:

| Layer (class) | What it is | Looks or behaviour |
|---|---|---|
| `knob-layer-ring` | the modulation ring: its track and the depth arc | looks; its colours and widths are theme values (`mod`, `knob-mod-w`, `knob-mod-track-w`) |
| `knob-layer-arc` | the value: its track and the lit arc | looks; `accent`, `knob-track-w` |
| `knob-cap` | the cap and its pointer mark | **looks only**: built by `view/widgets/knobCap.js` |
| `knob-live` | the dot for where modulation has the value right now | looks |
| `knob-ringhit` | the invisible band a ring drag grabs | behaviour: do not restyle |

The cap is the one function `createKnobCap(geometry)` in `view/widgets/knobCap.js`. It returns
one SVG group and a `turn(degrees)` function, and is told nothing but the angle. A theme with
its own knob art (another drawn style, or a picture of a cap) would replace that function and
nothing else: the value arc, the ring, the hit areas, the drag, the menu and everything the
input layer reads stay as they are. The cap has two layers for that: `knob-cap-still` (does not
turn: the body, its edge, the shine) and `knob-cap-turn` (turns with the value: the pointer
mark, or a whole cap picture with its mark painted on).

Sizes are theme values in the group "Knob shape", in 48ths of the knob's width: `knob-cap-r`,
`knob-arc-r`, `knob-ring-r`. They are read when a knob is built, so a theme that changes them
shows after the page is loaded again. The knob's overall sizes are `knob-sm`, `knob-md`, `knob-lg`.

**Faders** (`view/widgets/fader.js`). The track (`fader-track`), the lit part (`fader-fill`),
the cap (`fader-thumb`) and the modulation bar (`fader-mod`) are separate elements styled only
in `view/widgets/widgets.css`; the input layer reads the fader's root, never these. A theme could
give `fader-thumb` a picture as its background without touching how a fader drags.

**Switches** (`view/widgets/toggle.js`) are one button with a class per look (`toggle-power`,
`toggle-pill`, `toggle-square`) and `is-on`; **tabs** are buttons with `is-selected` (the page
buttons `page-btn`, the band's `src-tab`). All of their looks are in the stylesheets.

Still written in the code, to be moved when someone needs them:

- Font weights (500, 600, 650, 700) and a few one-off font sizes (the title screen's big name,
  the room code).
- Small fixed corners of 1px and 2px on tiny parts (meter bars, fader thumbs), and fully round
  shapes (lamps, dots, pills).
- Layout sizes of panes and panels (column widths, paddings, gaps) in the stylesheets, apart from
  the sequencer's and the mixer's own sizes. In the mixer and the racks a few small gaps inside a
  row, and the sizes of the menus, are still in `view/mixer.css`.
- In the piano roll and the playlist: the sizes of the menus, the widths of the zoom faders in
  the heads, and how near the pointer must be to an edge to grab it (that is how it handles, not
  how it looks). Everything else there comes from the `roll-` and `pl-` values. The height of a
  playlist lane and of a piano roll row are the player's own zoom, not the theme's.
- In the sequencer's names column: the widths of the light, the solo button, the arrow, the
  piano roll and menu buttons, and the gaps between them (`view/sequencer.css`).
- The brightness steps of the 3D wavetable picture, and the size of drawn points and handles in
  the envelope and LFO editors.
- In the synth window: the gaps and paddings inside rows of controls, the column shares of the
  Sound page and of the modulation band, the sizes of the menus, the size the panel is designed
  for and how far it scales down and up (see "The synth window is one picture" above;
  `data/layouts.json`), and the sizes at which it folds in the last resort (`view/instrumentPanel.js`,
  in rem). Everything with a colour, and the sizes named above, come from the `synwin-` values.
