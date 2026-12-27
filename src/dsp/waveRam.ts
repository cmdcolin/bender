import { flushDenormal } from './util/softclip.ts'

/** How long the cells take to leak back at either end of the knob. */
const HEAL_FAST_S = 0.04
const HEAL_SLOW_S = 1

// The write follows the drum's own peak, so a quiet hit still fills the word.
// The floor keeps the gap after a hit from being blown up into the table.
const PEAK_FLOOR = 0.05
const PEAK_FALL_S = 0.02
/** Under this the drum machine is turned down, and there is nothing to write. */
const SILENT = 1e-3

/** How much of a sine has to be left for the table to count as healed. */
const HEALED = 1e-4

/** A RAM in the wave table's socket, its write strobe on the drum machine's
    trigger line. A hit runs the write counter once through the table, so the
    drum's first few hundredths of a second is the wave every operator reads,
    and the cells leak back to a sine. */
export class WaveRam {
  readonly table: Float64Array
  /** Whether anything but the sine is in it. */
  bent = false
  private readonly sine: Float64Array
  private readonly sr: number
  private readonly fall: number
  private at: number
  private peak = 0
  private heal = 0

  constructor(sr: number, sine: Float64Array) {
    this.sr = sr
    this.sine = sine
    this.table = sine.slice()
    this.at = sine.length
    this.fall = Math.exp(-1 / (PEAK_FALL_S * sr))
  }

  /** A block's leak, `n` samples of it, at a knob from just over 0 to 1. */
  leak(knob: number, n: number) {
    const secs = HEAL_FAST_S * Math.pow(HEAL_SLOW_S / HEAL_FAST_S, knob)
    this.heal = 1 - Math.exp(-n / (secs * this.sr))
    if (!this.bent) return
    const { table, sine, heal } = this
    let off = 0
    for (let i = 0; i < table.length; i++) {
      const d = (sine[i]! - table[i]!) * (1 - heal)
      table[i] = sine[i]! - d
      off = Math.max(off, Math.abs(d))
    }
    if (off < HEALED && this.at >= table.length) this.clear()
  }

  /** One sample of the drum machine's output, and whether a hit landed on it. */
  write(x: number, hit: boolean) {
    this.peak = flushDenormal(Math.max(Math.abs(x), this.peak * this.fall))
    if (hit) this.at = 0
    if (this.at >= this.table.length || this.peak < SILENT) return
    this.table[this.at++] = x / Math.max(this.peak, PEAK_FLOOR)
    this.bent = true
  }

  /** The ROM back in its socket. */
  clear() {
    if (!this.bent) return
    this.table.set(this.sine)
    this.bent = false
    this.at = this.table.length
  }
}
