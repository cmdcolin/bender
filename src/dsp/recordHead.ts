import { lpCoef, OnePoleLP } from './util/onepole.ts'
import { stepAt } from './util/rate.ts'
import { mulberry32, type Rng } from './util/rng.ts'
import { softclip } from './util/softclip.ts'

// What the record head does to a tape on the way down. The oxide takes the top
// off whatever passes, so Wear is a low-pass the signal goes through each time
// it is written, sweeping from nearly open to a telephone. Hiss is noise laid
// onto the medium, coloured by the bias lowpass; it goes down with everything
// else, so every lap re-records the last lap's hiss under a fresh one. The
// square keeps the bottom of the knob quiet and full is -26 dBFS.
const WORN_TOP_HZ = 18000
const WORN_FLOOR = 0.05
const HISS_FULL = 0.05
const HISS_COLOR = 0.35

// Hold turns the write up by how far it fell short of what was under the head,
// measured as two slow envelopes. It only ever turns up, so a loud new layer
// goes on untouched, and it stops at double so a loop faded on purpose is not
// pulled back from the floor.
const HOLD_HZ = 10
const HOLD_MAX = 2

export class RecordHead {
  private readonly wear = new OnePoleLP()
  private readonly hissColor = new OnePoleLP()
  private readonly hissCoef: number
  private readonly holdCoef: number
  private readonly hissRng: Rng
  private readonly sr: number
  private wearCoef = 0
  private hiss = 0
  private hold = 0
  private envOld = 0
  private envLaid = 0

  constructor(sr: number, seed: number) {
    this.sr = sr
    this.hissCoef = stepAt(HISS_COLOR, sr)
    this.holdCoef = lpCoef(HOLD_HZ, sr)
    this.hissRng = mulberry32(seed)
  }

  /** The three knobs, 0 to 1, once a block. */
  set(wear: number, hiss: number, hold: number) {
    this.wearCoef =
      wear > 0 ? lpCoef(WORN_TOP_HZ * Math.pow(WORN_FLOOR, wear), this.sr) : 0
    this.hiss = hiss * hiss * HISS_FULL
    this.hold = hold
  }

  /** What is left on the tape of `laid`, where `was` was before.

      Saturating, because the medium does. With nothing erased the laps pile up,
      and a tape that took them linearly would be at ten times full scale in a
      dozen passes; oxide instead runs out of room and the pile turns into
      distortion, which is what a loop left running is supposed to become. */
  lay(was: number, laid: number) {
    let x = laid
    if (this.wearCoef > 0) x = this.wear.process(x, this.wearCoef)
    if (this.hold > 0) {
      this.envOld += this.holdCoef * (Math.abs(was) - this.envOld)
      this.envLaid += this.holdCoef * (Math.abs(softclip(x)) - this.envLaid)
      const short = this.envOld / (this.envLaid + 1e-5)
      x *= Math.pow(Math.min(Math.max(short, 1), HOLD_MAX), this.hold)
    }
    if (this.hiss > 0) {
      const white = this.hissRng() * 2 - 1
      x += this.hiss * this.hissColor.process(white, this.hissCoef)
    }
    return softclip(x)
  }

  reset() {
    this.wear.reset()
    this.hissColor.reset()
    this.envOld = 0
    this.envLaid = 0
  }
}
