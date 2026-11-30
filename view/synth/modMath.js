// What a modulation route adds to its knob right now, for the live dots on the knobs and the
// matrix: the same steps the voice takes (engine/dsp/synthVoice.js applyModsShaped): way, curve,
// second source, depth. Pure maths; the screens may not import the engine, so it is written twice.

/** @typedef {import('../../song/song.js').Mod} Mod */
/** @typedef {import('../../song/song.js').Track} Track */

/**
 * Which sources swing both ways (-1..1): LFOs set to bipolar, the note, every random, and a MIDI
 * keyboard's pitch bend (item 57).
 * @param {{id: string}[]} sources   Defs.synth.sources
 * @param {Track} track
 * @returns {boolean[]} by source index
 */
export function bipolarSources(sources, track) {
  return sources.map((s) => {
    if (/^lfo\d+$/.test(s.id)) return (track.params[s.id + '.polarity'] || 0) === 0;
    return s.id === 'note' || s.id === 'bend' || /^rand\d*$/.test(s.id) || /^rnd\d+$/.test(s.id);
  });
}

/**
 * The way a route really works: its own setting, or what its source gives when it has none.
 * @param {Mod} m
 * @param {boolean} sourceBipolar
 * @returns {'one'|'two'}
 */
export function effectiveWay(m, sourceBipolar) {
  if (m.way === 'one' || m.way === 'two') return m.way;
  return sourceBipolar ? 'two' : 'one';
}

/**
 * How far a route moves its knob now, in knob travel (-1..1).
 * @param {Mod} m
 * @param {number[]} values      the source values now, by source index
 * @param {{id: string}[]} sources
 * @param {boolean[]} bipolar    from bipolarSources
 * @returns {number}
 */
export function routeTravel(m, values, sources, bipolar) {
  const si = sources.findIndex((s) => s.id === m.source);
  if (si < 0 || !Number.isFinite(values[si])) return 0;
  let s = values[si];
  if (m.way === 'one') { if (bipolar[si]) s = (s + 1) * 0.5; } else if (m.way === 'two') { if (!bipolar[si]) s = s * 2 - 1; }
  const curve = m.curve || 0;
  if (curve !== 0) { const ex = Math.pow(2, curve * 3); s = s < 0 ? -Math.pow(-s, ex) : Math.pow(s, ex); }
  if (m.via) {
    const vi = sources.findIndex((x) => x.id === m.via);
    if (vi >= 0 && Number.isFinite(values[vi])) s *= bipolar[vi] ? (values[vi] + 1) * 0.5 : values[vi];
  }
  return m.amount * s;
}
