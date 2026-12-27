import { IDX } from '../../engine/params.ts'
import { DEST } from '../modbus.ts'
import { clamp01 } from '../util/clamp.ts'
import { A3_HZ, octaves } from '../util/pitch.ts'
import { mulberry32, type Rng } from '../util/rng.ts'
import { flushDenormal } from '../util/softclip.ts'

import type { Ctx, Stage, StereoBlock } from '../stage.ts'

export const TV_FOLLOW = ['off', 'Plinky’s tune']

/** Octaves the bay swings the line rate at a full push. */
export const TV_LINE_OCT = 2
const MIN_HZ = 20
const MAX_HZ = 4000

// The sync separator: a peak near the tallest of late starts a line. How long it
// remembers a tall one, and how near counts, both climb with the Sync knob. It
// listens through a capacitor, so a sound that sits to one side still crosses
// zero, which is what arms it again.
const RECALL_S = 0.04
const RECALL_SPAN = 30
const TALL = 0.6
const TALL_SPAN = 0.3
const QUIET = 0.003

// With nothing to sync to the set replays its last line, then blanks.
const KEEP_S = 0.15
const KEEP_SPAN = 8
const KEEP_MAX_S = 1
const BLANK_S = 0.25
const RING_S = 1.6

/** Under the board's lowest note, for the coupling capacitors either side. */
const COUPLE_HZ = 15
// Every line starts on a peak, so one much shorter than the wave is mostly a
// level, which the capacitor takes out. This is the part of the loudness lost
// that way put back, up to double at a thousand lines a second.
const MAKEUP_HZ = 1000
const MAKEUP_MAX = 2

/** Samples a cut from one line to the next is faded over. */
const SEAM = 48
const GHOST_S = 0.0061

/** Turns of a line the picture rolls a line, at no hold at all. */
const ROLL = 0.09
const ROLL_WALK = 0.12
const ROLL_DRAG = 0.05
const FLAG_TURNS = 0.027
const TEAR_NOISE = 0.35

/** One side's scan: how far behind now it reads, and what it is fading from. */
class Scan {
  back = 0
  from = 0
  seam = 0

  cut(back: number) {
    this.from = this.back
    this.back = back
    this.seam = SEAM
  }

  reset() {
    this.back = 0
    this.from = 0
    this.seam = 0
  }
}

// A television's horizontal hold, with the board as its picture. A line
// oscillator runs at its own rate and the sync separator nudges it at each tall
// peak. Every line starts again from the last peak, so the board comes out cut
// into lines of one length that all begin on a peak: a pitch, with the timbre
// of whatever made the peak. Loosen the hold and the lines start late by an
// amount that creeps, which rolls the picture.
//
// Lines replay at the speed they were recorded, so a scan stays the same
// distance behind the write head for the whole of a line and never meets it.
export class Tv implements Stage {
  label = 'tv'
  private readonly sr: number
  private readonly seed: number
  private readonly ringL: Float32Array
  private readonly ringR: Float32Array
  private readonly mask: number
  private readonly ghostLag: number
  private readonly left = new Scan()
  private readonly right = new Scan()
  private rng: Rng
  private at = 0
  /** Samples since the last sync peak. */
  private age: number
  private tall = 0
  private armed = true
  private lit = 0
  private readonly couple: number
  private readonly couplers = new Float64Array(3)
  private phase = 0
  private roll = 0
  private walk = 0
  private flag = 0
  private odd = false
  private melody = A3_HZ

  constructor(sr: number, seed = 1) {
    this.sr = sr
    this.seed = seed
    this.rng = mulberry32(seed)
    const size = 1 << Math.ceil(Math.log2(RING_S * sr))
    this.ringL = new Float32Array(size)
    this.ringR = new Float32Array(size)
    this.mask = size - 1
    this.age = size
    this.ghostLag = Math.round(GHOST_S * sr)
    this.couple = 1 - Math.exp((-2 * Math.PI * COUPLE_HZ) / sr)
  }

  when(p: Float32Array) {
    return p[IDX.tvMix]! > 0
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const { sr, ringL, ringR, mask, ghostLag, left, right } = this
    const mix = p[IDX.tvMix]!
    const line = p[IDX.tvLine]!
    const baseHold = p[IDX.tvHold]!
    const sync = p[IDX.tvSync]!
    const tear = p[IDX.tvTear]!
    const ghost = p[IDX.tvGhost]!
    const level = 1 / (1 + ghost)
    const interlaced = p[IDX.tvInterlace]! >= 0.5
    const follow = p[IDX.tvFollow]! >= 0.5
    const lineLane = ctx.mod.read(DEST.tvLine)
    const holdLane = ctx.mod.read(DEST.tvHold)
    const fall = Math.exp(-1 / (RECALL_S * RECALL_SPAN ** sync * sr))
    const near = TALL + TALL_SPAN * sync
    const keep = Math.min(KEEP_S * KEEP_SPAN ** sync, KEEP_MAX_S) * sr
    const blank = BLANK_S * sr
    const oldest = mask - ghostLag

    for (let i = 0; i < io.n; i++) {
      const l = io.l[i]!
      const r = io.r[i]!
      const at = this.at
      ringL[at] = l
      ringR[at] = r
      const x = this.coupled(0, 0.5 * (l + r))
      this.tall = flushDenormal(Math.max(x, this.tall * fall))
      const hold = holdLane ? clamp01(baseHold + holdLane[i]!) : baseHold
      if (this.age < mask) this.age++
      if (this.armed && x > near * this.tall && x > QUIET) {
        this.armed = false
        this.age = 0
        const early = this.phase < 0.5 ? this.phase : this.phase - 1
        this.phase -= 0.5 * hold * early
      } else if (x < 0) this.armed = true

      let hz = line
      if (follow) {
        const sung = ctx.trig.melodyHz[i]!
        if (sung > 0) this.melody = sung
        hz *= this.melody / A3_HZ
      }
      if (lineLane) hz *= octaves(TV_LINE_OCT * lineLane[i]!)
      hz = Math.min(Math.max(hz, MIN_HZ), MAX_HZ)
      this.phase += hz / sr
      if (this.phase >= 1) {
        this.phase -= 1
        const late = this.lateness(hold, tear) * (sr / hz)
        const back = Math.min(Math.round(this.age + late), oldest)
        this.odd = !this.odd
        if (!interlaced || this.odd) left.cut(back)
        if (!interlaced || !this.odd) right.cut(back)
      }

      const bright =
        this.age < keep ? 1 : Math.max(1 - (this.age - keep) / blank, 0)
      this.lit = Math.min(bright, this.lit + 1 / SEAM)
      const gain =
        this.lit * level * Math.min(1 + hz / MAKEUP_HZ, MAKEUP_MAX) * mix
      const wl = this.coupled(1, this.scan(ringL, left, ghost))
      const wr = this.coupled(2, this.scan(ringR, right, ghost))
      io.l[i] = l * (1 - mix) + wl * gain
      io.r[i] = r * (1 - mix) + wr * gain
      this.at = (at + 1) & mask
    }
  }

  /** How late the next line starts, in lines: what the picture has rolled by,
      and what the picture's own brightness pulls out of its edge. */
  private lateness(hold: number, tear: number) {
    const rand = this.rng
    const loose = (1 - hold) * (1 - hold)
    this.walk += loose * ROLL_WALK * (2 * rand() - 1) - ROLL_DRAG * this.walk
    this.roll += loose * ROLL + this.walk
    this.roll -= Math.floor(this.roll)
    if (rand() < hold * hold * hold) this.roll = 0
    this.flag += FLAG_TURNS
    this.flag -= Math.floor(this.flag)
    const bow = 0.5 + 0.5 * Math.sin(2 * Math.PI * this.flag)
    return (
      this.roll +
      tear * (bow * Math.min(2 * this.tall, 1) + TEAR_NOISE * rand())
    )
  }

  /** `x` through one of the coupling capacitors. */
  private coupled(k: number, x: number) {
    const held = this.couplers[k]! + this.couple * (x - this.couplers[k]!)
    this.couplers[k] = flushDenormal(held)
    return x - held
  }

  private scan(ring: Float32Array, s: Scan, ghost: number) {
    const v = this.picture(ring, s.back, ghost)
    if (s.seam === 0) return v
    const w = s.seam-- / SEAM
    return v * (1 - w) + this.picture(ring, s.from, ghost) * w
  }

  /** The board `back` samples ago, and its ghost behind it. */
  private picture(ring: Float32Array, back: number, ghost: number) {
    const v = ring[(this.at - back) & this.mask]!
    return ghost > 0
      ? v - ghost * ring[(this.at - back - this.ghostLag) & this.mask]!
      : v
  }

  sleep() {
    this.panic()
  }

  panic() {
    this.ringL.fill(0)
    this.ringR.fill(0)
    this.left.reset()
    this.right.reset()
    this.rng = mulberry32(this.seed)
    this.at = 0
    this.age = this.mask
    this.tall = 0
    this.armed = true
    this.lit = 0
    this.couplers.fill(0)
    this.phase = 0
    this.roll = 0
    this.walk = 0
    this.flag = 0
    this.odd = false
    this.melody = A3_HZ
  }
}
