# View / input / app tidy list (from the tidy pass, 2026-12-11), for after the phone merge
1. Playlist tool row wraps to a second line in the default desk's docked playlist at 1366: fit one line.
2. Into data/tuning.json: input/surfaces/playlist.js DRAG_PX, WHEEL_X, WHEEL_Y, ZOOM_PER_PX, HOLD_MS, NUDGE_PX; appPlaylist.js FIT_MIN_BARS, FIT_AIR, LANE_FOLLOW_MS.
3. Other timings: appPatterns AUDITION_MS, appSongs MESSAGE_MS, appSounds SOUND_TICK_MS / NOTE_MS, drumPanel FLASH_MS, fxRack GR_HOLD_MS, mixerPane LIMIT_HOLD_MS, seqLane SLIDE_MIN_MS, widgets/meter HOLD_MS / CLIP_MS.
4. Possibly dead (check first): app.js sessionOp, input/actions.js ACTION_PLAY_TEST_NOTE, input/paramMath.js isStepped, input/shapeTools.js stepCount, view/autoView.js targetValue, view/placeholders.js PANE_PLACES.
5. Optional: save.js limits to data/limits.json.
6. view/THEMES.md: values that no longer exist after the phone merge.
Note: the phone branch conflicts with main in input/input.js.
