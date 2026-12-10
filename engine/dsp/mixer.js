// The mixer: one strip per instrument (its own effect chain, volume, pan, mute and solo), one bus
// per numbered mixer track (MixBus: the sum of the instruments and mixer tracks routed to it, its
// slot effects, its fader, pan and mute, then its routes: song format 8) and the master stage (the
// master's slot effects, its fader and pan, and a safety limiter so a loud patch can never clip
// hard). Every level change glides over a block, so nothing clicks.
// Every pan here (instrument, mixer track, master) turns by the song's pan law (song format 9,
// song.js panGainLeft): env.panEven, set by the processor from song.panLaw before the strips take
// their settings. With the old law, or with a pan in the middle, the numbers are those of format 8.
import { EffectChain } from './fx/chain.js';
import { panGainLeft, panGainRight } from '../../song/song.js';

/** @typedef {import('../../song/song.js').Track} Track */
/** @typedef {import('../../song/song.js').Effect} Effect */
/** @typedef {import('./fx/common.js').FxEnv} FxEnv */
/** @typedef {import('./fx/common.js').FxBlock} FxBlock */

export class TrackStrip {
  /**
   * @param {FxEnv} env
   * @param {number} fadeMs  how long a level change takes to arrive
   */
  constructor(env, fadeMs) {
    this.coef = 1 - Math.exp(-env.block / ((fadeMs * env.sampleRate) / 1000));
    this.gain = 0;
    this.goal = 0;
    this.panL = 1;
    this.panR = 1;
    this.goalL = 1;
    this.goalR = 1;
    /** loudest sample since the meter last read it, of either side */
    this.peak = 0;
    /** the same for the left and the right side on their own (after the fader and the pan) */
    this.peakL = 0;
    this.peakR = 0;
    /** the track was removed: fade out, then drop */
    this.dying = false;
    this.chain = new EffectChain(env);
    /** the shared environment: its panEven says which pan law the song uses */
    this.fxEnv = env;
  }

  /**
   * Takes the strip's settings from the song.
   * @param {Track} track
   * @param {boolean} anySolo  some track in the song is soloed
   * @param {boolean} snap     jump straight there (a new track)
   * @param {boolean} [effects] also reload the effect chain (default true; a fader move does not need it)
   * @param {boolean} [held]    silent because of the mixer (it plays straight into the master while a
   *                            numbered mixer track is soloed)
   * @returns {void}
   */
  set(track, anySolo, snap, effects, held) {
    const audible = !track.mute && (!anySolo || track.solo) && held !== true;
    this.goal = this.dying || !audible ? 0 : track.volume;
    const even = this.fxEnv.panEven === true;
    this.goalL = panGainLeft(track.pan, even);
    this.goalR = panGainRight(track.pan, even);
    if (effects !== false) this.chain.load(track.effects);
    if (snap) { this.gain = this.goal; this.panL = this.goalL; this.panR = this.goalR; }
  }

  /** @returns {boolean} faded all the way out after being removed */
  gone() {
    return this.dying && this.gain < 1e-5;
  }

  /** Silent this block: the levels may jump to where they are going without a click. @returns {void} */
  skip() {
    this.gain = this.goal;
    this.panL = this.goalL;
    this.panR = this.goalR;
  }

  /**
   * Adds the track (its effects already run) into the master bus with its volume and pan.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} n
   * @param {Float32Array} outL
   * @param {Float32Array} outR
   * @param {number} at  where this block goes in outL / outR
   * @returns {void}
   */
  mix(L, R, n, outL, outR, at) {
    const c = this.coef * n / L.length;
    const g1 = this.gain + (this.goal - this.gain) * c;
    const l1 = this.panL + (this.goalL - this.panL) * c;
    const r1 = this.panR + (this.goalR - this.panR) * c;
    const gl0 = this.gain * this.panL, gr0 = this.gain * this.panR;
    const dl = (g1 * l1 - gl0) / n, dr = (g1 * r1 - gr0) / n;
    let gl = gl0, gr = gr0;
    let pl = this.peakL, pr = this.peakR;
    for (let i = 0; i < n; i++) {
      gl += dl;
      gr += dr;
      const l = L[i] * gl;
      const r = R[i] * gr;
      outL[at + i] += l;
      outR[at + i] += r;
      const a = l > 0 ? l : -l;
      const b = r > 0 ? r : -r;
      if (a > pl) pl = a;
      if (b > pr) pr = b;
    }
    this.peakL = pl;
    this.peakR = pr;
    const peak = pl > pr ? pl : pr;
    if (peak > this.peak) this.peak = peak;
    this.gain = Math.abs(g1 - this.goal) < 1e-6 ? this.goal : g1;
    this.panL = l1;
    this.panR = r1;
  }
}

/**
 * One route of a mixer track as the sound thread keeps it (song format 8): where the sound goes and
 * how much, gliding like every other level so nothing clicks. A route taken out of the song fades
 * out (dying) and is then dropped; solo closes a route by gliding its level to 0.
 */
export class BusRoute {
  /**
   * @param {number} to       the mixer track it goes into (0 = the master sum)
   * @param {number} goal     where its level is going
   * @param {boolean} snap    start there (else it fades in from 0)
   */
  constructor(to, goal, snap) {
    this.to = to;
    this.goal = goal;
    this.gain = snap ? goal : 0;
    /** taken out of the song: fading out, then dropped */
    this.dying = false;
    /** waits, silent, for a route the other way round to fade out first (the processor's order) */
    this.held = false;
  }
}

/**
 * One numbered mixer track as the sound thread keeps it: the sum of every instrument and every mixer
 * track routed to it (its bus), its slot effects, then its fader, pan and mute, then its routes into
 * other mixer tracks' buses and the master sum. Made once, when the sound thread starts; nothing here
 * makes memory while sound is made (routes are made only when the song's routes change).
 */
export class MixBus {
  /**
   * @param {FxEnv} env
   * @param {number} fadeMs
   * @param {number} number   1..mixerTracks
   * @param {number} [routeFadeMs]  how long a route's level change takes (left out = fadeMs)
   */
  constructor(env, fadeMs, number, routeFadeMs) {
    this.number = number;
    /** the fader, pan, slots (strip.chain) and level reading; a TrackStrip does all of it */
    this.strip = new TrackStrip(env, fadeMs);
    this.busL = new Float32Array(env.block);
    this.busR = new Float32Array(env.block);
    /** the sound after the fader and pan, when it goes somewhere other than one steady route */
    this.outL = new Float32Array(env.block);
    this.outR = new Float32Array(env.block);
    const ms = typeof routeFadeMs === 'number' && routeFadeMs > 0 ? routeFadeMs : fadeMs;
    this.routeCoef = 1 - Math.exp(-env.block / ((ms * env.sampleRate) / 1000));
    this.block = env.block;
    /** @type {BusRoute[]} where its sound goes (song format 8); a new bus goes into the master */
    this.routes = [new BusRoute(0, 1, true)];
    /** something was added to the bus in this small block (it was cleared first) */
    this.fed = false;
    /** loudest sample after its slots, before its fader, in the small block before (for pumps that follow it) */
    this.level = 0;
    this.levelNow = 0;
  }

  /**
   * Takes the settings of the song's mixer track: fader, pan, mute and slots. (Solo works on its
   * routes since song format 8: see setRoutes.)
   * @param {import('../../song/song.js').MixerTrack} mt
   * @param {Effect[]} effects   its slot effects in slot order
   * @param {boolean} snap
   * @param {boolean} [reload]   also reload the slots (default true; a fader move does not need it)
   * @returns {void}
   */
  set(mt, effects, snap, reload) {
    const s = this.strip;
    s.goal = mt.mute ? 0 : mt.volume;
    const even = s.fxEnv.panEven === true;
    s.goalL = panGainLeft(mt.pan, even);
    s.goalR = panGainRight(mt.pan, even);
    if (reload !== false) s.chain.load(effects);
    if (snap) { s.gain = s.goal; s.panL = s.goalL; s.panR = s.goalR; }
  }

  /**
   * Takes the song's routes of this mixer track. A route that stays keeps its level and glides to
   * its new one; a new route fades in (or starts there with snap); a route that is gone fades out.
   * @param {{to: number, amount: number}[]} routes   the song's routes of this track
   * @param {boolean[]} open   by route: false when solo closes it (its level goes to 0)
   * @param {boolean} snap
   * @returns {void}
   */
  setRoutes(routes, open, snap) {
    /** @type {BusRoute[]} */
    const next = [];
    for (let k = 0; k < routes.length; k++) {
      const r = routes[k];
      const goal = open[k] ? r.amount : 0;
      let br = null;
      for (const old of this.routes) if (old.to === r.to) { br = old; break; }
      if (br) {
        br.dying = false;
        br.held = false;
        br.goal = goal;
        if (snap) br.gain = goal;
      } else br = new BusRoute(r.to, goal, snap);
      next.push(br);
    }
    if (!snap) {
      for (const old of this.routes) {
        if (next.indexOf(old) >= 0 || old.gain === 0) continue;
        old.dying = true;
        old.goal = 0;
        next.push(old);
      }
    }
    this.routes = next;
  }

  /**
   * Drops at once a fading-out route into a mixer track that is now mixed before this one (a route
   * the other way round was just made): its sound could no longer arrive there.
   * @param {number[]} place   by mixer number: its place in the order of mixing
   * @returns {void}
   */
  dropBackward(place) {
    const mine = place[this.number];
    this.routes = this.routes.filter((r) => !r.dying || r.to === 0 || place[r.to] > mine);
  }

  /**
   * The bus, cleared the first time something is added to it in this small block.
   * @param {number} n
   * @returns {void}
   */
  feed(n) {
    if (this.fed) return;
    this.busL.fill(0, 0, n);
    this.busR.fill(0, 0, n);
    this.fed = true;
  }

  /**
   * Runs the slots over the bus, then the fader and pan, and adds it into every place it is routed
   * to (other mixer tracks' buses, the master sum), each times its route's level. Skipped (it costs
   * nothing) when nothing came in and the slots have nothing left to ring out.
   * @param {number} n
   * @param {Float32Array} outL   the master sum
   * @param {Float32Array} outR
   * @param {number} at           where this small block goes in the master sum
   * @param {FxBlock} ctx
   * @param {(MixBus|null)[]} buses   by mixer number (index 0, the master, is null)
   * @returns {void}
   */
  process(n, outL, outR, at, ctx, buses) {
    const s = this.strip;
    const chain = s.chain;
    this.levelNow = 0;
    if (!this.fed) {
      if (chain.empty() || chain.asleep()) { s.skip(); this.skipRoutes(); return; }
      // A reverb or delay tail: the slots still run on silence.
      this.feed(n);
    }
    const L = this.busL, R = this.busR;
    if (!chain.empty()) chain.process(L, R, n, ctx);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      const a = L[i] > 0 ? L[i] : -L[i];
      const b = R[i] > 0 ? R[i] : -R[i];
      if (a > peak) peak = a;
      if (b > peak) peak = b;
    }
    this.levelNow = peak;
    const routes = this.routes;
    const one = routes.length === 1 ? routes[0] : null;
    if (one !== null && one.gain === 1 && one.goal === 1) {
      // One route with all of the sound (every mixer track before song format 8): straight in,
      // exactly the numbers it made before routes.
      if (one.to === 0) s.mix(L, R, n, outL, outR, at);
      else {
        const into = /** @type {MixBus} */ (buses[one.to]);
        into.feed(n);
        s.mix(L, R, n, into.busL, into.busR, 0);
      }
      return;
    }
    // Several routes, a route gliding, or none (the meter still reads its level): after the fader
    // and pan into a buffer of its own, then into each place it goes.
    const oL = this.outL, oR = this.outR;
    oL.fill(0, 0, n);
    oR.fill(0, 0, n);
    s.mix(L, R, n, oL, oR, 0);
    const c = this.routeCoef * n / this.block;
    let dead = 0;
    for (let k = 0; k < routes.length; k++) {
      const r = routes[k];
      const g0 = r.gain;
      let g1 = g0 + (r.goal - g0) * c;
      if (Math.abs(g1 - r.goal) < 1e-6) g1 = r.goal;
      if (r.dying && g1 < 1e-5) { g1 = 0; dead++; }
      r.gain = g1;
      if (g0 === 0 && g1 === 0) continue;
      let tL = outL, tR = outR, o = at;
      if (r.to !== 0) {
        const into = /** @type {MixBus} */ (buses[r.to]);
        into.feed(n);
        tL = into.busL; tR = into.busR; o = 0;
      }
      const dg = (g1 - g0) / n;
      let g = g0;
      for (let i = 0; i < n; i++) {
        g += dg;
        tL[o + i] += oL[i] * g;
        tR[o + i] += oR[i] * g;
      }
    }
    if (dead > 0) this.dropDead();
  }

  /**
   * Nothing came in this small block: every route's level may jump to where it is going.
   * @returns {void}
   */
  skipRoutes() {
    let dead = 0;
    for (const r of this.routes) {
      r.gain = r.goal;
      if (r.dying) dead++;
    }
    if (dead > 0) this.dropDead();
  }

  /**
   * Takes the routes that have faded all the way out off the list (in place: no new memory).
   * @returns {void}
   */
  dropDead() {
    const routes = this.routes;
    let w = 0;
    for (let k = 0; k < routes.length; k++) {
      const r = routes[k];
      if (r.dying && r.gain === 0) continue;
      routes[w++] = r;
    }
    routes.length = w;
  }
}

export class MasterStage {
  /**
   * @param {FxEnv} env
   * @param {number} fadeMs
   * @param {{threshold: number, releaseMs: number, ceiling: number}} limiter
   */
  constructor(env, fadeMs, limiter) {
    const sampleRate = env.sampleRate;
    this.coef = 1 - Math.exp(-env.block / ((fadeMs * sampleRate) / 1000));
    this.volume = 1;
    this.goal = 1;
    /** the master's pan as a left and a right gain, now and where they are going (1, 1 = the middle) */
    this.panL = 1;
    this.panR = 1;
    this.goalL = 1;
    this.goalR = 1;
    this.chain = new EffectChain(env);
    /** the shared environment: its panEven says which pan law the song uses */
    this.fxEnv = env;
    this.bufL = new Float32Array(env.block);
    this.bufR = new Float32Array(env.block);
    this.threshold = limiter.threshold;
    this.ceiling = limiter.ceiling;
    /** the limiter's own numbers (tuning.json engine.limiter): a song that never moved the
     *  ceiling knob uses exactly these */
    this.baseThreshold = limiter.threshold;
    this.baseCeiling = limiter.ceiling;
    /** where the threshold and ceiling are going (the ceiling knob glides) */
    this.goalThreshold = limiter.threshold;
    this.goalCeiling = limiter.ceiling;
    /** how much the limiter is on (0..1: the switch fades), and where it is going */
    this.limitOn = 1;
    this.limitGoal = 1;
    /** the share of a fade one sample moves (the switch fades over fadeMs) */
    this.fadeStep = 1 / Math.max(1, (fadeMs * sampleRate) / 1000);
    this.release = Math.exp(-1 / ((limiter.releaseMs * sampleRate) / 1000));
    this.env = 0;
    this.peakL = 0;
    this.peakR = 0;
    /** smallest limiter gain since the meter last read it */
    this.lowestGain = 1;
  }

  /**
   * @param {number} volume
   * @param {Effect[]} effects   the master's slot effects in slot order (gaps left out)
   * @param {number} [pan]       -1..1 (left out = 0, the middle)
   * @param {boolean} [mute]
   * @returns {void}
   */
  set(volume, effects, pan, mute) {
    this.setLevels(volume, pan, mute);
    this.chain.load(effects);
  }

  /**
   * The safety limiter's switch and ceiling (item 62). Left out = on, and the ceiling of
   * tuning.json engine.limiter exactly, so a song that never touched them sounds exactly as before.
   * A ceiling in dB moves the threshold with it (the same distance below the ceiling as before).
   * @param {boolean|undefined} on
   * @param {number|undefined} ceilingDb
   * @returns {void}
   */
  setLimiter(on, ceilingDb) {
    this.limitGoal = on === false ? 0 : 1;
    if (typeof ceilingDb === 'number' && Number.isFinite(ceilingDb)) {
      const c = Math.pow(10, Math.min(0, ceilingDb) / 20);
      this.goalCeiling = c;
      this.goalThreshold = c * (this.baseThreshold / this.baseCeiling);
    } else {
      this.goalCeiling = this.baseCeiling;
      this.goalThreshold = this.baseThreshold;
    }
  }

  /**
   * The master's fader, pan and mute only (automation moves them; the slots stay as they are).
   * @param {number} volume
   * @param {number} [pan]
   * @param {boolean} [mute]
   * @returns {void}
   */
  setLevels(volume, pan, mute) {
    this.goal = mute === true ? 0 : Number.isFinite(volume) ? volume : 1;
    const p = Number.isFinite(pan) ? /** @type {number} */ (pan) : 0;
    const even = this.fxEnv.panEven === true;
    this.goalL = panGainLeft(p, even);
    this.goalR = panGainRight(p, even);
  }

  /**
   * Master effects, master volume and the safety limiter, in place, for one small block.
   * @param {Float32Array} L
   * @param {Float32Array} R
   * @param {number} at
   * @param {number} n
   * @param {FxBlock} ctx
   * @returns {void}
   */
  process(L, R, at, n, ctx) {
    if (!this.chain.empty()) {
      const bl = this.bufL, br = this.bufR;
      for (let i = 0; i < n; i++) { bl[i] = L[at + i]; br[i] = R[at + i]; }
      this.chain.process(bl, br, n, ctx);
      for (let i = 0; i < n; i++) { L[at + i] = bl[i]; R[at + i] = br[i]; }
    }
    const v1 = this.volume + (this.goal - this.volume) * this.coef * n / this.bufL.length;
    const dv = (v1 - this.volume) / n;
    let v = this.volume;
    // The pan: only when it is off the middle (or gliding back), so a master in the middle makes
    // exactly the numbers it made before the master had a pan.
    const panned = this.panL !== 1 || this.panR !== 1 || this.goalL !== 1 || this.goalR !== 1;
    let gL = this.panL, gR = this.panR;
    let dL = 0, dR = 0;
    if (panned) {
      const c = this.coef * n / this.bufL.length;
      const l1 = Math.abs(this.goalL - gL) < 1e-6 ? this.goalL : gL + (this.goalL - gL) * c;
      const r1 = Math.abs(this.goalR - gR) < 1e-6 ? this.goalR : gR + (this.goalR - gR) * c;
      dL = (l1 - gL) / n;
      dR = (r1 - gR) / n;
      this.panL = l1;
      this.panR = r1;
    }
    let env = this.env;
    const rel = this.release;
    // The ceiling knob glides (and lands exactly on its goal, so a ceiling that is not moving
    // adds exactly 0 per sample); the switch fades over fadeMs.
    let thr = this.threshold;
    let ceil = this.ceiling;
    let dThr = 0, dCeil = 0;
    if (thr !== this.goalThreshold || ceil !== this.goalCeiling) {
      const c = this.coef * n / this.bufL.length;
      const t1 = Math.abs(this.goalThreshold - thr) < 1e-7 ? this.goalThreshold : thr + (this.goalThreshold - thr) * c;
      const c1 = Math.abs(this.goalCeiling - ceil) < 1e-7 ? this.goalCeiling : ceil + (this.goalCeiling - ceil) * c;
      dThr = (t1 - thr) / n;
      dCeil = (c1 - ceil) / n;
      this.threshold = t1;
      this.ceiling = c1;
    }
    const on0 = this.limitOn;
    const on1 = on0 === this.limitGoal ? on0 : this.limitGoal > on0 ? Math.min(1, on0 + this.fadeStep * n) : Math.max(0, on0 - this.fadeStep * n);
    this.limitOn = on1;
    // All on: exactly the limiter of every song before the switch existed.
    const allOn = on0 === 1 && on1 === 1;
    const allOff = on0 === 0 && on1 === 0;
    const dOn = (on1 - on0) / n;
    let on = on0;
    let pl = this.peakL, pr = this.peakR, low = this.lowestGain;
    for (let i = at; i < at + n; i++) {
      v += dv;
      let l = L[i] * v;
      let r = R[i] * v;
      if (panned) { gL += dL; gR += dR; l *= gL; r *= gR; }
      // A bad number from anywhere upstream never reaches the speakers.
      if (!(l === l) || l > 1e4 || l < -1e4) l = 0;
      if (!(r === r) || r > 1e4 || r < -1e4) r = 0;
      const a = Math.max(l > 0 ? l : -l, r > 0 ? r : -r);
      // The limiter's level jumps up at once and falls back slowly, so loud peaks are caught
      // on the first sample and the gain comes back without pumping.
      env = a > env ? a : a + (env - a) * rel;
      if (!allOff) {
        thr += dThr;
        ceil += dCeil;
        const g = env > thr ? thr / env : 1;
        let ll = l * g;
        let rr = r * g;
        if (ll > ceil) ll = ceil; else if (ll < -ceil) ll = -ceil;
        if (rr > ceil) rr = ceil; else if (rr < -ceil) rr = -ceil;
        if (allOn) {
          if (g < low) low = g;
          l = ll;
          r = rr;
        } else {
          // Switched on or off just now: from one to the other over a few ms, so it never clicks.
          on += dOn;
          const gg = 1 + (g - 1) * on;
          if (gg < low) low = gg;
          l += (ll - l) * on;
          r += (rr - r) * on;
        }
      }
      L[i] = l;
      R[i] = r;
      const al = l > 0 ? l : -l, ar = r > 0 ? r : -r;
      if (al > pl) pl = al;
      if (ar > pr) pr = ar;
    }
    this.volume = v1;
    this.env = env < 1e-20 ? 0 : env;
    this.peakL = pl; this.peakR = pr; this.lowestGain = low;
  }
}
