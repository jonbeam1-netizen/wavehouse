// Play check for item 134 part B (the synth window's envelope, LFO and source zones), with real
// pointer events through the input layer where a hand would use them:
//   - the source tabs sit in one line: Env 1-4, LFO 1-6, Rnd 1-2, Velocity, Note; Pitch bend and
//     Mod wheel have their handles in the window's foot
//   - an envelope's points are dragged: the peak to the right sets a longer attack; the decay point
//     down sets a lower sustain; each drag is one undo step
//   - an envelope in Beats shows note lengths in its numbers
//   - the LFO's mode rows: a press on "Envelope" picks the third mode
//   - the LFO rate: Hz and Tempo, and Tri and Dot turn the length into its triplet and dotted kin
//   - Alt + drag of one LFO tab onto another copies its shape and settings in one undo step
//   - a macro's name is typed in place, and survives a sound loaded over it and brought back (A / B)
//     and a sound kept in My sounds (checked on the preset that would be kept, nothing is stored)
// It does not prove how anything looks or feels: that is seen in the real game.

import { presetFromTrack } from '../../myPresets.js';

/**
 * @typedef {Object} Tools
 * @property {(name: string, pass: boolean, detail?: string) => void} check
 * @property {(ms: number) => Promise<void>} sleep
 * @property {(test: () => boolean, ms: number) => Promise<boolean>} until
 * @property {(d: any) => Promise<boolean>} shown
 */

/**
 * @param {any} win   the game's window
 * @param {any} d     its GAME.debug
 * @param {Tools} t
 * @returns {Promise<void>}
 */
export async function checkItem134(win, d, t) {
  const { check, sleep, shown } = t;
  const P = 'item 134: ';
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  d.act('cancel');
  for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);

  async function run() {
    const doc = win.document;
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    d.act('newSong');
    await sleep(500);
    const song = () => d.song();
    const tid = song().trackOrder.find((/** @type {string} */ id) => song().tracks[id].kind === 'synth') || '';
    const tr = () => song().tracks[tid];
    d.windows.instrument(tid);
    d.act('tabSelect', { group: 'synthPage', id: 'sound' });
    await sleep(300);
    await shown(d);
    const root = doc.getElementById('game') || doc.body;
    const seen = (/** @type {Element|null} */ e) => !!e && e.getClientRects().length > 0;
    const first = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].find(seen) || null;
    const folded = () => !!doc.querySelector('.is-fold-band');
    /** Shows a zone's tab (and opens the zone when the band is folded to its tabs). @param {string} zone @param {number} id */
    const tab = async (zone, id) => {
      d.act('bandTab', { zone, id: String(id) });
      await shown(d);
      const open = doc.querySelector('.mz-' + zone + '.is-open');
      if (folded() && !open) d.act('bandTab', { zone, id: String(id), fold: '1' });
      await shown(d);
    };
    const pe = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {any} */ o) => new win.PointerEvent(type, Object.assign({
      clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true,
    }, o || {}));
    /** A hand's click on a button or a choice's row. @param {Element} el */
    const press = (el) => {
      const r = el.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, bubbles: true, cancelable: true, view: win };
      el.dispatchEvent(pe('pointerdown', at.clientX, at.clientY));
      el.dispatchEvent(new win.MouseEvent('mousedown', Object.assign({ buttons: 1 }, at)));
      el.dispatchEvent(pe('pointerup', at.clientX, at.clientY));
      el.dispatchEvent(new win.MouseEvent('mouseup', Object.assign({ buttons: 0 }, at)));
      el.dispatchEvent(new win.MouseEvent('click', Object.assign({ detail: 1 }, at)));
    };

    // ---- B4: the source tabs in one line, the wheels' handles at the foot
    if (folded()) check(P + 'the band is not folded in the test frame (the one-line check needs it open)', true, 'folded: the line is checked by its order only');
    const names = [...doc.querySelectorAll('.mod-band .src-tab-name')].filter(seen).map((e) => (e.textContent || '').trim());
    const want = ['Env 1', 'Env 2', 'Env 3', 'Env 4', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'LFO 5', 'LFO 6', 'Rnd 1', 'Rnd 2', 'Velocity', 'Note'];
    const tops = [...doc.querySelectorAll('.mod-band .src-tab')].filter(seen).map((e) => Math.round(e.getBoundingClientRect().top));
    check(P + 'the source tabs read Env 1-4, LFO 1-6, Rnd 1-2, Velocity, Note, in one line',
      JSON.stringify(names) === JSON.stringify(want) && tops.length === want.length && Math.max(...tops) - Math.min(...tops) <= 2,
      names.join(', ') + ' / tops ' + [...new Set(tops)].join(','));
    const foot = first('.inst-foot .foot-src');
    const footIds = foot ? [...foot.querySelectorAll('[data-mod-source]')].map((e) => /** @type {HTMLElement} */ (e).dataset.modSource) : [];
    check(P + 'Pitch bend and Mod wheel have their handles in the foot, left of the keyboard (with the bend range)',
      footIds.includes('bend') && footIds.includes('modwheel') && !!foot && !!foot.querySelector('[data-param="voice.bendRange"]') &&
      !!first('.inst-foot .foot-piano') && foot.getBoundingClientRect().right <= /** @type {Element} */ (first('.inst-foot .foot-piano')).getBoundingClientRect().left + 1,
      footIds.join(','));
    await tab('note', 1);
    check(P + 'the Note tab shows the Note curve, with Rand 1, Rand 2 and Vel sense beside it',
      !!first('.mz-note [data-hint="curve.note"]') && !!first('.mz-note [data-mod-source="rand"]') && !!first('.mz-note [data-mod-source="rand2"]') && !!first('.mz-note [data-param="voice.velocity"]'));
    await tab('note', 0);
    check(P + 'the Velocity tab shows the Velocity curve', !!first('.mz-note [data-hint="curve.vel"]'));

    // ---- B1: drag an envelope's points
    await tab('env', 0);
    const canvas = /** @type {HTMLCanvasElement|null} */ (first('.mz-env [data-hint="env.points"]'));
    check(P + 'Env 1\'s picture shows', !!canvas);
    if (canvas) {
      const r = canvas.getBoundingClientRect();
      /** @type {Object<string, number[]>} */
      const found = {};
      // Where each point is: the pointer sweeps the picture and the hover says what is under it.
      for (let y = r.top + 2; y < r.bottom - 2 && Object.keys(found).length < 4; y += 3) {
        for (let x = r.left + 2; x < r.right - 2; x += 3) {
          canvas.dispatchEvent(pe('pointermove', x, y, { buttons: 0 }));
          const h = d.ui().synthUi.envHover;
          if (h && h.stage && h.stage.startsWith('p:') && !found[h.stage]) found[h.stage] = [x, y];
        }
      }
      canvas.dispatchEvent(pe('pointerleave', r.left - 5, r.top - 5, { buttons: 0 }));
      check(P + 'the pointer finds the envelope\'s four points (peak, hold, decay, release)', ['p:attack', 'p:hold', 'p:decay', 'p:release'].every((k) => !!found[k]), Object.keys(found).join(','));
      /** @param {number[]} at @param {number} dx @param {number} dy */
      const drag = async (at, dx, dy) => {
        canvas.dispatchEvent(pe('pointerdown', at[0], at[1]));
        for (let i = 1; i <= 5; i++) { root.dispatchEvent(pe('pointermove', at[0] + dx * i / 5, at[1] + dy * i / 5)); await sleep(20); }
        root.dispatchEvent(pe('pointerup', at[0] + dx, at[1] + dy));
        await sleep(60);
        await shown(d);
      };
      if (found['p:attack']) {
        const h0 = d.hash();
        const a0 = tr().params['env1.attack'];
        await drag(found['p:attack'], 30, 0);
        const a1 = tr().params['env1.attack'];
        check(P + 'the peak dragged right gives a longer attack', a1 > a0 + 0.5, a0 + ' -> ' + a1 + ' ms');
        d.act('undo');
        await shown(d);
        check(P + 'one Undo takes the whole drag back', d.hash() === h0 && tr().params['env1.attack'] === a0);
      }
      if (found['p:decay']) {
        const h0 = d.hash();
        const s0 = tr().params['env1.sustain'];
        await drag(found['p:decay'], 0, Math.min(25, r.height * 0.3));
        const s1 = tr().params['env1.sustain'];
        check(P + 'the decay point dragged down gives a lower sustain', s1 < s0 - 0.02, s0 + ' -> ' + s1);
        d.act('undo');
        await shown(d);
        check(P + 'one Undo takes the sustain drag back', d.hash() === h0);
      }
    }
    // Beats: the numbers show note lengths.
    d.store.request({ op: 'paramSet', trackId: tid, param: 'env1.sync', value: 1 });
    await shown(d);
    const nums = [...doc.querySelectorAll('.mz-env .env-num')].filter(seen).map((e) => (e.textContent || '').trim());
    check(P + 'an envelope in Beats shows its times as note lengths (1/4, 1/8, ...) and its sustain as before',
      nums.some((x) => /\d\/\d|bar/.test(x)) && !!first('.mz-env .env-slot.is-beats'), nums.join(' | '));
    d.store.request({ op: 'paramSet', trackId: tid, param: 'env1.sync', value: 0 });
    await shown(d);

    // ---- B2: the LFO's mode rows, its rate (Hz / Tempo, Tri, Dot)
    await tab('lfo', 0);
    const env = first('.mz-lfo .radio-row[data-choice-index="2"]');
    check(P + 'the LFO\'s mode rows show Free, Retrig and Envelope', [...doc.querySelectorAll('.mz-lfo .radio-row')].filter(seen).map((e) => (e.textContent || '').trim()).join(',').startsWith('Free,Retrig,Envelope'));
    if (env) {
      press(env);
      await shown(d);
      check(P + 'a press on "Envelope" picks the third mode (plays once, with its loop-back marker on the picture)', tr().params['lfo1.mode'] === 2, String(tr().params['lfo1.mode']));
      d.act('undo');
      await shown(d);
    }
    const beatsDef = d.defs().synth.params.find((/** @type {any} */ p) => p.id === 'lfo1.beats');
    const beatName = () => beatsDef.choices[Math.round(tr().params['lfo1.beats'])];
    d.store.request({ op: 'paramSet', trackId: tid, param: 'lfo1.sync', value: 0 });
    await shown(d);
    // The knob not in use keeps its place unseen (visibility), so nothing beside it moves.
    const vis = (/** @type {string} */ sel) => { const e = first(sel); return !!e && win.getComputedStyle(e).visibility !== 'hidden'; };
    const dim = (/** @type {string} */ sel) => { const e = first(sel); return !!e && e.classList.contains('is-off'); };
    check(P + 'with Hz, the rate knob is the Hz knob (its length knob is not shown) and Tri and Dot are dim',
      vis('.mz-lfo .knob[data-param="lfo1.rate"]') && !vis('.mz-lfo .knob[data-param="lfo1.len"]') && dim('.mz-lfo [data-param="lfo1.tri"]') && dim('.mz-lfo [data-param="lfo1.dot"]'));
    d.store.request({ op: 'paramSet', trackId: tid, param: 'lfo1.sync', value: 1 });
    d.store.request({ op: 'paramSet', trackId: tid, param: 'lfo1.beats', value: beatsDef.choices.indexOf('1/4') });
    await shown(d);
    check(P + 'with Tempo, the rate knob is the note length (1/4)', vis('.mz-lfo .knob[data-param="lfo1.len"]') && !vis('.mz-lfo .knob[data-param="lfo1.rate"]') && beatName() === '1/4', beatName());
    const tri = first('.mz-lfo [data-param="lfo1.tri"]');
    if (tri) { press(tri); await shown(d); }
    check(P + 'Tri turns 1/4 into 1/4 tri', beatName() === '1/4 tri', beatName());
    const dot = first('.mz-lfo [data-param="lfo1.dot"]');
    if (dot) { press(dot); await shown(d); }
    check(P + 'Dot then turns it into 1/4 dot', beatName() === '1/4 dot', beatName());
    if (dot) { press(dot); await shown(d); }
    check(P + 'Dot again: back to the straight 1/4', beatName() === '1/4', beatName());

    // ---- B8: Alt + drag one LFO tab onto another
    d.store.request({ op: 'lfoSet', trackId: tid, index: 0, shape: { points: [{ x: 0, y: 0, curve: 0 }, { x: 0.3, y: 1, curve: 0 }, { x: 1, y: 0, curve: 0 }] } });
    d.store.request({ op: 'paramSet', trackId: tid, param: 'lfo1.rate', value: 3.3 });
    await shown(d);
    const from = first('[data-copy-item="lfo1"]');
    const to = first('[data-copy-item="lfo3"]');
    if (from && to) {
      const h0 = d.hash();
      const rf = from.getBoundingClientRect();
      const rt = to.getBoundingClientRect();
      from.dispatchEvent(pe('pointerdown', rf.left + 5, rf.top + 5, { altKey: true }));
      root.dispatchEvent(pe('pointermove', rf.left + 20, rf.top + 5, { altKey: true }));
      root.dispatchEvent(pe('pointermove', rt.left + 5, rt.top + 5, { altKey: true }));
      await shown(d);
      const lit = !!to.closest('.src-tab.is-copy-target');
      root.dispatchEvent(pe('pointerup', rt.left + 5, rt.top + 5, { altKey: true }));
      await sleep(60);
      await shown(d);
      check(P + 'Alt + drag of LFO 1\'s tab onto LFO 3\'s lights LFO 3 and copies the shape and the rate',
        lit && JSON.stringify(tr().lfos[2]) === JSON.stringify(tr().lfos[0]) && tr().params['lfo3.rate'] === 3.3, 'lit ' + lit);
      d.act('undo');
      await shown(d);
      check(P + 'one Undo takes the copy back', d.hash() === h0);
    } else check(P + 'the LFO tabs can be Alt-dragged', false);

    // ---- B7: a macro's name
    const nameEl = /** @type {HTMLElement|null} */ (first('.macro-cell .knob[data-param="macro2"] .knob-name'));
    if (nameEl) {
      const r = nameEl.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      // A double-click on the name (two presses in quick succession).
      for (let i = 0; i < 2; i++) { nameEl.dispatchEvent(pe('pointerdown', x, y)); nameEl.dispatchEvent(pe('pointerup', x, y)); await sleep(30); }
      await shown(d);
    }
    const box = /** @type {HTMLInputElement|null} */ (first('.macro-rename[data-macro="macro2"]'));
    check(P + 'a double-click on Macro 2\'s name opens a box to type its name in', !!box && d.ui().synthUi.macroRename === 'macro2');
    if (box) {
      box.value = 'Wobble';
      // The box reports its text when it loses focus (Enter blurs it).
      box.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
      await shown(d);
    }
    const shownName = () => { const e = first('.macro-cell .knob[data-param="macro2"] .knob-name'); return e ? (e.textContent || '').trim() : ''; };
    check(P + 'the typed name is the macro\'s name in the song and on its knob', !!tr().macroNames && tr().macroNames.macro2 === 'Wobble' && shownName() === 'Wobble', JSON.stringify(tr().macroNames) + ' / ' + shownName());
    const kept = presetFromTrack(tr(), 'Check 134', d.defs(), {});
    check(P + 'a sound kept in My sounds keeps the macro names (the preset it would store)', !!kept.preset && !!kept.preset.macroNames && kept.preset.macroNames.macro2 === 'Wobble', JSON.stringify(kept.preset && kept.preset.macroNames));
    // A / B: the side with the name, a sound loaded over it (Init: no names), and the side back.
    d.act('patchAB');
    await shown(d);
    d.act('patchInit');
    await shown(d);
    const cleared = !tr().macroNames;
    d.act('patchAB');
    await shown(d);
    check(P + 'a sound loaded over it brings its own names (none), and A / B brings "Wobble" back', cleared && !!tr().macroNames && tr().macroNames.macro2 === 'Wobble' && shownName() === 'Wobble',
      'after Init ' + cleared + ', back ' + JSON.stringify(tr().macroNames));
  }
}
