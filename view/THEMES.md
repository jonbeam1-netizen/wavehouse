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

Fully from the theme: the sequencer (grid, ruler, lane, row menu), the piano roll and its lane (the
`roll-` values), the playlist (rows, ruler, blocks, markers, the loop: the `pl-` values), the clips
pane (the `clips-` values), the mixer and the effects racks
(strips, effect names, the limiter's sign, the EQ picture, the gain-reduction meter: the `mx-` and
`fx-` values), the shared controls (knobs,
faders, toggles, choices, number boxes, meters, tabs, drawing areas, piano strip), every panel
background, line, text colour, accent, modulation colour, track colour, shadow and corner.

Still written in the code, to be moved when someone needs them:

- Font weights (500, 600, 650, 700) and a few one-off font sizes (the title screen's big name,
  the room code).
- Small fixed corners of 1px and 2px on tiny parts (meter bars, fader thumbs), and fully round
  shapes (lamps, dots, pills).
- Layout sizes of panes and panels (column widths, paddings, gaps) in the stylesheets, apart from
  the sequencer's and the mixer's own sizes. In the mixer and the racks a few small gaps inside a
  row, and the sizes of the menus, are still in `view/mixer.css`.
- In the piano roll, the playlist and the clips pane: the sizes of the menus, the widths of the
  zoom faders in the heads, and how near the pointer must be to an edge to grab it (that is how
  it handles, not how it looks). Everything else there comes from the `roll-`, `pl-` and `clips-`
  values. The height of a playlist row and of a piano roll row are the player's own zoom, not the
  theme's.
- The brightness steps of the 3D wavetable picture, and the size of drawn points and handles in
  the envelope and LFO editors.
