import { MACHINES } from '../../machines.ts'
import { clamp01 } from '../util/clamp.ts'
import { Mdct } from '../util/mdct.ts'
import { mulberry32, type Rng } from '../util/rng.ts'
import { flushDenormal, softclip } from '../util/softclip.ts'

import type { Ctx } from '../stage.ts'

// The decoder's coefficient memory, kept as partials: each slot holds one
// sine's level, frequency and phase, so a held slot sounds as a steady sine
// where a held coefficient with its sign scrambled sounds as hiss. A second
// transform fills the memory from the decoded signal, longer than the codec's
// own so that a chord stays apart, and real as well as imaginary because a
// phase needs both.

const STAMPS = [
  'Clatter',
  'Plinky',
  'Glint',
  'Parlor',
  'Growler',
  'Howler',
  'Prattle',
] as const
export const CODEC_STAMP = ['off', ...STAMPS, 'the mic']
const STAMP_TAP = STAMPS.map(name => MACHINES.findIndex(m => m.name === name))
const STAMP_MIC = CODEC_STAMP.length - 1

const LINES = 9
export const CODEC_STUCK = [
  'none',
  ...Array.from({ length: LINES }, (_, bit) => `A${bit}`),
]

const FAST_SR = 64000
const WAKE_HOPS = 3
const FADE_S = 0.05
const FULL_AT = 0.2
const HOLD_AT = 0.995
const SHORT_S = 0.15
const LONG_S = 30
const FLOOR = 1e-5
const SIDELOBE = 0.02
const SHIMMER = 0.3
const CLIMB_OCT_S = 3
const HOME_OCT_S = 0.5
const FEW = 3
const FAINT = 0.003
const BASS_HZ = 2000
const MAX_MAKEUP = 30
const LOUD = 0.2
const PAN = 0.8
const PAN_FLOOR_HZ = 150
const DB_BINS = 256
const DB_STEP = 0.5

const STAMP_BANDS = 12
const STAMP_LOW_HZ = 80
const STAMP_HIGH_HZ = 7600
const STAMP_Q = 2.4
const STAMP_ATTACK_S = 0.002
const STAMP_RELEASE_S = 0.08
const STAMP_GAIN = 8

const HALF_PI = Math.PI / 2

/** The sine window's own spectrum, `d` bins off a tone, against its peak. */
function lobe(d: number, cos: number) {
  const den = 1 - 4 * d * d
  return den < 1e-6 && den > -1e-6 ? Math.PI / 4 : cos / den
}

class Bandpass {
  private a = 0
  private b = 0
  private readonly g: number
  private readonly k = 1 / STAMP_Q
  private readonly h: number
  constructor(hz: number, sr: number) {
    this.g = Math.tan((Math.PI * Math.min(hz, sr * 0.45)) / sr)
    this.h = 1 / (1 + this.g * (this.g + this.k))
  }
  run(x: number) {
    const v1 = this.h * (this.a + this.g * (x - this.b))
    const v2 = this.b + this.g * v1
    this.a = flushDenormal(2 * v1 - this.a)
    this.b = flushDenormal(2 * v2 - this.b)
    return v1 * this.k
  }
  reset() {
    this.a = 0
    this.b = 0
  }
}

// A vocoder: the bands of one signal set the gain of the same bands in the
// cloud, on the sample they arrive.
class Stamp {
  private readonly key: Bandpass[]
  private readonly mid: Bandpass[]
  private readonly side: Bandpass[]
  private readonly env = new Float64Array(STAMP_BANDS)
  private readonly attack: number
  private readonly release: number
  m = 0
  s = 0

  constructor(sr: number) {
    const bank = () =>
      Array.from(
        { length: STAMP_BANDS },
        (_, b) =>
          new Bandpass(
            STAMP_LOW_HZ *
              (STAMP_HIGH_HZ / STAMP_LOW_HZ) ** (b / (STAMP_BANDS - 1)),
            sr,
          ),
      )
    this.key = bank()
    this.mid = bank()
    this.side = bank()
    this.attack = 1 - Math.exp(-1 / (STAMP_ATTACK_S * sr))
    this.release = 1 - Math.exp(-1 / (STAMP_RELEASE_S * sr))
  }

  run(m: number, s: number, key: number) {
    const { env, attack, release } = this
    let outM = 0
    let outS = 0
    for (let b = 0; b < STAMP_BANDS; b++) {
      const level = Math.abs(this.key[b]!.run(key))
      const was = env[b]!
      const now = flushDenormal(
        was + (level - was) * (level > was ? attack : release),
      )
      env[b] = now
      outM += this.mid[b]!.run(m) * now
      outS += this.side[b]!.run(s) * now
    }
    this.m = softclip(outM * STAMP_GAIN)
    this.s = softclip(outS * STAMP_GAIN)
  }

  reset() {
    for (const bank of [this.key, this.mid, this.side])
      for (const f of bank) f.reset()
    this.env.fill(0)
  }
}

/** One channel's spectrum on its way to sound, and the overlap it leaves. */
class Voice {
  readonly re: Float64Array
  readonly im: Float64Array
  readonly ready: Float64Array
  readonly tail: Float64Array
  constructor(n: number) {
    this.re = new Float64Array(n)
    this.im = new Float64Array(n)
    this.ready = new Float64Array(n)
    this.tail = new Float64Array(n)
  }
  reset() {
    this.ready.fill(0)
    this.tail.fill(0)
  }
}

export class CodecCloud {
  /** What the cloud plays this sample. */
  m = 0
  s = 0

  private readonly sr: number
  private readonly n: number
  private readonly mdct: Mdct
  private readonly input: Float64Array
  private readonly frame: Float64Array
  private readonly flip: Float64Array
  private readonly flipped: Float64Array
  private readonly power: Float64Array
  private readonly mag: Float64Array
  private readonly at: Float64Array
  private phase: Float64Array
  private phaseBelow: Float64Array
  private readonly pan: Float64Array
  /** How much each slot counts when the sieve looks for the loudest, less in
      the bass, as it does for an ear. */
  private readonly ear: Float64Array
  private readonly mid: Voice
  private readonly side: Voice
  private readonly heights = new Uint16Array(DB_BINS)
  private readonly stamp: Stamp
  private readonly rng: Rng
  private readonly fade: number
  private pos = 0
  private hops = 0
  private gain = 0
  private up = 0
  private stamped = false

  private smear = 0
  private climb = 0
  private sieve = 0
  private stuck = 0
  private frozen = false
  private key: Float32Array | null = null

  constructor(sr: number, seed: number) {
    const n = sr > FAST_SR ? 4096 : 2048
    this.sr = sr
    this.n = n
    this.mdct = new Mdct(n)
    this.input = new Float64Array(2 * n)
    this.frame = new Float64Array(2 * n)
    this.flip = new Float64Array(2 * n)
    this.flipped = new Float64Array(n)
    this.power = new Float64Array(n)
    this.mag = new Float64Array(n)
    this.at = new Float64Array(n)
    this.phase = new Float64Array(n)
    this.phaseBelow = new Float64Array(n)
    this.mid = new Voice(n)
    this.side = new Voice(n)
    this.stamp = new Stamp(sr)
    this.rng = mulberry32(seed)
    this.fade = 1 / (FADE_S * sr)
    const dice = mulberry32(seed ^ 0x5a5a)
    const low = PAN_FLOOR_HZ / (sr / 2 / n)
    const bass = BASS_HZ / (sr / 2 / n)
    this.ear = Float64Array.from({ length: n }, (_, k) => (k / (k + bass)) ** 2)
    this.pan = Float64Array.from({ length: n }, (_, k) =>
      k < low ? 0 : PAN * (dice() * 2 - 1),
    )
  }

  static cords(stamp: number) {
    const tap = STAMP_TAP[Math.round(stamp) - 1] ?? -1
    return tap < 0 ? 0 : 1 << tap
  }

  /** Up, or still fading out. */
  get sounding() {
    return this.gain > 0
  }

  /** Reads the block's knobs; false while the cloud has nothing to do. */
  set(
    smear: number,
    climb: number,
    sieve: number,
    stuck: number,
    stamp: number,
    frozen: boolean,
    ctx: Ctx,
  ) {
    if (smear <= 0 && this.gain === 0) {
      if (this.hops > 0 || this.pos > 0) this.reset()
      return false
    }
    this.smear = clamp01(smear)
    this.climb = Math.min(Math.max(climb, -1), 1)
    this.sieve = Math.min(Math.max(sieve, -1), 1)
    this.stuck = Math.round(stuck)
    this.frozen = frozen
    const from = Math.round(stamp)
    this.key =
      from === STAMP_MIC
        ? ctx.mic
        : from > 0
          ? ctx.trig.outs[STAMP_TAP[from - 1]!]!
          : null
    if (this.stamped && !this.key) this.stamp.reset()
    this.stamped = this.key !== null
    return true
  }

  /** Takes one decoded sample and leaves the mix of it and the cloud in `m`
      and `s`. */
  run(m: number, s: number, i: number) {
    const { pos, n } = this
    this.input[n + pos] = m
    let cm = this.mid.ready[pos]!
    let cs = this.side.ready[pos]!
    if (this.key) {
      this.stamp.run(cm, cs, this.key[i]!)
      cm = this.stamp.m
      cs = this.stamp.s
    }
    const to = this.hops < WAKE_HOPS ? 0 : Math.min(this.smear / FULL_AT, 1)
    this.gain += Math.min(Math.max(to - this.gain, -this.fade), this.fade)
    const g = this.gain
    this.m = m + (cm - m) * g
    this.s = s + (cs - s) * g
    this.pos = pos + 1
    if (this.pos === n) {
      this.pos = 0
      this.turn()
    }
  }

  private turn() {
    const { input, n } = this
    const listening = !this.frozen || this.hops < WAKE_HOPS
    this.move()
    this.age()
    if (listening) this.read()
    input.copyWithin(0, n, 2 * n)
    if (this.hops < WAKE_HOPS) this.hops++
    this.draw()
    this.play(this.mid)
    this.play(this.side)
  }

  // The memory stands still and the read head climbs an octave across it, with
  // a second head an octave below fading in as the first fades out, so the
  // climb has no top to reach.
  private move() {
    const hop = this.n / this.sr
    let up = this.up
    if (this.climb !== 0)
      up += CLIMB_OCT_S * this.climb * Math.abs(this.climb) * hop
    else if (up > 0) {
      const step = HOME_OCT_S * hop
      if (up < 0.5) up = Math.max(up - step, 0)
      else up += step
      if (up >= 1) {
        this.swapHeads()
        up = 0
      }
    }
    if (up >= 1 || up < 0) {
      this.swapHeads()
      up -= Math.floor(up)
      if (up >= 1) up = 0
    }
    this.up = up
  }

  private swapHeads() {
    const was = this.phase
    this.phase = this.phaseBelow
    this.phaseBelow = was
  }

  private age() {
    const { mag, at, phase, phaseBelow, n, rng } = this
    const s = this.smear
    const keep =
      this.frozen || s >= HOLD_AT
        ? 1
        : 10 ** ((-3 * n) / this.sr / (SHORT_S * (LONG_S / SHORT_S) ** s))
    const ratio = Math.PI * 2 ** this.up
    const loose = SHIMMER + Math.max(-this.sieve, 0) * (2 * Math.PI - SHIMMER)
    for (let k = 0; k < n; k++) {
      const m = mag[k]!
      if (m === 0) continue
      mag[k] = m * keep < FLOOR ? 0 : m * keep
      const wander = (rng() - 0.5) * loose
      const step = at[k]! * ratio
      phase[k] = wrap(phase[k]! + step + wander)
      phaseBelow[k] = wrap(phaseBelow[k]! + step / 2 + wander)
    }
  }

  private read() {
    const { input, frame, flip, flipped, power, mdct, n } = this
    const { re, im } = this.mid
    for (let i = 0; i < 2 * n; i++) {
      const x = input[i]!
      frame[i] = x
      flip[2 * n - 1 - i] = x
    }
    mdct.forward(frame, re)
    mdct.forward(flip, flipped)
    for (let k = 0; k < n; k++) {
      const a = re[k]!
      const b = k & 1 ? -flipped[k]! : flipped[k]!
      im[k] = b
      power[k] = a * a + b * b
    }
    const unit = (2 * n) / Math.PI
    const least = (FLOOR * unit) ** 2
    const down = 2 ** -this.up
    for (let k = 1; k < n - 1; k++) {
      const p = power[k]!
      const below = power[k - 1]!
      const above = power[k + 1]!
      if (p <= least || p <= below || p < above) continue
      const near = Math.max(
        k > 1 ? power[k - 2]! : 0,
        k > 2 ? power[k - 3]! : 0,
        k < n - 2 ? power[k + 2]! : 0,
        k < n - 3 ? power[k + 3]! : 0,
      )
      if (p < SIDELOBE * near) continue
      const side = Math.sqrt(Math.max(below, above) / p)
      const off = Math.max((3 * side - 1) / (2 * (1 + side)), 0)
      const d = above > below ? off : -off
      const level = Math.sqrt(p) / (unit * lobe(d, Math.cos(Math.PI * d)))
      const turned = Math.atan2(im[k]!, re[k]!) + HALF_PI * (3 * (k & 3) + 1.5)
      this.keep((k + 0.5 + d) * down, level, turned)
    }
  }

  private keep(at: number, level: number, phase: number) {
    const { mag, n } = this
    const slot = Math.floor(at)
    if (slot < 1 || slot >= n - 1 || level < mag[slot]!) return
    for (let k = slot - 1; k <= slot + 1; k += 2)
      if (mag[k]! > 0 && Math.abs(this.at[k]! - at) < 1) {
        if (mag[k]! > level) return
        mag[k] = 0
      }
    mag[slot] = level
    this.at[slot] = at
    this.phase[slot] = phase
    this.phaseBelow[slot] = phase
  }

  private draw() {
    const { mag, at, phase, phaseBelow, pan, mid, side, n, up } = this
    mid.re.fill(0)
    mid.im.fill(0)
    side.re.fill(0)
    side.im.fill(0)
    let all = 0
    let most = 0
    for (let k = 0; k < n; k++) {
      const m = mag[k]!
      if (m > most) most = m
      all += m * m
    }
    if (most === 0) return
    const cut = this.sieve === 0 ? 0 : this.rank(most * FAINT)
    let kept = all
    if (this.sieve !== 0) {
      kept = 0
      for (let k = 0; k < n; k++)
        if (this.passes(k, cut)) kept += mag[k]! * mag[k]!
    }
    if (kept === 0) return
    const level =
      Math.min(Math.sqrt(all / kept), MAX_MAKEUP) /
      Math.sqrt(1 + all / 2 / LOUD)
    const ratio = 2 ** up
    const above = level * Math.cos(HALF_PI * up)
    const below = level * Math.sin(HALF_PI * up)
    const bit = this.stuck > 0 ? 1 << (this.stuck - 1) : 0
    for (let k = 0; k < n; k++) {
      const m = mag[k]!
      if (m === 0 || (k & bit) !== 0 || !this.passes(k, cut)) continue
      const f = at[k]!
      const p = pan[k]!
      const a = phase[k]!
      this.sine(f * ratio, m * above, a, p)
      if (bit > 0) this.sine((f + bit) * ratio, m * above, a, -p)
      if (up > 0) {
        const b = phaseBelow[k]!
        this.sine((f * ratio) / 2, m * below, b, p)
        if (bit > 0) this.sine(((f + bit) * ratio) / 2, m * below, b, -p)
      }
    }
  }

  private passes(k: number, cut: number) {
    return this.sieve > 0
      ? this.mag[k]! * this.ear[k]! >= cut
      : this.sieve === 0 || this.mag[k]! < cut
  }

  /** The level that splits the partials the sieve keeps from the rest, counted
      among those louder than `least`. */
  private rank(least: number) {
    const { heights, mag, ear, n, sieve } = this
    let count = 0
    for (let k = 0; k < n; k++) if (mag[k]! > least) count++
    const want =
      sieve > 0
        ? FEW * Math.max(count / FEW, 1) ** (1 - sieve)
        : Math.max(count * 0.7, 1) ** -sieve
    heights.fill(0)
    for (let k = 0; k < n; k++) {
      const m = sieve > 0 ? mag[k]! * ear[k]! : mag[k]!
      if (m > 0) heights[rung(m)]!++
    }
    let seen = 0
    let r = 0
    while (r < DB_BINS - 1) {
      seen += heights[r]!
      if (seen >= Math.round(want)) break
      r++
    }
    return 10 ** ((TOP_DB - (r + 1) * DB_STEP) / 20)
  }

  // One sine, drawn as the four bins around it under the window it will play
  // through.
  private sine(at: number, level: number, phase: number, pan: number) {
    const { mid, side, n } = this
    const base = Math.floor(at - 0.5)
    if (base < 1 || base >= n - 2) return
    const d = at - 0.5 - base
    const cos = Math.cos(Math.PI * d)
    const size = (level * 2 * n) / Math.PI
    const turned = phase - HALF_PI * (3 * ((base - 1) & 3) + 1.5)
    let x = size * Math.cos(turned)
    let y = size * Math.sin(turned)
    for (let j = -1; j < 3; j++) {
      const w = lobe(d - j, j & 1 ? -cos : cos)
      const k = base + j
      mid.re[k]! += x * w
      mid.im[k]! += y * w
      side.re[k]! += x * w * pan
      side.im[k]! += y * w * pan
      const was = x
      x = -y
      y = was
    }
  }

  private play(voice: Voice) {
    const { frame, flip, flipped, mdct, n } = this
    const { re, im, ready, tail } = voice
    mdct.inverse(re, frame)
    for (let k = 0; k < n; k++) flipped[k] = k & 1 ? -im[k]! : im[k]!
    mdct.inverse(flipped, flip)
    for (let k = 0; k < n; k++) {
      ready[k] = tail[k]! + (frame[k]! + flip[2 * n - 1 - k]!) / 2
      tail[k] = (frame[n + k]! + flip[n - 1 - k]!) / 2
    }
  }

  reset() {
    this.input.fill(0)
    this.mag.fill(0)
    this.mid.reset()
    this.side.reset()
    this.stamp.reset()
    this.pos = 0
    this.hops = 0
    this.gain = 0
    this.up = 0
  }
}

const TOP_DB = 20
const rung = (m: number) =>
  Math.min(
    Math.max(Math.floor((TOP_DB - 20 * Math.log10(m)) / DB_STEP), 0),
    DB_BINS - 1,
  )

const wrap = (x: number) => x - 2 * Math.PI * Math.floor(x / (2 * Math.PI))
