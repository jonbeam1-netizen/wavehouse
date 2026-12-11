# archive/code

Code files that nothing in the game or the check pages loads any more, kept at their old path (`archive/code/<old path>`). Nothing here is loaded. To use one again, move it back to its old path (its relative imports point from there).

| File | Was | Why it is here |
|---|---|---|
| `tools/enginecheck/level.js` | a helper run by hand from the engine check page's console: measured every preset and kit and suggested its volume for the loudness targets in `tools/enginecheck/audit.js` | no page imports it; the preset levels are set (tidy before play-test 0.007). It imports `./audit.js`, so move it back to `tools/enginecheck/` to run it. |
