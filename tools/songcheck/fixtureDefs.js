// Small, fixed defs for the song checks. Deliberately NOT the real data files: the checks must
// keep the same answers when the sounds are tuned, and recorded.json depends on these.
// If you change anything here, re-record recorded.json on purpose (see the page's button).

import { buildDefs } from '../../song/defs.js';

/** The raw data, in the same shape as the real data files. */
export const fixtureRaw = {
  synthParams: {
    lfoCount: 2,
    macroCount: 2,
    maxMods: 4,
    sources: [
      { id: 'env2', name: 'Env 2' },
      { id: 'lfo1', name: 'LFO 1' },
      { id: 'lfo2', name: 'LFO 2' },
      { id: 'macro1', name: 'Macro 1' },
    ],
    params: [
      { id: 'osc1.level', name: 'Osc 1 level', group: 'osc1', kind: 'number', min: 0, max: 1, default: 0.8, curve: 'lin', unit: '%', mod: true },
      { id: 'osc1.wave', name: 'Osc 1 wave', group: 'osc1', kind: 'choice', choices: ['Saw', 'Square', 'Glass'], default: 'Square', mod: false },
      { id: 'osc1.on', name: 'Osc 1 on', group: 'osc1', kind: 'toggle', default: 1, mod: false },
      { id: 'filter1.cutoff', name: 'Cutoff', group: 'filter1', kind: 'number', min: 20, max: 20000, default: 8000, curve: 'exp', unit: 'Hz', mod: true },
      { id: 'amp.attack', name: 'Attack', group: 'amp', kind: 'number', min: 0, max: 5000, default: 5, curve: 'exp', unit: 'ms', mod: false },
      { id: 'no.id.below', name: 'skipped: has an id but repeated', kind: 'number' },
      { name: 'skipped: no id' },
      { id: 'no.id.below', name: 'repeat, dropped' },
    ],
  },
  drumParams: {
    pads: [{ id: 'kick', name: 'Kick' }, { id: 'snare', name: 'Snare' }],
    padParams: [
      { id: 'tune', name: 'Tune', kind: 'number', min: -24, max: 24, default: 0, unit: 'st' },
      { id: 'level', name: 'Level', kind: 'number', min: 0, max: 1, default: 0.9 },
    ],
    kitParams: [
      { id: 'kit.drive', name: 'Drive', kind: 'number', min: 0, max: 1, default: 0 },
    ],
  },
  effectParams: {
    types: [
      {
        id: 'delay', name: 'Delay',
        params: [
          { id: 'time', name: 'Time', kind: 'number', min: 1, max: 2000, default: 375, unit: 'ms' },
          { id: 'mix', name: 'Mix', kind: 'number', min: 0, max: 1, default: 0.25 },
          { id: 'sync', name: 'Sync', kind: 'toggle', default: 0 },
        ],
      },
      // A second type, so a mixer slot's effect can change type (song format 5).
      { id: 'gate', name: 'Gate', params: [{ id: 'amount', name: 'Amount', kind: 'number', min: 0, max: 1, default: 0.5 }] },
    ],
  },
  limits: { maxTracks: 4, maxPatterns: 8, maxNotesPerPattern: 6, maxLanes: 4, maxEffects: 2, mixerTracks: 4, mixerSlots: 4, bpmMin: 60, bpmMax: 200 },
  wavetables: { tables: [{ id: 'basic', name: 'Basic', frames: 4 }] },
  presets: { synth: [{ id: 'init', name: 'Init', kind: 'synth', tag: 'lead', params: { 'osc1.level': 0.5 } }], drums: [] },
};

/** The built defs used by every check. */
export const fixtureDefs = buildDefs(fixtureRaw);
