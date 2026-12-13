# drumrecipes tools (item 145)

`gen.py` built `data/drumRecipes/` from the audition sheet's files in `data/drumCandidates/`, with the per-kit loudness gains in `gains.json`. Builder W wrote it at the wiring step (2026-12-13). It is kept here so the step can be repeated.

Usage: `python tools/drumrecipes/gen.py <repo folder> tools/drumrecipes/gains.json`

Careful: it numbers the new drum types from the length of `data/drumParams.json`'s type list. Running it again on the wired repo will number them differently. Check the numbering against `data/drumRecipes/index.json` before trusting a rerun. It also writes a `presets-new.json` next to itself: that is scratch output, not a game file.
