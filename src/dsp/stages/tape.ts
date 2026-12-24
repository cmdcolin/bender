import { IDX, SMOOTH_SEC } from '../../engine/params.ts'
import { DEST_LAW } from '../destLaw.ts'
import { DEST } from '../modbus.ts'
import { DelayLine } from '../util/delayline.ts'
import { coef as timeCoef } from '../util/follower.ts'
import { Halfband, LATENCY, Upsampler } from '../util/halfband.ts'
import { SineOsc } from '../util/lfo.ts'
import { Highpass, lpCoef, OnePoleLP } from '../util/onepole.ts'
import { gaussian, mulberry32, type Rng } from '../util/rng.ts'
import { flushDenormal, softclip } from '../util/softclip.ts'
import { highPole, lowPole, spacingHz } from './tapeDelay.ts'
import { Dbx, DolbyB, NR_DBX, NR_DOLBY_B, type Compander } from './tapeNr.ts'

import type { Ctx, Stage, StereoBlock } from '../stage.ts'

// Speed moves the whole machine at once: the head gap loses highs at a
// wavelength, so a slower tape loses them lower; the replay bump sits at a
// wavelength too, so it drops with speed; less tape past the head per second
// means more hiss and slower wow; and a spool wrap takes longer to come round.
// 1⅞ and 15⁄16 continue the halvings below 3¾. The slowest hisses past the
// scaling, or a gap that narrow would leave it quieter than 1⅞.
const SPEED = [
  {
    ips: 15 / 16,
    gapHz: 1250,
    bumpHz: 12,
    hiss: 6,
    wowHz: 0.26,
    flutHz: 2.7,
    wobble: 4.9,
    printMs: 3600,
    squealHz: 600,
  },
  {
    ips: 15 / 8,
    gapHz: 2500,
    bumpHz: 18,
    hiss: 3,
    wowHz: 0.38,
    flutHz: 3.7,
    wobble: 2.9,
    printMs: 1800,
    squealHz: 950,
  },
  {
    ips: 3.75,
    gapHz: 5000,
    bumpHz: 26,
    hiss: 1.7,
    wowHz: 0.55,
    flutHz: 5,
    wobble: 1.7,
    printMs: 900,
    squealHz: 1500,
  },
  {
    ips: 7.5,
    gapHz: 10000,
    bumpHz: 38,
    hiss: 1,
    wowHz: 0.8,
    flutHz: 6.8,
    wobble: 1,
    printMs: 450,
    squealHz: 2400,
  },
  {
    ips: 15,
    gapHz: 19000,
    bumpHz: 55,
    hiss: 0.55,
    wowHz: 1.15,
    flutHz: 9.5,
    wobble: 0.6,
    printMs: 225,
    squealHz: 3400,
  },
]

// Where Tape at puts the machine: after everything, ahead of the pedals, or
// straight off the mix bus ahead of the bends, so the board plays off tape into
// every effect on it.
export const TAPE_AT_END = 0
export const TAPE_AT_PEDALS = 1
export const TAPE_AT_BENDS = 2

// Each format scales the row of SPEED it runs at. A cassette head's gap is
// about a quarter of the open-reel head's, so at the same speed its gap corner
// sits four times higher and its hiss extends that high too. Its pole pieces
// are smaller, which lifts the bump; its tape is thinner, so it prints through
// more; its capstan is thinner, so flutter runs faster. At the corner its head
// reads wavelengths a quarter as long, and driven oxide demagnetises short
// wavelengths far harder, so `demag` squares the self-erase term. The
// microcassette is a dictation transport, with playback electronics cut below
// about 250 Hz.
//
// At -24 dBFS a cassette at 3¾ measures -1.7 dB at 16 kHz, against the 40 Hz
// to 16 kHz a Portastudio quotes at that speed, and at 1⅞ crosses -3 dB near
// 12.5 kHz. A microcassette at 15⁄16 measures -3.3 dB at 250 Hz and at 4 kHz,
// the range Sony quotes for its dictation machines.
const FORMAT = [
  {
    gap: 1,
    bump: 1,
    hiss: 1,
    lowHz: 0,
    flut: 1,
    wobble: 1,
    print: 1,
    demag: false,
  },
  {
    gap: 4,
    bump: 2.8,
    hiss: 1,
    lowHz: 35,
    flut: 2,
    wobble: 0.7,
    print: 2,
    demag: true,
  },
  {
    gap: 3.2,
    bump: 3,
    hiss: 1.6,
    lowHz: 250,
    flut: 1.9,
    wobble: 0.8,
    print: 2,
    demag: true,
  },
]

const NOMINAL_MS = 10
/** how deep the grain cuts, against the hiss it comes with */
const ASPERITY = 15
const GRAIN_HZ = 400
// Oxide caked on the replay head holds the tape off the gap, as it does on
// Wraith's heads. It gathers and wipes off over seconds, each track on its own,
// so the top closes and opens and the pitch never moves.
const DIRT_UM = 2
const DIRT_LEAST = 0.15
const DIRT_HZ = 0.05
const DIRT_LAG_HZ = 0.5
const UM_PER_INCH = 25400
/** where the replay head stops following the medium. A head reads the rate the
    flux changes rather than the flux, so whatever dc the tape is carrying, none
    of it reaches the replay amp — and it has to come off here rather than at the
    end of the board, because between the two sit a dropout and a head bump that
    would otherwise both be working on it.

    The same corner the board's own blocker runs, and for the same reason a
    coupling stage picks one: low enough to leave the bottom of the band alone —
    0.6 dB off the slowest head bump at 26 Hz — and high enough to settle. Lower
    is not safer here. A 2 Hz corner removes the same dc, being a mean that rides
    a 2.5 Hz release, but takes 80 ms to let go of it against 16, and since the
    board's blocker is downstream of this one the slower of the two is what the
    board settles at. At 2 Hz a burst left 40 dB of subsonic behind it a twentieth
    of a second after it stopped; here there is nothing above -100. */
const HEAD_DC_HZ = 10
/** how far off centre a fully wound Hysteresis can sit the record curve, as a
    share of the level the medium is carrying. Past about this the second
    harmonic stops being a bloom and starts being the note. */
const HYST_MAX = 1.5
const SLOWEST = -2
const OVERSAMPLE = 2
const WARM = 2 * LATENCY + 2
const LINE_MS = NOMINAL_MS + 3600 + 20
const EMPH_HZ = 1200
const AZIMUTH_MS = 1
/** how far above the -3 dB knee a pair of poles has to sit to still cross it
    there, `1/sqrt(sqrt(2)-1)`. */
const GAP_POLE = 1.5538
/** where the contour effect's next ripple sits above the head bump, and how
    much of it comes back — inverted, so the bottom octave is a lift and a
    scoop rather than a lump. */
const RIPPLE_RATIO = 2.2
const RIPPLE_DEPTH = 0.4
/** the level the machine is lined up at, which is where the board's own safety
    clipper has already pinned anything being played hard. The makeup is what
    the oxide took off a tone this loud, so a tone this loud comes back at the
    same level wherever the record knob sits, and the knob is exactly a wire at
    rest.

    A power of the record level was the makeup before, and it gives its gain
    back to small signals and to nothing else — the clipper's ceiling does not
    move, so scaling it down afterwards dropped the replay ceiling as the knob
    went up: 5 dB at stock and 11 at the top. Everything loud enough to be worth
    printing is over that ceiling by definition, so a board being played hard
    came off the tape at whatever the knob had left of it, and winding the knob
    up to hear the machine work wound the machine down. */
const REPLAY_REF = 0.891
/** how much of the replay corner the medium erases off itself per unit of field
    it is carrying. Under 0.5 by construction: what the domains have been
    through is bounded by 2, so this cannot turn the corner over. */
const ERASE = 0.45
/** How sharply friction falls off as the span starts moving, how far the cycle
    runs before it climbs back out, and the draught of noise that starts it.
    `mu` is the character: small sings, large rasps. */
const SQ_MU = 0.14
const SQ_SAT = 0.25
const SQ_SEED = 3e-4
/** What tension does to it: a few percent on the note, and the whole of whether
    it takes off at all. The knob sets the bite the tape has on the head with
    nothing else happening, tension swings it either side, and the size of the
    cycle goes as the root of what is left — so the knob reads as how often the
    machine screams as much as how loudly, and a tape that is only going off
    squeals in waves the drift's own minutes long. */
const SQ_WANDER = 0.09
const SQ_TENSION = 0.8
const SQ_SLIP = -0.6
const SQ_GRIP = 0.9
/** where a healthy tape's span sits: far enough into damping that tension can
    never talk it into taking off, so what comes off it is a band of grain
    around its note rather than a note. That grain is scrape flutter, which is
    the same span, the same friction and the same resonance as the squeal —
    only under it rather than over. How much of it there is is the seed. */
const SCRAPE_BITE = -2
const SCRAPE_SEED = 0.5
/** The two ways out: the tape's own speed wobbling at the squeal rate, in ms,
    and the machine screaming into the room. */
const SQ_FM_MS = 0.08
const SQ_BLEED = 0.06

const LEVEL = DEST_LAW.machineLevel
const recordDrive = (db: number, bias: number) =>
  Math.pow(10, db / 20) * (1 - 0.45 * bias)
const makeupFor = (drive: number) =>
  softclip(REPLAY_REF) / softclip(REPLAY_REF * drive)
const wired = (knob: number, lo: number, hi: number, push: number) =>
  push === 0 ? knob : Math.min(Math.max(knob + push, lo), hi)

interface Settings {
  drive: number
  makeup: number
  emph: number
  emphCoef: number
  deCoef: number
  remanence: number
  bump: number
  tilt: number
  tiltCoef: number
  hiss: number
  hissCoef: number
  /** how rough the oxide's own grain leaves whatever is printed on it */
  rough: number
  grainCoef: number
  magAtk: number
  magRel: number
  erase: number
  demag: boolean
  dropAmt: number
  dropProb: number
  dropCoef: number
  dropSr: number
  headDc: number
  bumpF: number
  bumpQ: number
  ripple: number
  ripF: number
  printGain: number
  printDelay: number
  printCoef: number
}

// One channel of tape: record head (pre-emphasis → saturation against a
// magnetised oxide → de-emphasis), the medium itself (hiss laid on it, so
// playback colours it), then the replay head (gap loss, head bump) and the layer
// bleeding through from the wrap underneath.
//
// Its six one-poles are six doubles on this object rather than six objects
// holding one double each. A head runs all of them every sample, so the old
// shape was six pointers off to six places on the heap for six multiply-adds,
// and two heads make that twelve — the same thing the spring tank was paying.
class TapeHead {
  private line: DelayLine
  private readonly up = new Upsampler()
  private readonly down = new Halfband()
  private pre = 0
  private de = 0
  private tiltY = 0
  private hissY = 0
  private grain = 0
  private grain2 = 0
  private floor = 0
  private floor2 = 0
  private gap = 0
  private gap2 = 0
  private print = 0
  private magEnv = 0
  private bumpLow = 0
  private bumpBand = 0
  private ripLow = 0
  private ripBand = 0
  private dropLeft = 0
  private dropHazard = 0
  private dropDepth = 0
  private dropEnv = 0
  private dcX = 0
  private dcY = 0
  private gauss: Rng
  private rng: Rng
  /** The sample in, and once `process` has run the head's playback: a field
      rather than an argument and a return, which V8 boxes on a call it will
      not inline. `delay` and `gapLog` come in the same way. */
  y = 0
  delay = 0
  gapLog = 0
  /** The replay pole with nothing loud on the tape, which the hiss is read
      through. */
  restGap = 0

  constructor(sr: number, seed: number) {
    this.line = new DelayLine((LINE_MS / 1000) * sr + 8)
    const draw = mulberry32(seed)
    this.gauss = gaussian(mulberry32((draw() * 0x1_0000_0000) >>> 0))
    this.rng = mulberry32((draw() * 0x1_0000_0000) >>> 0)
    this.dropHazard = this.nextHazard()
  }

  private record(s: Settings) {
    this.up.process(this.y * s.drive)
    const pair = this.up.pair
    let { pre, de, magEnv } = this
    let first = 0
    let second = 0
    for (let k = 0; k < OVERSAMPLE; k++) {
      const xd = pair[k]!
      pre = flushDenormal(pre + s.emphCoef * (xd - pre))
      // The field the gap presents to the oxide, and the curve it meets there.
      //
      // A clipper on its own is odd: both halves of a wave meet the same shape, so
      // it makes a third harmonic and a fifth and never a second — which is the
      // sound of something breaking up rather than of something warm. Tape is not
      // odd. The medium arrives at the gap already magnetised, by more of it the
      // harder it has been driven, and that remanence sits the curve off centre:
      // the two halves of the wave saturate against different amounts of it and
      // come out different shapes. That difference is the second harmonic, and
      // because the offset rides the programme envelope rather than the note, it
      // blooms up with the level and goes away again when you back off.
      //
      // What the offset does to the operating point is the sound; the dc it also
      // leaves is not, and would come off headroom the rest of the take needs. So
      // the curve is read at the offset and taken back off there, which is a
      // second call into the clipper and the only per-sample cost this knob has.
      //
      // How much the medium is carrying is measured off the clipper's own output
      // rather than off what comes back from the replay head: the record level
      // makes up its gain on the way out, so a head being driven twice as hard
      // plays back at the same level, and reading the offset from there would have
      // meant a tape that blooms *less* the harder you hit it. What the domains
      // have been through is `rec`, which is a difference of two clipped values
      // and so bounded by ±2 rather than ±1 — the loop closes on itself all the
      // same, because the further off centre the offset sits the curve, the
      // smaller the difference either half of the wave comes back as.
      const field = pre + (1 + s.emph) * (xd - pre)
      const offset = s.remanence * magEnv
      const rec =
        offset === 0
          ? softclip(field)
          : softclip(field + offset) - softclip(offset)
      // Domains flip as fast as the field asks them to and then stay flipped —
      // that is what remanence is — so this rises in a couple of milliseconds and
      // lets go over a twentieth of a second. Tracked at one speed both ways it
      // sat near the average of a rectified wave, which is a bloom that follows
      // the note; riding the peak and hanging after it is a bloom that follows the
      // playing, and it stays lit through the gap between two hits instead of
      // pumping in and out of every one.
      const mag = Math.abs(rec)
      magEnv = flushDenormal(
        magEnv + (mag > magEnv ? s.magAtk : s.magRel) * (mag - magEnv),
      )
      de = flushDenormal(de + s.deCoef * (rec - de))
      first = second
      second = (de + (rec - de) / (1 + s.emph)) * s.makeup
    }
    this.pre = pre
    this.de = de
    this.magEnv = magEnv
    this.y = this.down.process(first, second)
  }

  // gapLog is the log of this head's replay pole with the azimuth error already
  // in it — `-2*pi*f/sr`, which is the corner in the units the erase and the
  // dropouts want to move it in. Settled once a block rather than taken forty-
  // eight thousand times in each channel. The dropouts are the head's own,
  // because oxide sheds in patches and a patch sits on one track: shared, every
  // dropout was a mono event landing on both channels at once, which is the one
  // thing a hole in the oxide never is.
  process(s: Settings) {
    const { delay, gapLog } = this
    this.record(s)
    const played = this.y
    // The record tilt and the hiss are both a knob at rest for most boards, and
    // a head runs whatever is here forty-eight thousand times a second in each
    // channel. Both branches go the same way for the whole of a take, which is
    // the one shape a predictor gets right every time.
    let printed = played
    if (s.tilt !== 0) {
      this.tiltY = flushDenormal(
        this.tiltY + s.tiltCoef * (played - this.tiltY),
      )
      printed = played + s.tilt * (played - this.tiltY)
    }

    let hiss = 0
    if (s.hiss > 0) {
      const n = this.gauss()
      this.hissY = flushDenormal(this.hissY + s.hissCoef * (n - this.hissY))
      this.grain = flushDenormal(this.grain + s.grainCoef * (n - this.grain))
      this.grain2 = flushDenormal(
        this.grain2 + s.grainCoef * (this.grain - this.grain2),
      )
      // Oxide is grains, and a patch with fewer of them takes less of the
      // field: the print is multiplied by a slow noise, which puts a skirt
      // round each note.
      printed += printed * this.grain2 * s.rough
      // The floor stays off the line and past a gap of its own. The corner
      // below closes as the programme gets louder, and hiss read through it
      // sank 4 dB under every note on a cassette.
      const floor = (n + 0.8 * (n - 2 * this.hissY)) * s.hiss
      this.floor = flushDenormal(
        this.floor + this.restGap * (floor - this.floor),
      )
      this.floor2 = flushDenormal(
        this.floor2 + this.restGap * (this.floor - this.floor2),
      )
      hiss = this.floor2
    }
    this.line.write(printed)

    let y = this.line.readHermite(delay)
    // A spool prints both ways: the wrap below arrives after the note and the
    // wrap above arrives before it, and the pre-echo is the one that turns
    // heads. There is no having it here. A ghost that arrives early needs the
    // head delay to be a whole wrap deep — 900 ms at 3¾ ips — and that latency
    // would land on the entire board rather than on the tape. Left out on
    // purpose rather than missed.
    if (s.printGain > 0) {
      const through = this.line.readHermite(delay + s.printDelay)
      this.print = flushDenormal(
        this.print + s.printCoef * (through - this.print),
      )
      y += this.print * s.printGain
    }
    // What the medium is carrying and what the head can read are not the same
    // signal. Hysteresis sits the record curve off centre, and a compressive
    // curve read off centre leaves a mean behind — one that rides the programme
    // envelope, so it wanders at a few Hz rather than sitting still. Eight dB of
    // the head's output was that at stock and ten at the top of the knob, and
    // the board's own blocker binned all of it at the end of the run.
    //
    // Which cost nothing until something downstream touched it: the dropouts
    // multiply what the head read, so every hole in the oxide stepped that dc
    // and the blocker turned each step into a thump — 11 dB of 40 Hz on a tone
    // that had none in it, and louder the more Hysteresis was wound in, which
    // are two knobs with nothing to do with each other.
    const dcY = y - this.dcX + s.headDc * this.dcY
    this.dcX = y
    this.dcY = flushDenormal(dcY)
    y = dcY
    let drop = 0
    if (s.dropAmt > 0) {
      // When the next patch of shed oxide arrives, not whether this sample is
      // it: each arrival draws an exponential budget of hazard and every sample
      // spends the knob's rate from it, so the gaps are a Poisson process for
      // the price of a subtract. Spending the rate, rather than counting down a
      // gap drawn at whatever the rate was when the last patch went by, is what
      // lets the knob move the next arrival — a gap drawn as the knob slewed up
      // from nought was half a minute long and deaf to it until it ran out.
      if (this.dropLeft > 0) this.dropLeft--
      else {
        this.dropHazard -= s.dropProb
        if (this.dropHazard <= 0) {
          this.dropLeft = Math.floor((0.004 + this.rng() * 0.05) * s.dropSr)
          this.dropDepth = 0.3 + 0.7 * this.rng()
          this.dropHazard = this.nextHazard()
        }
      }
      this.dropEnv = flushDenormal(
        this.dropEnv +
          s.dropCoef *
            ((this.dropLeft > 0 ? this.dropDepth : 0) - this.dropEnv),
      )
      drop = this.dropEnv
    }
    // Oxide sheds highs before it sheds level — the tell that separates a
    // dropout from a power cut.
    // Short wavelengths demagnetise themselves. Two domains a wavelength apart
    // pointing opposite ways are each sitting in the other's field, and the
    // harder the tape has been driven the more field there is to sit in — so
    // the top of the band has ten or fifteen dB less headroom than the bottom,
    // and a machine played into hard goes dull before it goes loud. That is
    // most of why tape takes the fizz off a cymbal and a clipper does not.
    //
    // It happens where the signal is recorded, not where it is read, but a
    // wavelength lost at the gap and a wavelength never written are the same
    // wavelength missing — so it rides the replay corner rather than paying for
    // a filter of its own. `rec` is a difference of two clipped values, so what
    // it can carry is bounded by 2 and this can never turn the corner over.
    //
    // Both of them move the corner, so both are a power of the pole rather than
    // a scale of the coefficient. `1 - c` is `exp(-2*pi*f/sr)`, so raising it
    // to `k` is a corner of `k * f` exactly, where multiplying `c` by `k` is
    // only that for corners far below the sample rate. The replay corner is not
    // one of those: at 15 ips it sits at 22 kHz, where the coefficient is 0.95
    // and has almost nowhere left to go, so scaling it overshot by 2.2× there
    // against 1.3× at 3¾ — hardest on the tape with the most to lose. It took a
    // 15 ips machine played hard to a 5.6 kHz corner where the erase had asked
    // for 12.4, darker at 10 kHz than a 3¾ machine sitting at rest, and left
    // the three speeds within 7 dB of each other where the wavelength wants
    // them 11 apart. The switch is supposed to be three machines.
    const held = 1 - s.erase * this.magEnv
    const k = (1 - 0.75 * drop) * (s.demag ? held * held : held)
    const gc = 1 - Math.exp(k * gapLog)
    this.gap = flushDenormal(this.gap + gc * (y - this.gap))
    this.gap2 = flushDenormal(this.gap2 + gc * (this.gap - this.gap2))
    y = this.gap2 + hiss
    const dropGain = 1 - 0.9 * drop

    if (s.bump === 0) {
      this.y = y * dropGain
      return
    }
    this.bumpLow = flushDenormal(this.bumpLow + s.bumpF * this.bumpBand)
    const high = y - this.bumpLow - s.bumpQ * this.bumpBand
    this.bumpBand = flushDenormal(this.bumpBand + s.bumpF * high)
    // The contour effect does not stop at the bump. Flux comes back round the
    // head core a second time and the response ripples on up the band, the next
    // one inverted and smaller — so the lift at the bottom is paid for by a
    // scoop in the low mids, which is the shape of a real machine's bottom
    // octave rather than one clean peak sitting on a flat line.
    this.ripLow = flushDenormal(this.ripLow + s.ripF * this.ripBand)
    const ripHigh = y - this.ripLow - s.bumpQ * this.ripBand
    this.ripBand = flushDenormal(this.ripBand + s.ripF * ripHigh)
    this.y =
      (y + s.bumpQ * (s.bump * this.bumpBand - s.ripple * this.ripBand)) *
      dropGain
  }

  private nextHazard() {
    return -Math.log(1 - this.rng())
  }

  listen(x: number) {
    this.line.write(x)
  }

  warm(x: number, s: Settings) {
    this.y = x
    this.record(s)
  }

  reset() {
    this.line.reset()
    this.settle()
  }

  settle() {
    this.up.reset()
    this.down.reset()
    this.pre = 0
    this.de = 0
    this.tiltY = 0
    this.hissY = 0
    this.grain = 0
    this.grain2 = 0
    this.gap = 0
    this.gap2 = 0
    this.floor = 0
    this.floor2 = 0
    this.print = 0
    this.magEnv = 0
    this.bumpLow = 0
    this.bumpBand = 0
    this.ripLow = 0
    this.ripBand = 0
    this.dropLeft = 0
    this.dropHazard = this.nextHazard()
    this.dropDepth = 0
    this.dropEnv = 0
    this.dcX = 0
    this.dcY = 0
  }
}

class HeadDirt {
  private readonly one = new OnePoleLP()
  private readonly two = new OnePoleLP()
  private poleA = 1
  private poleB = 1
  private walk = 0
  private caked = 0
  private gauss: Rng
  private readonly sr: number
  private readonly seed: number

  constructor(sr: number, seed: number) {
    this.sr = sr
    this.seed = seed
    this.gauss = gaussian(mulberry32(seed))
  }

  /** Moves the cake on by a block and sets what it costs the top end. */
  gather(dirt: number, umPerS: number, n: number) {
    if (dirt <= 0) {
      this.one.reset()
      this.two.reset()
      return
    }
    const k = 1 - Math.exp((-2 * Math.PI * DIRT_HZ * n) / this.sr)
    // Scaled so the walk's spread is one whatever the block length.
    this.walk += k * (this.gauss() * Math.sqrt((2 - k) / k) - this.walk)
    // A second lag, or the walk's own steps would grit the top end.
    const lag = 1 - Math.exp((-2 * Math.PI * DIRT_LAG_HZ * n) / this.sr)
    this.caked += lag * (this.walk - this.caked)
    const share = Math.min(Math.max(0.5 + 0.35 * this.caked, 0), 1)
    const um = dirt * DIRT_UM * (DIRT_LEAST + (1 - DIRT_LEAST) * share)
    const f3 = spacingHz(um, umPerS)
    this.poleA = lowPole(f3, this.sr)
    this.poleB = highPole(f3, this.sr)
  }

  read(x: number) {
    return this.two.process(this.one.process(x, this.poleA), this.poleB)
  }

  reset() {
    this.one.reset()
    this.two.reset()
    this.walk = 0
    this.caked = 0
    this.gauss = gaussian(mulberry32(this.seed))
  }
}

// The whole instrument printed to tape. Everything upstream is the room; this
// is the machine it was recorded on.
export class Tape implements Stage {
  label = 'tape'
  private headL: TapeHead
  private headR: TapeHead
  private dryL: DelayLine
  private dryR: DelayLine
  private driftY = 0
  private wow = new SineOsc()
  private wow2 = new SineOsc()
  private flut = new SineOsc()
  private flut2 = new SineOsc()
  private sqLow = 0
  private sqBand = 0
  private levelY = 0
  private biasY = 0
  private skewY = 0
  private readonly dirtL: HeadDirt
  private readonly dirtR: HeadDirt
  private lowL = new Highpass(2)
  private lowR = new Highpass(2)
  private readonly nr: {
    rec: [Compander, Compander][]
    play: [Compander, Compander][]
  }
  private nrRec = 0
  private nrPlay = 0
  private nominal: number
  private gauss: Rng
  private readonly s: Settings = {
    drive: 1,
    makeup: 1,
    emph: 1.2,
    emphCoef: 0,
    deCoef: 0,
    remanence: 0,
    bump: 0.5,
    tilt: 0,
    tiltCoef: 0,
    hiss: 0,
    hissCoef: 0,
    rough: 0,
    grainCoef: 0,
    magAtk: 0,
    magRel: 0,
    erase: ERASE,
    demag: false,
    dropAmt: 0,
    dropProb: 0,
    dropCoef: 0,
    dropSr: 0,
    headDc: 0,
    bumpF: 0,
    bumpQ: 1 / 1.2,
    ripple: 0,
    ripF: 0,
    printGain: 0,
    printDelay: 0,
    printCoef: 0,
  }

  // Every stream off one seed, the way every other seeded part of the board
  // draws its own — the tape had four numbers written into it instead, so two
  // takes of one board came back with the same hiss on them, the same dropouts
  // in the same places and the machine going off at the same moment. The heads
  // take a seed each and split it again, since a head owns both its hiss and
  // its own shed oxide.
  private live = false
  private heard = false
  private readonly sr: number

  constructor(sr: number, seed = 1) {
    this.sr = sr
    const draw = mulberry32(seed)
    const next = () => (draw() * 0x1_0000_0000) >>> 0
    this.headL = new TapeHead(sr, next())
    this.headR = new TapeHead(sr, next())
    this.nominal = Math.round((NOMINAL_MS / 1000) * sr)
    this.dryL = new DelayLine(this.nominal + 4)
    this.dryR = new DelayLine(this.nominal + 4)
    this.gauss = gaussian(mulberry32(next()))
    this.dirtL = new HeadDirt(sr, seed ^ 0xd1)
    this.dirtR = new HeadDirt(sr, seed ^ 0xd2)
    const pair = (decode: boolean): [Compander, Compander][] => [
      [new DolbyB(sr, decode), new DolbyB(sr, decode)],
      [new Dbx(sr, decode), new Dbx(sr, decode)],
    ]
    this.nr = { rec: pair(false), play: pair(true) }
  }

  // The compander a switch names, for both channels, reset when the switch
  // has just moved onto it so it starts from silence rather than from wherever
  // it was left.
  private compander(
    side: 'rec' | 'play',
    kind: number,
  ): [Compander, Compander] | null {
    const was = side === 'rec' ? this.nrRec : this.nrPlay
    if (side === 'rec') this.nrRec = kind
    else this.nrPlay = kind
    if (kind !== NR_DOLBY_B && kind !== NR_DBX) return null
    const pair = this.nr[side][kind === NR_DOLBY_B ? 0 : 1]!
    if (was !== kind) for (const c of pair) c.reset()
    return pair
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const mix = p[IDX.tapeMix]!
    if (this.live || mix > 0) this.roll(io, p, mix, ctx)
    else this.listen(io)
  }

  private listen(io: StereoBlock) {
    this.heard = true
    for (let i = 0; i < io.n; i++) {
      const l = io.l[i]!
      const r = io.r[i]!
      this.dryL.write(l)
      this.dryR.write(r)
      this.headL.listen(this.dryL.readAt(LATENCY, 0))
      this.headR.listen(this.dryR.readAt(LATENCY, 0))
    }
  }

  private roll(io: StereoBlock, p: Float32Array, mix: number, ctx: Ctx) {
    const entering = !this.live && this.heard
    const leaving = mix <= 0
    this.live = !leaving
    if (entering) {
      this.headL.settle()
      this.headR.settle()
    }
    const sp =
      SPEED[
        Math.min(
          Math.max(Math.round(p[IDX.tapeSpeed]!) - SLOWEST, 0),
          SPEED.length - 1,
        )
      ]!
    const fm =
      FORMAT[
        Math.min(Math.max(Math.round(p[IDX.tapeFormat]!), 0), FORMAT.length - 1)
      ]!
    const levelLane = ctx.mod.read(DEST.machineLevel)
    const biasLane = ctx.mod.read(DEST.machineBias)
    const skewLane = ctx.mod.read(DEST.machineAzimuth)
    const dropLane = ctx.mod.read(DEST.machineDrop)
    const knobDb = p[IDX.tapeDrive]!
    const knobBias = p[IDX.tapeBias]!
    const knobSkew = p[IDX.tapeAzimuth]!
    const riding =
      levelLane !== null ||
      biasLane !== null ||
      this.levelY !== 0 ||
      this.biasY !== 0
    const skewing = skewLane !== null || this.skewY !== 0
    const levelK = timeCoef(SMOOTH_SEC[IDX.tapeDrive]!, this.sr)
    const biasK = timeCoef(SMOOTH_SEC[IDX.tapeBias]!, this.sr)
    const skewK = timeCoef(SMOOTH_SEC[IDX.tapeAzimuth]!, this.sr)
    const bias = wired(knobBias, -1, 1, this.biasY)
    // Under-bias records hotter highs and distorts sooner; over-bias is duller
    // and squashes. One knob, the two moving against each other.
    const drive = recordDrive(knobDb, bias)
    // Gap loss is flat and then a cliff — a wavelength either fits across the
    // gap or it cancels in it — so the knee is where the two poles cross -3 dB
    // and the fall past it is 12 dB an octave. One pole was 6, which is a tone
    // control: it took the top off the midrange an octave early and still let
    // 20 kHz through at 3¾ ips, where a real machine has nothing up there at
    // all. Two is what makes the speed switch a different machine.
    const gapHz = Math.min(
      sp.gapHz * fm.gap * Math.pow(2, -bias * 0.5) * GAP_POLE,
      this.sr * 0.47,
    )
    const s = this.s
    s.drive = drive
    s.makeup = makeupFor(drive)
    // Record and replay have to be each other's inverse, or the machine at rest
    // colours a signal it never touched. A shelf that lifts the top by `g` from
    // a corner inverts to a shelf that cuts it by `g` from a corner `g` times
    // lower — run both from the same corner, as this did, and what is left over
    // is a 2 dB lump sitting on 1.2 kHz, which is the one part of the band that
    // could least afford one. Written out as poles rather than as corners, the
    // two cancel to the bit.
    const g = 1 + s.emph
    const recSr = this.sr * OVERSAMPLE
    const a = 1 - lpCoef(EMPH_HZ, recSr)
    s.emphCoef = 1 - a
    s.deCoef = 1 - (g * a) / (g + (1 - a) * (1 - g))
    // How far off centre the remanence sits the curve, per unit of level the
    // medium is carrying. Under-bias leaves more of the field behind, which is
    // the other half of why an underbiased tape is the one that crunches.
    s.remanence = p[IDX.tapeHyst]! * HYST_MAX * (1 - 0.35 * bias)
    s.bump = p[IDX.tapeBump]!
    s.tilt = -bias * 0.85
    s.tiltCoef = lpCoef(3000, this.sr)
    s.hiss = p[IDX.tapeHiss]! * sp.hiss * fm.hiss * 0.006
    s.demag = fm.demag
    s.hissCoef = lpCoef(1500, this.sr)
    s.rough = s.hiss * ASPERITY
    s.grainCoef = lpCoef(GRAIN_HZ, this.sr)
    s.magAtk = lpCoef(60, recSr)
    s.magRel = lpCoef(2.5, recSr)
    s.dropAmt = dropLane
      ? Math.max(wired(p[IDX.tapeDrop]!, 0, 1, dropLane[0]!), Number.MIN_VALUE)
      : p[IDX.tapeDrop]!
    s.dropProb = (s.dropAmt * 3) / this.sr
    s.dropCoef = lpCoef(120, this.sr)
    s.dropSr = this.sr
    s.headDc = 1 - (2 * Math.PI * HEAD_DC_HZ) / this.sr
    const bumpHz = sp.bumpHz * fm.bump
    s.bumpF = 2 * Math.sin((Math.PI * bumpHz) / this.sr)
    s.ripple = s.bump * RIPPLE_DEPTH
    s.ripF = 2 * Math.sin((Math.PI * bumpHz * RIPPLE_RATIO) / this.sr)
    s.printGain = p[IDX.tapePrint]! * 0.05 * fm.print
    s.printDelay = (sp.printMs / 1000) * this.sr
    s.printCoef = lpCoef(2500, this.sr)

    const skew = wired(knobSkew, 0, 1, this.skewY)
    const azimuth = (skew * AZIMUTH_MS * this.sr) / 1000
    const gapL = Math.log(1 - lpCoef(gapHz, this.sr))
    this.headL.gapLog = gapL
    this.headR.gapLog = gapL * (1 - 0.45 * skew)
    this.headL.restGap = 1 - Math.exp(this.headL.gapLog)
    this.headR.restGap = 1 - Math.exp(this.headR.gapLog)
    const wowAmt = p[IDX.tapeWow]! * sp.wobble * fm.wobble
    const flutAmt = p[IDX.tapeFlutter]! * sp.wobble * fm.wobble
    const driftCoef = lpCoef(0.12, this.sr)
    const msToSamples = this.sr / 1000
    const wowK = SineOsc.rate(sp.wowHz, this.sr)
    const wow2K = SineOsc.rate(sp.wowHz * 0.37, this.sr)
    const flutK = SineOsc.rate(sp.flutHz * fm.flut, this.sr)
    const flut2K = SineOsc.rate(sp.flutHz * fm.flut * 1.54, this.sr)
    const squealLane = ctx.mod.read(DEST.machineSqueal)
    const sqAmt = squealLane
      ? wired(p[IDX.tapeSqueal]!, 0, 1, squealLane[0]!)
      : p[IDX.tapeSqueal]!
    const sqOn = sqAmt > 0
    const spanOn = sqOn || flutAmt > 0
    // The coefficient is scaled per sample rather than resolved, since a
    // resonance that has to call a sine to wander is one the transport can't
    // afford to have wandering.
    const sqF =
      2 * Math.sin((Math.PI * Math.min(sp.squealHz, this.sr * 0.15)) / this.sr)
    const sqGrip = sqOn ? SQ_SLIP + sqAmt * (SQ_GRIP - SQ_SLIP) : SCRAPE_BITE
    const spanSeed = SQ_SEED + flutAmt * SCRAPE_SEED
    // A span that is merely resonating does not carry across a studio; one that
    // has taken off does. It is also what keeps a machine with nothing playing
    // and the hiss down silent, which flutter has no business changing.
    const sqBleed = sqOn ? SQ_BLEED : 0
    const sqFm = SQ_FM_MS * msToSamples
    // Two poles that cross -3 dB at the format's corner, the way the gap does.
    const lowOn = fm.lowHz > 0
    const lowC = lowOn ? lpCoef(fm.lowHz / GAP_POLE, this.sr) : 0
    const dirt = p[IDX.tapeDirt]!
    const umPerS = sp.ips * UM_PER_INCH
    this.dirtL.gather(dirt, umPerS, io.n)
    this.dirtR.gather(dirt, umPerS, io.n)
    const enc = this.compander('rec', Math.round(p[IDX.tapeNrRec]!))
    const dec = this.compander('play', Math.round(p[IDX.tapeNrPlay]!))
    const head = this.nominal - LATENCY
    if (entering)
      for (let k = WARM; k > 0; k--) {
        this.headL.warm(this.dryL.readAt(k - 1, 0), s)
        this.headR.warm(this.dryR.readAt(k - 1, 0), s)
      }

    for (let i = 0; i < io.n; i++) {
      this.driftY = flushDenormal(
        this.driftY + driftCoef * (this.gauss() - this.driftY),
      )
      const drift = this.driftY * 260
      const tension = Math.min(Math.max(drift, -1), 1)

      // The free span between the guides, which is one piece of the machine and
      // so one resonator. Friction falls as the tape starts to move, which is a
      // damping term that gets smaller the harder the span is gripping — under
      // the line it is a resonance the friction rattles, and over it the
      // damping has gone negative and the span takes off on its own and settles
      // into a limit cycle.
      //
      // Those are scrape flutter and a squeal, and they are the same thing.
      // Nothing here plays either one: what comes out is where the friction
      // curve's slope put the damping.
      let span = 0
      if (spanOn) {
        const f = sqF * (1 + SQ_WANDER * tension)
        const bite = sqGrip + SQ_TENSION * tension
        const damp = SQ_MU * (this.sqBand * this.sqBand * SQ_SAT - bite)
        this.sqLow = flushDenormal(this.sqLow + f * this.sqBand)
        const high = this.gauss() * spanSeed - this.sqLow - damp * this.sqBand
        this.sqBand = flushDenormal(this.sqBand + f * high)
        span = this.sqBand
      }

      const wobbleMs =
        wowAmt *
          1.6 *
          (0.75 * this.wow.step(wowK) + 0.25 * this.wow2.step(wow2K)) +
        flutAmt *
          0.16 *
          (0.6 * this.flut.step(flutK) + 0.4 * this.flut2.step(flut2K)) +
        tension * 0.9 * wowAmt
      // What the span does is the tape's own speed past the head, so it lands on
      // the head delay with the rest of the transport. Under the line that is
      // the grain flutter puts on everything; over it, everything already
      // recorded wobbles at the squeal's rate — which is why a machine going
      // off sounds wrong on material that has none of it in it.
      const d = Math.max(head + wobbleMs * msToSamples + span * sqFm, 4)

      const inL = io.l[i]!
      const inR = io.r[i]!
      this.dryL.write(inL)
      this.dryR.write(inR)
      let recL = inL
      let recR = inR
      if (enc) {
        enc[0].y = inL
        enc[0].process()
        recL = enc[0].y
        enc[1].y = inR
        enc[1].process()
        recR = enc[1].y
      }
      if (riding) {
        const toLevel = levelLane ? levelLane[i]! : 0
        const toBias = biasLane ? biasLane[i]! : 0
        this.levelY = flushDenormal(
          this.levelY + levelK * (toLevel - this.levelY),
        )
        this.biasY = flushDenormal(this.biasY + biasK * (toBias - this.biasY))
        const biasAt = wired(knobBias, -1, 1, this.biasY)
        s.drive = recordDrive(
          wired(knobDb, LEVEL.lo, LEVEL.hi, LEVEL.scale * this.levelY),
          biasAt,
        )
        s.makeup = makeupFor(s.drive)
        s.tilt = -biasAt * 0.85
      }
      let skewAt = azimuth
      if (skewing) {
        const toSkew = skewLane ? skewLane[i]! : 0
        this.skewY = flushDenormal(this.skewY + skewK * (toSkew - this.skewY))
        skewAt =
          (wired(knobSkew, 0, 1, this.skewY) * AZIMUTH_MS * this.sr) / 1000
      }
      const { headL, headR } = this
      headL.y = recL
      headL.delay = d
      headL.process(s)
      headR.y = recR
      headR.delay = d + skewAt
      headR.process(s)
      let wetL = headL.y
      let wetR = headR.y
      if (dirt > 0) {
        wetL = this.dirtL.read(wetL)
        wetR = this.dirtR.read(wetR)
      }
      if (lowOn) {
        wetL = this.lowL.process(wetL, lowC)
        wetR = this.lowR.process(wetR, lowC)
      }
      if (dec) {
        dec[0].y = wetL
        dec[0].process()
        wetL = dec[0].y
        dec[1].y = wetR
        dec[1].process()
        wetR = dec[1].y
      }

      // The dry side runs down the same nominal delay, so the blend only combs
      // when the transport actually wobbles.
      // The dry tap is a whole number of samples and never moves, so it splits
      // to itself and a zero fraction: nothing here to clamp or floor.
      // And the other way out is the room: a machine doing this is audible
      // across a studio, so it arrives past the heads rather than through them.
      const scream = span * sqBleed
      const outL =
        this.dryL.readAt(this.nominal, 0) * (1 - mix) + (wetL + scream) * mix
      const outR =
        this.dryR.readAt(this.nominal, 0) * (1 - mix) + (wetR + scream) * mix
      if (entering || leaving) {
        const fade = entering ? (i + 1) / io.n : 1 - (i + 1) / io.n
        io.l[i] = inL + (outL - inL) * fade
        io.r[i] = inR + (outR - inR) * fade
      } else {
        io.l[i] = outL
        io.r[i] = outR
      }
    }
  }

  panic() {
    this.live = false
    this.heard = false
    this.headL.reset()
    this.headR.reset()
    this.dryL.reset()
    this.dryR.reset()
    this.driftY = 0
    this.levelY = 0
    this.biasY = 0
    this.skewY = 0
    this.wow.reset()
    this.wow2.reset()
    this.flut.reset()
    this.flut2.reset()
    this.sqLow = 0
    this.sqBand = 0
    this.dirtL.reset()
    this.dirtR.reset()
    this.lowL.reset()
    this.lowR.reset()
    for (const side of [this.nr.rec, this.nr.play])
      for (const pair of side) for (const c of pair) c.reset()
  }
}
