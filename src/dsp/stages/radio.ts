import { IDX } from '../../engine/params.ts'
import { MACHINES } from '../../machines.ts'
import { DEST } from '../modbus.ts'
import { clamp, clamp01 } from '../util/clamp.ts'
import { DelayLine } from '../util/delayline.ts'
import { DcBlocker, lpCoef } from '../util/onepole.ts'
import { octaves } from '../util/pitch.ts'
import { mulberry32, type Rng } from '../util/rng.ts'
import { flushDenormal, softclip } from '../util/softclip.ts'

import type { Ctx, Stage, StereoBlock } from '../stage.ts'

// A one-transistor FM transmitter the board plays into, and the pocket radio
// tuned to it, kept as the complex envelope of the radio band: each station is
// a carrier turning at its own distance from the dial, the receiver sees their
// sum through its IF filter, and what comes out is how fast that sum turns.
// FM capture, the threshold's clicks and the whistle between two carriers all
// fall out of the sum. A phase needs the signal and its rival at the sample
// they happen, so the band runs at about 192 kHz.

const STATIONS = [
  'Clatter',
  'Plinky',
  'Glint',
  'Parlor',
  'Growler',
  'Howler',
  'Prattle',
] as const
export const RADIO_MAX_GAP_HZ = 50000
export const RADIO_RIVAL = ['none', ...STATIONS, 'the mic']
const RIVAL_TAP = STATIONS.map(name => MACHINES.findIndex(m => m.name === name))
const RIVAL_MIC = RADIO_RIVAL.length - 1
export const RADIO_KEYING = ['always on', 'when it sounds']

const BAND_SR = 192000
const RADIO_IF_HZ = 24000
const RADIO_DIAL_HZ = 50000
// Past this the ratio detector's curve folds back, so a carrier swung too far
// comes out quieter instead of louder.
const DETECTOR_HZ = 40000
const EMPHASIS_HZ = 3183
const AUDIO_HZ = 15000
const DC_HZ = 20
// Where the hiss sits under a full carrier in the IF, and how far the end of
// the Distance knob takes the carrier down into it.
const QUIET_DB = -46
const FAR_DB = 50
const AFC_HZ = 3
const AFC_REACH = 45000
// The transmitter shares its cells with the board's output stage, so what the
// board is playing pulls on the carrier as well as what the toy does.
const RAIL_DRIFT_HZ = 45000
const RAIL_LOSS = 1
const TOY_LOAD = 0.7
const OUTPUT_LOAD = 1
const KEY_ATTACK_S = 0.001
const KEY_RELEASE_S = 0.07
const KEY_OPEN = 0.2
const FADE_HZ = 0.45
const FADE_WANDER_HZ = 0.6
const LID = 1.25
// The two filters' delay, which the dry path waits as well.
const LAG_S = 72e-6

const TURN = 1024
const QUARTER = TURN / 4
const SINE = Float64Array.from({ length: TURN + QUARTER + 1 }, (_, i) =>
  Math.sin((2 * Math.PI * i) / TURN),
)

/** Sine of a phase counted in turns, from 0 up to 1. */
function sin1(turns: number) {
  const t = turns * TURN
  const i = t | 0
  const a = SINE[i]!
  return a + (t - i) * (SINE[i + 1]! - a)
}

/** And its cosine. */
function cos1(turns: number) {
  const t = turns * TURN + QUARTER
  const i = t | 0
  const a = SINE[i]!
  return a + (t - i) * (SINE[i + 1]! - a)
}

const wrapTurn = (t: number) => t - Math.floor(t)

const POLE_QS = [0.51763809, Math.SQRT1_2, 1.93185165]

/** The coefficients of a sixth-order Butterworth low-pass, three at a time. */
function butterworth(hz: number, sr: number) {
  const w = (2 * Math.PI * Math.min(hz, sr * 0.45)) / sr
  const cos = Math.cos(w)
  return Float64Array.from(
    POLE_QS.flatMap(q => {
      const alpha = Math.sin(w) / (2 * q)
      return [
        (1 - cos) / 2 / (1 + alpha),
        (-2 * cos) / (1 + alpha),
        (1 - alpha) / (1 + alpha),
      ]
    }),
  )
}

/** One sample through one of the low-passes, whose state starts at `at`. The
    hiss never stops, so nothing here decays into denormals. */
function lowpass(c: Float64Array, s: Float64Array, at: number, x: number) {
  const b0 = c[0]! * x
  const y0 = b0 + s[at]!
  s[at] = 2 * b0 - c[1]! * y0 + s[at + 1]!
  s[at + 1] = b0 - c[2]! * y0
  const b1 = c[3]! * y0
  const y1 = b1 + s[at + 2]!
  s[at + 2] = 2 * b1 - c[4]! * y1 + s[at + 3]!
  s[at + 3] = b1 - c[5]! * y1
  const b2 = c[6]! * y1
  const y2 = b2 + s[at + 4]!
  s[at + 4] = 2 * b2 - c[7]! * y2 + s[at + 5]!
  s[at + 5] = b2 - c[8]! * y2
  return y2
}

/** Angle of a phasor in radians, to within 0.0004. */
function angle(im: number, re: number) {
  const y = im < 0 ? -im : im
  const x = re < 0 ? -re : re
  const top = x > y ? x : y
  if (top < 1e-30) return 0
  const r = (x > y ? y : x) / top
  const q = r * r
  const a =
    r *
    (0.999866 +
      q * (-0.3302995 + q * (0.180141 + q * (-0.085133 + q * 0.0208351))))
  const b = y > x ? Math.PI / 2 - a : a
  const c = re < 0 ? Math.PI - b : b
  return im < 0 ? -c : c
}

// Where each filter's six words of state start, and the words after them.
const BAND_Q = 6
const AUDIO = 12
const RE = 18
const IM = 19
const HEARD = 20
const SOFT = 21

/** One aerial and the set behind it. */
class Receiver {
  private readonly s = new Float64Array(22)
  private readonly dc = new DcBlocker()
  private readonly band: Float64Array
  private readonly audio: Float64Array
  /** what the detector's curve does to a radian a step */
  private readonly bend: number

  constructor(sr: number) {
    this.band = butterworth(RADIO_IF_HZ, sr)
    this.audio = butterworth(AUDIO_HZ, sr)
    this.bend = (sr / (2 * Math.PI * DETECTOR_HZ)) ** 2
    this.reset()
  }

  /** Takes the band's next sample and returns how far it turned, in radians,
      off the detector's curve. */
  step(re: number, im: number) {
    const { s, band } = this
    const i = lowpass(band, s, 0, re)
    const q = lowpass(band, s, BAND_Q, im)
    const wasI = s[RE]!
    const wasQ = s[IM]!
    s[RE] = i
    s[IM] = q
    const by = angle(q * wasI - i * wasQ, i * wasI + q * wasQ)
    const off = by * by * this.bend
    const heard = by / (1 + off * off)
    s[HEARD] = lowpass(this.audio, s, AUDIO, heard)
    return heard
  }

  /** The sample the set plays, off the last step, at the board's rate. */
  play(gain: number, emphasis: number, dcCoef: number) {
    const s = this.s
    const soft = s[SOFT]! + emphasis * (s[HEARD]! * gain - s[SOFT]!)
    s[SOFT] = soft
    return LID * softclip(this.dc.process(soft, dcCoef) / LID)
  }

  reset() {
    this.s.fill(0)
    this.s[RE] = 1
    this.dc.reset()
  }
}

export class Radio implements Stage {
  label = 'radio'
  private readonly sr: number
  private readonly over: number
  private readonly bandSr: number
  private readonly left: Receiver
  private readonly right: Receiver
  private readonly dryL: DelayLine
  private readonly dryR: DelayLine
  private readonly lag: number
  private readonly rng: Rng
  private readonly hiss: number
  private readonly emphasis: number
  private readonly dcCoef: number
  private readonly keyUp: number
  private readonly keyDown: number
  private grain: number
  private ours = 0
  private theirs = 0
  private last = 0
  private sent = 0
  private rivalSent = 0
  private rivalLast = 0
  private key = 0
  private pull = 0
  private pathA = 0
  private pathB = 0.5
  private drift = 0

  constructor(sr: number, seed = 1) {
    this.sr = sr
    this.over = Math.max(1, Math.round(BAND_SR / sr))
    this.bandSr = sr * this.over
    this.left = new Receiver(this.bandSr)
    this.right = new Receiver(this.bandSr)
    this.lag = Math.max(1, Math.round(LAG_S * sr))
    this.dryL = new DelayLine(this.lag + 4)
    this.dryR = new DelayLine(this.lag + 4)
    this.rng = mulberry32(seed)
    this.grain = (this.rng() * 0x1_0000_0000) | 0 || 0x9e3779b9
    this.hiss =
      (10 ** (QUIET_DB / 20) *
        Math.sqrt((3 * this.bandSr) / (4 * RADIO_IF_HZ))) /
      0x8000
    this.emphasis = lpCoef(EMPHASIS_HZ, sr)
    this.dcCoef = Math.exp((-2 * Math.PI * DC_HZ) / sr)
    this.keyUp = 1 - Math.exp(-1 / (KEY_ATTACK_S * sr))
    this.keyDown = 1 - Math.exp(-1 / (KEY_RELEASE_S * sr))
  }

  when(p: Float32Array) {
    return p[IDX.radioMix]! > 0
  }

  cords(p: Float32Array) {
    const tap =
      p[IDX.radioMix]! > 0
        ? (RIVAL_TAP[Math.round(p[IDX.radioRival]!) - 1] ?? -1)
        : -1
    return tap >= 0 ? 1 << tap : 0
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const { over, bandSr, left, right, hiss, emphasis, dcCoef } = this
    const { keyUp, keyDown, dryL, dryR, lag } = this
    const n = io.n
    const mix = p[IDX.radioMix]!
    const swing = p[IDX.radioDev]!
    const rival = Math.round(p[IDX.radioRival]!)
    const from =
      rival === RIVAL_MIC
        ? ctx.mic
        : rival > 0
          ? ctx.trig.outs[RIVAL_TAP[rival - 1]!]!
          : null
    const keyed = p[IDX.radioKey]! >= 0.5
    const afc = p[IDX.radioAfc]!
    const reach = afc * AFC_REACH
    const rail = p[IDX.radioRail]!
    const fade = p[IDX.radioFade]!
    const spread = p[IDX.radioAerials]!
    const two = spread > 0
    const near = 1 - 0.92 * spread
    const sinP = sin1(spread * 0.25)
    const cosP = cos1(spread * 0.25)
    const farLane = ctx.mod.read(DEST.radioDist)
    const dialLane = ctx.mod.read(DEST.radioDial)
    const gapLane = ctx.mod.read(DEST.radioGap)
    const powerLane = ctx.mod.read(DEST.radioPower)
    const baseFar = p[IDX.radioDist]!
    const baseDial = p[IDX.radioDial]!
    const baseGap = p[IDX.radioGap]!
    const basePower = p[IDX.radioPower]!
    let reachGain = carrierAt(baseFar)
    let rivalGain = 10 ** (basePower / 20)
    const gain = bandSr / (2 * Math.PI * swing)
    const pullStep =
      ((2 * Math.PI * AFC_HZ) / this.sr) * (bandSr / (2 * Math.PI))
    // The rate the two paths' lengths change, wandering block to block.
    const wander = (2 * Math.PI * FADE_WANDER_HZ * n) / this.sr
    this.drift +=
      Math.sqrt(6 * wander) * (this.rng() * 2 - 1) - wander * this.drift
    const pathStep = (FADE_HZ * (1 + this.drift)) / this.sr

    let grain = this.grain
    let ours = this.ours
    let theirs = this.theirs
    let swung = this.sent
    let rivalSwung = this.rivalSent
    let last = this.last
    let rivalLast = this.rivalLast
    let key = this.key
    let pull = this.pull
    let pathA = this.pathA
    let pathB = this.pathB
    for (let i = 0; i < n; i++) {
      const inL = io.l[i]!
      const inR = io.r[i]!
      const x = 0.5 * (inL + inR)
      const sent = (x - (1 - emphasis) * last) / emphasis
      last = x
      if (farLane) reachGain = carrierAt(clamp01(baseFar + farLane[i]!))
      if (powerLane)
        rivalGain = 10 ** (clamp(basePower + 24 * powerLane[i]!, -24, 12) / 20)
      const gap = gapLane
        ? Math.min(baseGap * octaves(4 * gapLane[i]!), RADIO_MAX_GAP_HZ)
        : baseGap
      const dial = dialLane ? clamp(baseDial + dialLane[i]!, -1, 1) : baseDial
      const sag =
        rail > 0
          ? rail * (TOY_LOAD * (1 - ctx.railV[i]!) + OUTPUT_LOAD * ctx.env[i]!)
          : 0
      const tuned = dial * RADIO_DIAL_HZ + pull

      let a = reachGain * Math.max(1 - RAIL_LOSS * sag, 0)
      let b = 0
      if (fade > 0) {
        pathA = wrapTurn(pathA + pathStep)
        pathB = wrapTurn(pathB + pathStep * 0.618)
        a *= fading(fade, pathA)
      }
      let theirSend = 0
      if (from) {
        const y = from[i]!
        theirSend = (y - (1 - emphasis) * rivalLast) / emphasis
        rivalLast = y
        b = rivalGain
        if (fade > 0) b *= fading(fade, pathB)
        if (keyed) {
          const loud = Math.abs(y)
          key = flushDenormal(
            key + (loud > key ? keyUp : keyDown) * (loud - key),
          )
          const open = Math.min(key / KEY_OPEN, 1)
          b *= open * open
        }
      }

      const offA = -tuned - RAIL_DRIFT_HZ * sag
      const offB = gap - tuned
      const stepA = (sent - swung) / over
      const stepB = (theirSend - rivalSwung) / over
      let turned = 0
      for (let k = 0; k < over; k++) {
        grain = scramble(grain)
        const hissI = hiss * (grain >> 16)
        const hissQ = hiss * ((grain << 16) >> 16)
        swung += stepA
        ours = turn(ours, (offA + swing * swung) / bandSr)
        const aRe = a * cos1(ours)
        const aIm = a * sin1(ours)
        let bRe = 0
        let bIm = 0
        if (from) {
          rivalSwung += stepB
          theirs = turn(theirs, (offB + swing * rivalSwung) / bandSr)
          bRe = b * cos1(theirs)
          bIm = b * sin1(theirs)
        }
        if (two) {
          turned += left.step(
            aRe + near * bRe + hissI,
            aIm + near * bIm + hissQ,
          )
          grain = scramble(grain)
          right.step(
            near * aRe + bRe * cosP - bIm * sinP + hiss * (grain >> 16),
            near * aIm + bRe * sinP + bIm * cosP + hiss * ((grain << 16) >> 16),
          )
        } else turned += left.step(aRe + bRe + hissI, aIm + bIm + hissQ)
      }
      pull =
        reach > 0
          ? Math.min(Math.max(pull + (pullStep * turned) / over, -reach), reach)
          : 0

      const wl = left.play(gain, emphasis, dcCoef)
      const wr = two ? right.play(gain, emphasis, dcCoef) : wl
      dryL.write(inL)
      dryR.write(inR)
      io.l[i] = dryL.readAt(lag, 0) * (1 - mix) + wl * mix
      io.r[i] = dryR.readAt(lag, 0) * (1 - mix) + wr * mix
    }
    this.grain = grain
    this.ours = ours
    this.theirs = theirs
    this.sent = swung
    this.rivalSent = rivalSwung
    this.last = last
    this.rivalLast = rivalLast
    this.key = key
    this.pull = pull
    this.pathA = pathA
    this.pathB = pathB
  }

  sleep() {
    this.panic()
  }

  panic() {
    this.left.reset()
    this.right.reset()
    this.dryL.reset()
    this.dryR.reset()
    this.ours = 0
    this.theirs = 0
    this.last = 0
    this.sent = 0
    this.rivalSent = 0
    this.rivalLast = 0
    this.key = 0
    this.pull = 0
    this.pathA = 0
    this.pathB = 0.5
    this.drift = 0
  }
}

/** The next word of a 32-bit shift register, read as two halves of hiss. */
const scramble = (word: number) => {
  const a = word ^ (word << 13)
  const b = a ^ (a >>> 17)
  return b ^ (b << 5)
}

/** A carrier's phase in turns a step on, held inside what the band can carry. */
const turn = (phase: number, by: number) => {
  const to = phase + (by > 0.45 ? 0.45 : by < -0.45 ? -0.45 : by)
  return to >= 1 ? to - 1 : to < 0 ? to + 1 : to
}

/** How strong a transmitter `distance` away arrives. The root spends the travel
    evenly between faint hiss, crackle and roar. */
const carrierAt = (distance: number) =>
  10 ** ((-FAR_DB * Math.sqrt(distance)) / 20)

/** The level of a signal that arrives by two paths `path` turns apart. */
const fading = (depth: number, path: number) =>
  Math.sqrt(1 + depth * depth + 2 * depth * cos1(path)) / (1 + depth)
