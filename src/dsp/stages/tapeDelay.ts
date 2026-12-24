import { IDX } from '../../engine/params.ts'
import { MIC, micInto } from '../micJacks.ts'
import { DEST } from '../modbus.ts'
import { DelayLine, fixedTap } from '../util/delayline.ts'
import { coef as timeCoef } from '../util/follower.ts'
import { QuadOsc, SineOsc } from '../util/lfo.ts'
import { DcBlocker, OnePoleLP, lpCoef } from '../util/onepole.ts'
import { octaves } from '../util/pitch.ts'
import { perRef, poleAt } from '../util/rate.ts'
import { gaussian, mulberry32, type Rng } from '../util/rng.ts'
import { flushDenormal, softclip } from '../util/softclip.ts'
import { dampAt, Svf, svfF } from '../util/svf.ts'

import type { Ctx, Stage, StereoBlock } from '../stage.ts'

// The reel is a loop, joined once. How long the join is past the heads, and
// how much of it is tape with no oxide on it.
const GAP_MS = 12
const THUMP = 0.5

// Three play heads along the tape, one, two and three spacings from the
// record head, and which of them the switch brings up. Their bits, in the
// switch's order.
export const HEAD_CHOICES = ['1', '1+2', '1+3', '2+3', '1+2+3'] as const
const HEAD_MASKS = [1, 3, 5, 6, 7]
const HEAD_IDS = [0, 1, 2] as const

export const DELAY_SYNC_MODES = [
  'off',
  'sixteenths',
  'eighth triplets',
  'eighths',
  'dotted eighths',
  'quarters',
  'dotted quarters',
  'halves',
  'bars',
]
const DELAY_SYNC_BEATS = [0, 0.25, 1 / 3, 0.5, 0.75, 1, 1.5, 2, 4]
const DELAY_MS = [20, 4000] as const

// Oxide the tape sheds onto the play heads holds it off the gap, and Wallace's
// spacing loss is 54.6 dB per wavelength of separation: treble first, worse on
// slower tape. The tape runs at a nominal 19 cm/s for a 300 ms repeat and
// slower for longer ones, as a capstan does when it sets the time. Full dirt is
// 6 µm, 17 dB down at 10 kHz at that speed, and the heads clog unevenly.
const DIRT_UM = 6
const DIRT_SHARE = [1, 0.55, 0.8]
const NOMINAL_UM_S = 19e4
const SPEED_UM_S = NOMINAL_UM_S * 0.3
// Debris catching under a head lifts the tape off it for a moment: a dropout,
// a few to tens of µm, gone again in tens of ms.
const DROPS_PER_S = 2.5
const DROP_UM = [4, 24] as const
const DROP_S = 0.03

/**
 * The two poles that follow 10^(-54.6 d f / v / 20) to within 4 dB from its
 * -3 dB point to eight times that, as one-pole coefficients.
 */
export function spacingPoles(um: number, umPerS: number, sr: number) {
  const f3 = spacingHz(um, umPerS)
  return [lowPole(f3, sr), highPole(f3, sr)] as const
}

export const spacingHz = (um: number, umPerS: number) =>
  (3 * umPerS) / (54.6 * um)
export const lowPole = (f3: number, sr: number) =>
  lpCoef(Math.min(1.1 * f3, 0.45 * sr), sr)
export const highPole = (f3: number, sr: number) =>
  lpCoef(Math.min(5 * f3, 0.45 * sr), sr)

// The replay head's bump and the inverted ripple above it, as the tape machine
// has them, at the 7½ ips row's frequency for the nominal speed. Hiss on the
// medium is that row's level and grows on slower tape the way the four-track's
// does.
const BUMP_HZ = 38
const BUMP_Q = 1 / 1.2
const RIPPLE_RATIO = 2.2
const RIPPLE_DEPTH = 0.4
const SPEED_RANGE = [0.25, 8] as const
const HISS = 0.006
const HISS_SLOPE = -0.77

class HeadBump {
  private low = 0
  private band = 0
  private ripLow = 0
  private ripBand = 0

  process(y: number, f: number, ripF: number, bump: number) {
    this.low = flushDenormal(this.low + f * this.band)
    this.band = flushDenormal(
      this.band + f * (y - this.low - BUMP_Q * this.band),
    )
    this.ripLow = flushDenormal(this.ripLow + ripF * this.ripBand)
    this.ripBand = flushDenormal(
      this.ripBand + ripF * (y - this.ripLow - BUMP_Q * this.ripBand),
    )
    return y + BUMP_Q * bump * (this.band - RIPPLE_DEPTH * this.ripBand)
  }

  reset() {
    this.low = 0
    this.band = 0
    this.ripLow = 0
    this.ripBand = 0
  }
}

// A sine carrier at full depth costs the tail 3 dB a lap, so the repeats die
// faster for no reason anyone asked for. √2 is exactly what the modulation took
// out, handed back to the ring path alone.
const RING_MAKEUP = Math.SQRT2

// A bulb in the regeneration: its filament heats with what goes round and its
// resistance pulls the loop gain down, so feedback past unity swells, backs
// off and swells again instead of pinning.
const LAMP_GAIN = 12

// Fractional delay with wow/flutter transport wobble and a saturating
// feedback loop that runs away musically past unity. The capstan is a real
// motor: it has weight, it answers the brake, and it can be wired to the same
// dying supply as the toy.
//
// The buffer is the tape, and the tape is a loop: what the record head lays
// down comes back round to it one revolution later, where the erase head is
// meant to wipe it before the new take goes on. An erase head that misses lets
// the last lap through underneath, and the splice that closes the loop is a
// gap in the oxide that goes past both heads once a lap — recorded as a gap,
// so the play head finds it however slowly the transport is dragging.
export class TapeDelay implements Stage {
  label = 'tapeDelay'
  private lineL: DelayLine
  private lineR: DelayLine
  private toneL = new OnePoleLP()
  private toneR = new OnePoleLP()
  private wow = new SineOsc()
  // The multiplier inside the regeneration, and the block that keeps a unison
  // carrier's DC term from circulating — the tone filter is a low-pass and
  // passes DC straight round the loop.
  private ring = new QuadOsc()
  private ringDcL = new DcBlocker()
  private ringDcR = new DcBlocker()
  private loopL = new Svf()
  private loopR = new Svf()
  private filament = 0
  private flutterWalk = 0
  private readonly flutterStep: number
  private readonly flutterLeak: number
  private motor = 1
  private slide = 0
  private spliceIn = 0
  private gapLeft = 0
  private dirtRng: Rng
  private lift = [0, 0, 0]
  private clogged = 0
  private readonly poleA = new Float64Array(HEAD_IDS.length)
  private readonly poleB = new Float64Array(HEAD_IDS.length)
  private readonly gapL1 = HEAD_IDS.map(() => new OnePoleLP())
  private readonly gapL2 = HEAD_IDS.map(() => new OnePoleLP())
  private readonly gapR1 = HEAD_IDS.map(() => new OnePoleLP())
  private readonly gapR2 = HEAD_IDS.map(() => new OnePoleLP())
  private bumpL = new HeadBump()
  private bumpR = new HeadBump()
  private hissGauss: Rng
  private hissL = 0
  private hissR = 0
  private readonly maxDelay: number
  private readonly loop: number
  private readonly gap: number
  private rng: Rng

  private readonly sr: number

  constructor(sr: number, seed: number) {
    this.sr = sr
    this.flutterStep = Math.sqrt(perRef(sr))
    this.flutterLeak = poleAt(0.995, sr)
    // The line rounds up to a power of two, so at every rate the board runs at
    // this is the same buffer 4.5 s asked for — the last second of it was
    // allocated either way and simply wasn't reachable.
    this.maxDelay = 5.3 * sr
    this.loop = Math.floor(this.maxDelay)
    this.gap = Math.floor((GAP_MS / 1000) * sr)
    this.lineL = new DelayLine(this.maxDelay + 4)
    this.lineR = new DelayLine(this.maxDelay + 4)
    this.rng = mulberry32(seed)
    this.dirtRng = mulberry32(seed ^ 0x5eed)
    this.hissGauss = gaussian(mulberry32(seed ^ 0x4155))
  }

  private umPerS(delaySec: number) {
    return (SPEED_UM_S / Math.max(delaySec, 0.02)) * this.motor
  }

  /** Each head's spacing for this block, as the poles that lose it; returns
      the heads that have any. */
  private clog(dirt: number, delaySec: number, n: number): number {
    const umPerS = this.umPerS(delaySec)
    const fall = Math.exp(-n / (DROP_S * this.sr))
    const odds = (dirt * DROPS_PER_S * n) / this.sr
    let clogged = 0
    for (const k of HEAD_IDS) {
      let lift = this.lift[k]! * fall
      if (lift < 0.05) lift = 0
      if (this.dirtRng() < odds)
        lift = DROP_UM[0] + this.dirtRng() * (DROP_UM[1] - DROP_UM[0])
      this.lift[k] = lift
      const um = dirt * DIRT_UM * DIRT_SHARE[k]! + lift
      if (um <= 0) continue
      if (!(this.clogged & (1 << k))) this.wipeHead(k)
      clogged |= 1 << k
      const f3 = spacingHz(um, Math.max(umPerS, 1))
      this.poleA[k] = lowPole(f3, this.sr)
      this.poleB[k] = highPole(f3, this.sr)
    }
    this.clogged = clogged
    return clogged
  }

  private wipeHead(k: number) {
    this.gapL1[k]!.reset()
    this.gapL2[k]!.reset()
    this.gapR1[k]!.reset()
    this.gapR2[k]!.reset()
  }

  when(p: Float32Array, ctx: Ctx) {
    return p[IDX.dlyMix]! > 0 || (ctx.fbDest === 3 && p[IDX.fbAmt]! > 0)
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const beats = DELAY_SYNC_BEATS[Math.round(p[IDX.dlySync]!)] ?? 0
    const ms = beats
      ? Math.min(
          Math.max((beats * 60000) / Math.max(p[IDX.drumBpm]!, 1), DELAY_MS[0]),
          DELAY_MS[1],
        )
      : p[IDX.delayMs]!
    const baseDelay = (ms / 1000) * this.sr
    const fb = p[IDX.dlyFb]!
    const busSend = p[IDX.dlySend]!
    const wowDepth = (p[IDX.wowDepthMs]! / 1000) * this.sr
    const wowHz = p[IDX.wowHz]!
    const flutter = p[IDX.flutter]!
    const mix = p[IDX.dlyMix]!
    const coef = lpCoef(p[IDX.dlyToneHz]!, this.sr)
    const micInject = micInto(p, ctx, MIC.delayFb)
    const fbInject = ctx.fbDest === 3
    const brake = p[IDX.tapeBrake]!
    const railDrag = p[IDX.tapeMotorRail]!
    const splice = p[IDX.dlySplice]!
    const erase = p[IDX.dlyErase]!
    const heads = HEAD_MASKS[Math.round(p[IDX.dlyHeads]!)] ?? 1
    const clogged = this.clog(p[IDX.dlyHeadDirt]!, baseDelay / this.sr, io.n)
    const speed = Math.min(
      Math.max(this.umPerS(baseDelay / this.sr) / NOMINAL_UM_S, SPEED_RANGE[0]),
      SPEED_RANGE[1],
    )
    const headBump = p[IDX.dlyBump]!
    const bumping = headBump > 0
    const bumpF = bumping
      ? 2 * Math.sin((Math.PI * BUMP_HZ * speed) / this.sr)
      : 0
    const ripF = bumping
      ? 2 * Math.sin((Math.PI * BUMP_HZ * speed * RIPPLE_RATIO) / this.sr)
      : 0
    if (!bumping) {
      this.bumpL.reset()
      this.bumpR.reset()
    }
    const hiss = p[IDX.dlyHiss]! * HISS * Math.pow(speed, HISS_SLOPE)
    const hissing = hiss > 0
    const hissCoef = lpCoef(1500, this.sr)
    const nHeads = (heads & 1) + ((heads >> 1) & 1) + ((heads >> 2) & 1)
    const lap = fixedTap(this.loop, this.maxDelay)
    const modSpeed = ctx.mod.read(DEST.tapeSpeed)
    // Two ways to move the repeats, and they don't sound alike: the motor has
    // weight, so a wire on the speed dives in pitch on its way there, while a
    // wire on the time moves the head itself — the tap jumps and the repeat that
    // was already on the tape comes back at a new spacing.
    const modTime = ctx.mod.read(DEST.delayMs)
    const inertia = timeCoef(0.3, this.sr)
    const recenter = 1 / (3 * this.sr)
    const wowK = SineOsc.rate(wowHz, this.sr)
    // Crossfade between the plain tap and the tap times a carrier, which by the
    // AM identity is the depth of the modulation. It lands on the tap before
    // the regen sum, so every repeat is shifted again and the tail becomes a
    // lattice rather than a chorus on the last lap alone.
    const ringDepth = p[IDX.dlyRing]!
    const ringing = ringDepth > 0
    const ringDc = 1 - (2 * Math.PI * 10) / this.sr
    if (ringing) this.ring.setRate(p[IDX.dlyRingHz]!, this.sr)
    const loopMode = Math.round(p[IDX.dlyLoopMode]!) - 1
    const loopHz = p[IDX.dlyLoopHz]!
    const modLoop = ctx.mod.read(DEST.dlyLoopHz)
    const loopDamp = dampAt(p[IDX.dlyLoopRes]!)
    const loopF = svfF(loopHz, this.sr)
    // Band-pass peaks at 1/damp, so it gives that back and a narrow band rings
    // rather than exploding.
    const bandTrim = loopMode === 1 ? Math.max(loopDamp, 0.15) : 1
    const lamp = p[IDX.dlyLamp]!
    const lampK = 1 / (p[IDX.dlyLampS]! * this.sr)

    for (let i = 0; i < io.n; i++) {
      const delaySamples = modTime
        ? Math.min(
            Math.max(baseDelay * octaves(2 * modTime[i]!), 1),
            this.maxDelay - 8,
          )
        : baseDelay
      this.flutterWalk = flushDenormal(
        (this.flutterWalk +
          (this.rng() - 0.5) * flutter * 0.6 * this.flutterStep) *
          this.flutterLeak,
      )
      const wobble =
        wowDepth * this.wow.step(wowK) + this.flutterWalk * 0.002 * this.sr

      let want = (1 - brake) * (1 - railDrag * ctx.droop[i]!)
      if (modSpeed) want *= octaves(modSpeed[i]! * 1.5)
      this.motor = flushDenormal(
        this.motor + inertia * (Math.min(Math.max(want, 0), 4) - this.motor),
      )
      // the read head runs at motor speed against a fixed write head, so the
      // gap opens while the transport is slow — that gap is the pitch dive
      this.slide = flushDenormal(
        this.slide + (1 - this.motor) - this.slide * recenter,
      )
      this.slide = Math.min(
        Math.max(this.slide, 1 - delaySamples),
        this.maxDelay - delaySamples - 4,
      )
      // The transport's slip and wobble are the tape's, so every head sees
      // the same pitch; the spacing is the head's own. A head spaced past the
      // end of the reel has come round the loop, and reads that much less.
      let sumL = 0
      let sumR = 0
      for (const k of HEAD_IDS) {
        if (!(heads & (1 << k))) continue
        const along = (k + 1) * delaySamples + this.slide + wobble
        const d = Math.max(along < this.loop ? along : along % this.loop, 1)
        let l = this.lineL.readHermite(d)
        let r = this.lineR.readHermite(d * 1.007)
        if (clogged & (1 << k)) {
          const a = this.poleA[k]!
          const b = this.poleB[k]!
          l = this.gapL2[k]!.process(this.gapL1[k]!.process(l, a), b)
          r = this.gapR2[k]!.process(this.gapR1[k]!.process(r, a), b)
        }
        sumL += l
        sumR += r
      }
      if (bumping) {
        sumL = this.bumpL.process(sumL, bumpF, ripF, headBump)
        sumR = this.bumpR.process(sumR, bumpF, ripF, headBump)
      }
      let tapL = this.toneL.process(sumL, coef)
      let tapR = this.toneR.process(sumR, coef)
      if (loopMode >= 0) {
        const f = modLoop
          ? svfF(loopHz * octaves(modLoop[i]! * 3), this.sr)
          : loopF
        tapL = bandTrim * this.loopL.process(tapL, f, loopDamp, loopMode)
        tapR = bandTrim * this.loopR.process(tapR, f, loopDamp, loopMode)
      }
      if (ringing) {
        this.ring.step()
        const rl = this.ringDcL.process(tapL * this.ring.im, ringDc)
        const rr = this.ringDcR.process(tapR * this.ring.re, ringDc)
        tapL += ringDepth * (RING_MAKEUP * rl - tapL)
        tapR += ringDepth * (RING_MAKEUP * rr - tapR)
      }
      let regen = fb / nHeads
      if (lamp > 0) {
        this.filament = flushDenormal(
          this.filament +
            lampK * (0.5 * (tapL * tapL + tapR * tapR) - this.filament),
        )
        regen /= 1 + LAMP_GAIN * lamp * this.filament
      }
      let wl = busSend * io.l[i]! + ctx.send[i]! + softclip(regen * tapL)
      let wr = busSend * io.r[i]! + ctx.send[i]! + softclip(regen * tapR)
      if (micInject) {
        wl += micInject[i]!
        wr += micInject[i]!
      }
      if (fbInject) {
        wl += ctx.fb[i]!
        wr += ctx.fb[i]!
      }
      if (hissing) {
        const nl = this.hissGauss()
        const nr = this.hissGauss()
        this.hissL = flushDenormal(this.hissL + hissCoef * (nl - this.hissL))
        this.hissR = flushDenormal(this.hissR + hissCoef * (nr - this.hissR))
        wl += (nl + 0.8 * (nl - 2 * this.hissL)) * hiss
        wr += (nr + 0.8 * (nr - 2 * this.hissR)) * hiss
      }
      if (erase > 0) {
        wl += softclip(erase * this.lineL.readAt(lap.whole, lap.frac))
        wr += softclip(erase * this.lineR.readAt(lap.whole, lap.frac))
      }
      if (splice > 0) {
        if (++this.spliceIn >= this.loop) {
          this.spliceIn = 0
          this.gapLeft = this.gap
        }
        if (this.gapLeft > 0) {
          this.gapLeft--
          const bump = THUMP * Math.sin((Math.PI * this.gapLeft) / this.gap)
          wl += splice * (bump - wl)
          wr += splice * (bump - wr)
        }
      }
      this.lineL.write(wl)
      this.lineR.write(wr)
      // The echo returns on its own fader, the way it does off a send: the dry
      // never leaves the desk, so asking for more repeats never costs top end.
      io.l[i] = io.l[i]! + tapL * mix
      io.r[i] = io.r[i]! + tapR * mix
    }
  }

  sleep() {
    this.panic()
  }

  panic() {
    this.lineL.reset()
    this.lineR.reset()
    this.toneL.reset()
    this.toneR.reset()
    this.wow.reset()
    this.ring.reset()
    this.ringDcL.reset()
    this.ringDcR.reset()
    this.loopL.reset()
    this.loopR.reset()
    this.filament = 0
    this.flutterWalk = 0
    this.motor = 1
    this.slide = 0
    this.spliceIn = 0
    this.gapLeft = 0
    this.lift.fill(0)
    this.clogged = 0
    for (const k of HEAD_IDS) this.wipeHead(k)
    this.bumpL.reset()
    this.bumpR.reset()
    this.hissL = 0
    this.hissR = 0
  }
}
