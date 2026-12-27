import { MACHINES } from '../machines.ts'
import { octaves } from './util/pitch.ts'
import { flushDenormal } from './util/softclip.ts'

/** The machines with a pitch, or a beat, worth chasing. */
export const CHASED = [
  'Plinky',
  'Clatter',
  'Glint',
  'Parlor',
  'Growler',
  'Howler',
  'Prattle',
] as const
export const CHASE_CHOICES = ['off', ...CHASED, 'the mic']
const CHASED_TAP = CHASED.map(name => MACHINES.findIndex(m => m.name === name))
const MIC = CHASE_CHOICES.length - 1

/** What the counter in the loop divides by, so what the oscillator lands on. */
export const CHASE_NAMES = ['÷4', '÷2', '×1', '×2', '×3', '×5', '×7']
const CHASE_RATIO = [0.25, 0.5, 1, 2, 3, 5, 7]

/** The `outs` tap the choice reads, or -1 for the mic and for none. */
export const chasedTap = (choice: number) =>
  choice === MIC ? -1 : (CHASED_TAP[Math.round(choice) - 1] ?? -1)

const CENTRE_HZ = 110
const LOW_OCT = -4
const HIGH_OCT = 6

// The loop filter: how fast its capacitor charges, in octaves a second for each
// cycle a second of what it hears, and what the resistor in series with it adds
// while it does. By the cycle, since at one rate for every note the capacitor ran
// to the end of its range between two cycles of a bass note. A dried capacitor
// charges faster and the resistor no longer steadies it. The knob is bent so the
// wobble starts before halfway.
const PULL = 0.15
const PULL_DRY = 25
const STEADY = 0.6
const STEADY_DRY = 0.12
const DRY_BEND = 0.3
/** Octaves a second it falls at, once a cycle is this overdue. By the cycle, it
    would be at the bottom before the gate had begun to shut. */
const DIVE = 14
const OVERDUE = 1.25
/** Cycles missing before the gate starts to shut. */
const LOST = 3
/** The rates it takes for a pitch. */
const SLOWEST_HZ = 15
const FASTEST_HZ = 4000
const FOLLOW = 0.3
const LEAK = 0.6

// The comparator listens through a filter, or every buzz on a wave would count
// as a cycle of it. At 900 Hz it ran sharp of Glint's chords and lost Growler.
const EAR_HZ = 400

const ENV_S = 0.05
const TRIP = 0.25
const QUIET = 0.002
/** How long the gate holds between cycles, how fast it shuts once they stop, so
    the fall is heard and the bottom is not, and how loud a machine opens it all
    the way. */
const TAIL_S = 0.25
const SHUT_S = 0.1
const OPEN = 0.06

// A 4046 phase-locked loop round an oscillator: a comparator squares up the
// machine it chases, an edge detector says whether the oscillator is late or
// early, and a capacitor turns that into its pitch. A steady note it catches,
// overshoots and settles on. A chord has no one edge to lock to, so it never
// settles, and with nothing coming in the detector only ever says early, so the
// pitch falls half an octave every thirtieth of a second.
export class PitchChaser {
  /** Where the loop has the oscillator, in Hz. */
  hz = CENTRE_HZ
  /** How far the machine being chased holds the oscillator open, 0 to 1. */
  open = 0
  private readonly sr: number
  private readonly fall: number
  private readonly tail: number
  private readonly shut: number
  private readonly ear: number
  private heard1 = 0
  private heard2 = 0
  private charge = 0
  /** How often what it chases comes round, and samples since it last did. */
  private rate = CENTRE_HZ
  private since = 0
  private count = 0
  private tall = 0
  private loud = 0
  private high = false
  private late = false
  private early = false

  constructor(sr: number) {
    this.sr = sr
    this.fall = Math.exp(-1 / (ENV_S * sr))
    this.tail = Math.exp(-1 / (TAIL_S * sr))
    this.shut = Math.exp(-1 / (SHUT_S * sr))
    this.ear = 1 - Math.exp((-2 * Math.PI * EAR_HZ) / sr)
  }

  /** One sample of what it chases, and what the oscillator ran at last. */
  step(input: number, was: number, choice: number, dry: number) {
    const loud = Math.abs(input)
    this.heard1 = flushDenormal(this.heard1 + this.ear * (input - this.heard1))
    this.heard2 = flushDenormal(
      this.heard2 + this.ear * (this.heard1 - this.heard2),
    )
    const x = this.heard2
    this.tall = flushDenormal(Math.max(Math.abs(x), this.tall * this.fall))

    if (this.since < this.sr) this.since++
    const trip = TRIP * this.tall
    if (this.high) {
      if (x < -trip) this.high = false
    } else if (x > trip && this.tall > QUIET) {
      this.high = true
      const rate = Math.min(this.sr / this.since, FASTEST_HZ)
      if (rate > SLOWEST_HZ) this.rate += FOLLOW * (rate - this.rate)
      this.since = 0
      if (this.early) this.early = false
      else this.late = true
    }
    this.count += was / CHASE_RATIO[Math.round(choice)]! / this.sr
    if (this.count >= 1) {
      this.count -= Math.floor(this.count)
      if (this.late) this.late = false
      else this.early = true
    }

    const says = (this.late ? 1 : 0) - (this.early ? 1 : 0)
    const missing = (this.since * this.rate) / this.sr
    const lost = missing > LOST
    this.loud = flushDenormal(
      Math.max(
        lost ? 0 : Math.min(loud, OPEN),
        this.loud * (lost ? this.shut : this.tail),
      ),
    )
    this.open = this.loud / OPEN
    const worn = dry ** DRY_BEND
    const pull =
      missing > OVERDUE ? DIVE : this.rate * PULL * (PULL_DRY / PULL) ** worn
    this.charge += (says * pull) / this.sr
    if (says === 0) this.charge -= (this.charge * LEAK) / this.sr
    this.charge = Math.min(Math.max(this.charge, LOW_OCT), HIGH_OCT)
    const steady = lost ? 0 : STEADY * (STEADY_DRY / STEADY) ** worn
    const oct = this.charge + says * steady
    this.hz = CENTRE_HZ * octaves(Math.min(Math.max(oct, LOW_OCT), HIGH_OCT))
  }

  reset() {
    this.hz = CENTRE_HZ
    this.open = 0
    this.heard1 = 0
    this.heard2 = 0
    this.charge = 0
    this.rate = CENTRE_HZ
    this.since = 0
    this.count = 0
    this.tall = 0
    this.loud = 0
    this.high = false
    this.late = false
    this.early = false
  }
}
