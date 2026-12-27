import {
  BAND_ROWS,
  IDX,
  MAX_SOURCES,
  N_TAPS,
  SOURCE_TAPS,
  TAP_BUS,
  TAP_MIC,
} from '../engine/params.ts'
import { BEND_LINE_KEYS, tapMaskOf } from '../jacks.ts'
import { MACHINES } from '../machines.ts'
import { PEDALS, pedalOrderAt } from '../pedals.ts'
import { Film } from './film.ts'
import { MIC, micInto } from './micJacks.ts'
import { DELAY_ON_FIRST, DELAY_ON_SECOND, MicLine } from './micLine.ts'
import { DEST, ModBus, SOURCE_LEVEL_DEST } from './modbus.ts'
import { Sleep } from './sleep.ts'
import {
  BLOCK,
  GLINT_REGS,
  NEEDS_FM,
  NEEDS_TOY,
  type Ctx,
  type Stage,
  type StereoBlock,
  type WrittenBus,
} from './stage.ts'
import { CRUSH_WITH_TAP } from './stages/crusher.ts'
import { RING_FROM_TAP } from './stages/ringmod.ts'
import { TAPE_AT_BENDS, TAPE_AT_END, TAPE_AT_PEDALS } from './stages/tape.ts'
import { Thermal } from './thermal.ts'
import { TriggerBus, voiceMask } from './trigbus.ts'
import { BandMeter } from './util/bandMeter.ts'
import { popcount } from './util/bits.ts'
import { GroundBounce } from './util/bounce.ts'
import { Burst } from './util/burst.ts'
import { DelayLine } from './util/delayline.ts'
import { Follower, coef } from './util/follower.ts'
import {
  LoopAmp,
  ampVoicing,
  newVoicing,
  type AmpVoicing,
} from './util/loopamp.ts'
import { DcBlocker, OnePoleLP, lpCoef, tilt } from './util/onepole.ts'
import { octaves } from './util/pitch.ts'
import { mulberry32, type Rng } from './util/rng.ts'
import { flushDenormal, softclip } from './util/softclip.ts'
import { Vactrol } from './vactrol.ts'

import type { MelodyMemory } from './melodyMemory.ts'
import type { Supplies } from './supplies.ts'

const LIMIT_CEIL = 0.891 // −1 dBFS

/** where the summing amp is lined up: the level a busy bus already peaks at,
    and so the level the drive knob is being asked to do something to. */
const BUS_REF = 0.6

const TOY_TAP = SOURCE_TAPS.indexOf('toyChip')
const FM_TAP = SOURCE_TAPS.indexOf('fmChip')

const FEEDS_CARRIER = 1
const FEEDS_LOGIC = 2
const FEEDS_TOY = 4
const FEEDS_FM = 8

const ON_MASTER = -1
const BUNDLED = -2
const MAX_BUNDLES = BEND_LINE_KEYS.length + PEDALS.length

const seatOf = (lines: number, was: number) =>
  was !== 0
    ? BUNDLED
    : lines === 0
      ? ON_MASTER
      : (lines & (lines - 1)) === 0
        ? 31 - Math.clz32(lines)
        : BUNDLED

const within = (inner: number, outer: number) => (inner & ~outer) === 0

const SLOT_IDX = [
  IDX.bendSlot0,
  IDX.bendSlot1,
  IDX.bendSlot2,
  IDX.bendSlot3,
  IDX.bendSlot4,
  IDX.bendSlot5,
]

/** The sources' mute switches, in the order the chain sums them; -1 where a
    source has none. */
const NO_MUTE = -1
const MUTE_IDX = MACHINES.map(m => ('mute' in m ? IDX[m.mute] : NO_MUTE))
const DUCK_IDX = MACHINES.map(m => IDX[m.duck])

const BYPASS_IDX = PEDALS.map(p => IDX[p.mute])
const PEDAL_LINES_IDX = PEDALS.map(p => IDX[p.into])
const BEND_LINES_IDX = BEND_LINE_KEYS.map(k => IDX[k])

const BEND_BYPASS_IDX = [
  IDX.ringMute,
  IDX.crushMute,
  IDX.distMute,
  IDX.combMute,
  IDX.glitchMute,
  IDX.filtMute,
  IDX.shiftMute,
  IDX.octMute,
  IDX.codecMute,
  IDX.rackMute,
  IDX.radioMute,
  IDX.tvMute,
]

// Where the brightness bus sits at zero: a programme-like split of high against
// total energy. Above it the loop is running brighter than the thing it started
// as, which is what a squeal climbing its own feedback does.
const BRIGHT_REF = 0.35

// A cold joint under a bend slot. Solder that has crystallised passes signal
// until it doesn't: the stage leaves the path outright for a few milliseconds
// rather than fading down, so what it was ringing is cut off where it stood.
// Block granularity, which is 2.7 ms — the resolution a chattering contact
// actually works at.
class Joint {
  private openFor = 0
  private burst: Burst
  private wasOpen = false
  /** Set by pass(): the joint has just broken, or just come back. */
  moved = false

  private readonly sr: number
  private readonly rng: Rng

  constructor(sr: number, rng: Rng) {
    this.sr = sr
    this.rng = rng
    this.burst = new Burst(sr, 1.2)
  }

  /** True when the joint is passing; `moved` says it just changed its mind. */
  pass(chatter: number, cluster: number, n: number): boolean {
    this.burst.coolFor(n)
    if (this.openFor > 0) this.openFor -= n
    else if (chatter > 0) {
      const perBlock = ((0.4 + chatter * 9) * n) / this.sr
      if (this.burst.roll(perBlock, cluster, this.rng, n)) {
        this.openFor = Math.floor(
          (0.002 + this.rng() * 0.09 * chatter) * this.sr,
        )
      }
    }
    const open = this.openFor > 0
    this.moved = open !== this.wasOpen
    this.wasOpen = open
    return !open
  }

  reset() {
    this.openFor = 0
    this.wasOpen = false
    this.moved = false
    this.burst.reset()
  }
}

// How many send/return loops the desk has. One is a squeal: a single delay
// round a single saturation settles into a mode and stays in it. Three
// cross-fed is a different instrument — a ring of coupled nonlinear delays has
// no mode to settle into, so it hunts, bifurcates and falls over on its own,
// which is what people are actually doing when they play a mixer with nothing
// plugged into it.
const N_LOOPS = 3

// One channel strip of the no-input desk: a send off the output bus, a tilt, a
// delay standing for however long that patch cord and its circuit take, and the
// amplifier it all comes back through.
//
// The amp is the loop's own, not a shared one, because blocking and slew both
// carry state that is about *this* loop's history — two loops through one amp
// would cut each other off, which is a thing a desk with one shared bus amp
// does and a desk with three returns does not.
class DeskLoop {
  private readonly lineL: DelayLine
  private readonly lineR: DelayLine
  private readonly ampL = new LoopAmp()
  private readonly ampR = new LoopAmp()
  private readonly tiltLpL = new OnePoleLP()
  private readonly tiltLpR = new OnePoleLP()
  private tilt = 0
  private readonly tiltCoef: number
  delay = 1
  /** Fader up and a line to come back down: what makes this strip exist. */
  on = false
  private wasOn = false
  amt = 0
  combG = 0
  /** This sample's read off the line, taken before anything writes, so a ring
      of them all see the same instant rather than each other's next one. */
  dL = 0
  dR = 0
  /** This sample's return, which is what the bus sums and what the line keeps. */
  wL = 0
  wR = 0
  /** The strip this one's return is patched across to, and how much of each
      it hears: set once a block. */
  other: DeskLoop = this
  near = 1
  cross = 0

  constructor(sr: number) {
    this.lineL = new DelayLine(0.5 * sr + 4)
    this.lineR = new DelayLine(0.5 * sr + 4)
    this.tiltCoef = lpCoef(800, sr)
  }

  open(amt: number, ms: number, slope: number, sr: number, wired = false) {
    this.on = wired || amt > 0
    if (this.on && !this.wasOn) this.clear()
    this.wasOn = this.on
    this.setAmt(amt)
    this.delay = Math.max((ms / 1000) * sr, 1)
    this.tilt = slope
  }

  setAmt(amt: number) {
    this.amt = amt
    this.combG = Math.min(amt, 1.05)
  }

  read() {
    this.dL = this.lineL.read(this.delay)
    this.dR = this.lineR.read(this.delay)
  }

  // The send, tilted: which end of the band this strip gives back decides which
  // register it screams in, and three strips tilted differently is three squeals
  // that never quite agree.
  private send(x: number, lp: OnePoleLP): number {
    const y = x * this.amt
    return tilt(y, lp.process(y, this.tiltCoef), this.tilt)
  }

  /** One sample of the bus at `i` through the strip, with the rail in `v`. */
  run(io: StereoBlock, i: number, v: AmpVoicing) {
    const { other, near, cross, ampL, ampR } = this
    const retL = near * this.dL + cross * other.dL
    const retR = near * this.dR + cross * other.dR
    ampL.y = this.send(io.l[i]!, this.tiltLpL) + this.combG * retL
    ampR.y = this.send(io.r[i]!, this.tiltLpR) + this.combG * retR
    ampL.process(v)
    ampR.process(v)
    this.wL = ampL.y
    this.wR = ampR.y
    this.lineL.write(this.wL)
    this.lineR.write(this.wR)
  }

  // A strip that is down is never read or written, so what it held when it
  // went down would come back up with it.
  private clear() {
    this.lineL.reset()
    this.lineR.reset()
    this.ampL.reset()
    this.ampR.reset()
    this.tiltLpL.reset()
    this.tiltLpR.reset()
  }

  reset() {
    this.clear()
    this.on = false
    this.wasOn = false
    this.dL = 0
    this.dR = 0
    this.wL = 0
    this.wR = 0
  }
}

// The full signal path in one place: sources sum (plus feedback return and
// mic), the bend slots, the pedal board — both in whatever order they are set
// to — brownout, then the always-on safety tail: dc block → softclip →
// feedback tap → limiter.
export class Chain {
  /** The melody memories, ticked once a block right after the trigger bus clears. */
  melodies: MelodyMemory[] = []
  supplies: Supplies | null = null
  private readonly ctx: Ctx

  /** A key going down or coming up on any keyboard, for the bay's ADSR gate. */
  wireLevels(p: Float32Array, out: Float32Array) {
    return this.ctx.mod.wireLevels(p, out)
  }

  keyGate(semitone: number, down: boolean) {
    this.ctx.trig.keyGate(semitone, down)
  }
  /** A loop from another page. It is an input, so a panic leaves it playing. */
  readonly film: Film
  private readonly micLine: MicLine
  private readonly sleepers = new Sleep()
  private readonly micDry = new Float32Array(BLOCK)
  private readonly micLate = new Float32Array(BLOCK)
  private readonly fbRetL = new Float32Array(BLOCK)
  private readonly fbRetR = new Float32Array(BLOCK)
  private readonly dcL = new DcBlocker()
  private readonly dcR = new DcBlocker()
  private readonly brightLp = new OnePoleLP()
  private readonly hfEnv = new Follower()
  private readonly allEnv = new Follower()
  private readonly loops: DeskLoop[]
  /** Which strip each one's Cross send lands on, settled once a block. */
  // The supply the return amps share, and how loaded they are having it. The
  // desk is on the same board as everything else, so Starve and Brownout pull
  // it down from under them as well.
  private readonly deskEnv = new Follower()
  private deskRail = 1
  private deskLast = 0
  private driveDbWas = Number.NaN
  private readonly fbVoicing = newVoicing()
  private outGainWas = -1
  private outEnv = new Follower()
  private limitEnv = 0
  // The six slot params, read once a block into a buffer this owns, and one bit
  // per bend id for the duplicates. Nothing in process() allocates: a Set and a
  // spread per block is 375 collections a second on the audio thread.
  private readonly slots = new Float32Array(6)
  // The bus as each source found it, so the next one's difference is its own
  // channel and nothing else's. The right channel is only kept while the stem
  // tape is running: the meters read the left alone.
  private readonly tapPrev = new Float32Array(BLOCK)
  private readonly tapPrevR = new Float32Array(BLOCK)
  private thermal: Thermal
  private ground: GroundBounce
  private relayBurst: Burst
  private rng: Rng
  private joints: Joint[]
  // What the board has re-soldered for itself: a running permutation of the six
  // slot positions, and however many pins the feedback return has walked. Both
  // sit on top of the params rather than in them, so the settings on screen stay
  // the settings you gave it — the order and the routing are what moved.
  private order = [0, 1, 2, 3, 4, 5]
  /**
   * What the chain is actually doing, as against what it was set to. Both of
   * the Solder controls rewrite the path from inside the audio thread — the
   * relay swaps two positions and a dry joint drops one out mid-note — and
   * neither of them touches a control, so the panel has no other way to know.
   * A rack drawn off the board alone is a drawing of the chain you asked for
   * while a different one plays.
   *
   * `walk[k]` is the position the signal reads at its kth step, and bit k of
   * `dropped` says that step's joint was open for this block. Both are read
   * every block and posted with the meter; nothing in the audio path reads
   * them.
   */
  readonly walk = Uint8Array.from(SLOT_IDX.map((_, i) => i))
  dropped = 0
  private fbShift = 0

  /**
   * How hard the limiter leaned on the last block, 0 to 1. Read by nothing in
   * the audio path — it goes up to the main thread, where it is the only thing
   * that can tell a board sitting on the edge of running away from one that is
   * merely loud, or already pinned flat against the ceiling.
   */
  duck = 0

  /**
   * Blocks in which a stage put a non-finite sample on the bus, or on a bus it
   * `writes`, and the stage that did it last. That stage alone is panicked and
   * what it wrote zeroed. The whole board goes when two stages fault in one
   * block, since the poison is then on a shared bus, or when it still reaches
   * the output, read as `chain`.
   */
  faults = 0
  faultStage = ''
  private blockFaults = 0

  /**
   * How loud each source, the mic and the bus itself have been since the last
   * read, held at the peak rather than averaged — a kick every half second is
   * a channel doing something, and a mean over that window says it is nearly
   * silent. Whoever reads it clears it; nothing in the audio path reads it.
   */
  readonly taps = new Float32Array(N_TAPS)

  /**
   * Each source on its own, for this block: `stems[k * BLOCK + i]` is what
   * source k put on the bus at sample i, mono, dry.
   *
   * Taken the same way the meters are — as the difference a source made to the
   * sum — because that is the only place the sources are still separate.
   * Everything from the summing amp down (drive, bends, pedals, brownout, tape,
   * the limiter) is applied to the sum, so a stem taken after the bus would mean
   * running the whole chain once per source. A stem here is the dry machine; the
   * master is the take with the board on it.
   *
   * Written only while `capturing` is set, and nothing in the audio path reads
   * it. Off, this costs the block a boolean.
   */
  readonly stems = new Float32Array(MAX_SOURCES * BLOCK)

  /** Whether the stem tape is running. Set by the worklet when a take is armed
      for stems, and by nothing else. */
  capturing = false

  /** Each source's and the mic's octave bands, for the live view. Splits the
      sources into `stems` while it is on, the way the stem tape does. */
  readonly bands: BandMeter

  /** Each muted source's gain as the last block ended, so a switch fades over
      one block rather than cutting. */
  private readonly muteGain = new Float32Array(MUTE_IDX.length).fill(1)

  /** The same for each pedal's wet share, plus the block the pedal was handed,
      which a bypassed pedal's output fades against. */
  private readonly bypassGain = new Float32Array(BYPASS_IDX.length).fill(1)
  private readonly bendGain = new Float32Array(BEND_BYPASS_IDX.length).fill(1)
  private readonly dryL = new Float32Array(BLOCK)
  private readonly dryR = new Float32Array(BLOCK)

  /** Each machine's own line, the mic's last, for the units cabled onto it. */
  private readonly inserts: StereoBlock[] = Array.from(
    { length: TAP_MIC + 1 },
    () => ({
      l: new Float32Array(BLOCK),
      r: new Float32Array(BLOCK),
      n: BLOCK,
    }),
  )
  private readonly bendAt = new Int8Array(BEND_LINES_IDX.length).fill(ON_MASTER)
  private readonly pedalAt = new Int8Array(PEDAL_LINES_IDX.length).fill(
    ON_MASTER,
  )
  private readonly unitLines = new Int32Array(MAX_BUNDLES)
  private readonly unitWas = new Int32Array(MAX_BUNDLES)
  private readonly unitRank = new Int16Array(MAX_BUNDLES)
  private jacked = 0
  private inline = 0
  private bundled = false
  private readonly bundleTo = new Int32Array(MAX_BUNDLES)
  private readonly bundleFrom = new Int32Array(MAX_BUNDLES)
  private readonly bundleUnit = new Int8Array(MAX_BUNDLES)
  private readonly bundleRank = new Int16Array(MAX_BUNDLES)
  private readonly bundleOrder = new Uint8Array(MAX_BUNDLES)
  private readonly bundleRetL = new Float32Array(MAX_BUNDLES * BLOCK)
  private readonly bundleRetR = new Float32Array(MAX_BUNDLES * BLOCK)
  private readonly bundleIo: StereoBlock = {
    l: new Float32Array(BLOCK),
    r: new Float32Array(BLOCK),
    n: BLOCK,
  }
  private readonly bundleInL = new Float32Array(BLOCK)
  private readonly unitIn = new Float32Array(BLOCK)
  readonly returns = new Float32Array(MAX_BUNDLES)
  private readonly bundleInR = new Float32Array(BLOCK)
  /** Each unit's wet share on the line it is cabled onto, as this block began
      and as it ends: a unit moving lines fades out on one and in on the next. */
  private readonly bendSeatFrom = new Float32Array(BEND_LINES_IDX.length).fill(
    1,
  )
  private readonly bendSeat = new Float32Array(BEND_LINES_IDX.length).fill(1)
  private readonly pedalSeatFrom = new Float32Array(
    PEDAL_LINES_IDX.length,
  ).fill(1)
  private readonly pedalSeat = new Float32Array(PEDAL_LINES_IDX.length).fill(1)
  private seated = false
  /** Which of the carrier, logic, toy and FM buses each machine's line feeds
      this block, so those buses carry the line its units leave. */
  private readonly feeds = new Uint8Array(TAP_MIC + 1)
  private readonly micWet = new Float32Array(BLOCK)
  /** Each machine's channel vactrol, and one bit per channel it darkens. */
  private readonly vactrols: Vactrol[]
  private ducked = 0
  /** How far each channel's vactrol has darkened its line since the last read,
      0 to 1. Whoever reads it clears it; nothing in the audio path reads it. */
  readonly ldr = new Float32Array(MAX_SOURCES)

  sources: Stage[] = []
  bendById: (Stage | undefined)[] = []
  pedals: Stage[] = []
  post: Stage[] = []
  /** The tape machine, which is one of `post` and which Tape at can lift out
      of it to the head of the bends or the pedals. */
  tape: Stage | null = null

  readonly sr: number

  constructor(sr: number, seed = 1) {
    this.sr = sr
    this.bands = new BandMeter(BAND_ROWS, sr)
    this.film = new Film(sr)
    this.ctx = {
      sr,
      mic: new Float32Array(BLOCK),
      mic2: new Float32Array(BLOCK),
      fb: new Float32Array(BLOCK),
      railV: new Float32Array(BLOCK).fill(1),
      sag: new Float32Array(BLOCK),
      droop: new Float32Array(BLOCK),
      env: new Float32Array(BLOCK),
      out: new Float32Array(BLOCK),
      step: new Float32Array(BLOCK),
      carrier: new Float32Array(BLOCK),
      logic: new Float32Array(BLOCK),
      toy: new Float32Array(BLOCK),
      fm: new Float32Array(BLOCK),
      send: new Float32Array(BLOCK),
      bright: new Float32Array(BLOCK),
      gnd: new Float32Array(BLOCK),
      regs: new Uint8Array(GLINT_REGS),
      heat: 0,
      fbDest: 0,
      mod: new ModBus(sr, seed ^ 0x51f),
      trig: new TriggerBus(),
    }
    this.loops = Array.from({ length: N_LOOPS }, () => new DeskLoop(sr))
    this.vactrols = MACHINES.map(() => new Vactrol(sr))
    this.thermal = new Thermal(sr)
    this.micLine = new MicLine(sr)
    this.ground = new GroundBounce(sr)
    this.rng = mulberry32(seed ^ 0x9e37)
    this.relayBurst = new Burst(sr, 3)
    this.joints = SLOT_IDX.map(
      (_, i) => new Joint(sr, mulberry32(seed ^ (0x4a17 + i))),
    )
  }

  /**
   * The bay's lane for one destination, for whatever reads the bus from outside
   * the chain. Stages get theirs off `ctx.mod` on the way past; the deck runs
   * around the chain rather than in it, so it asks here once the block it wants
   * the lane from has been rendered.
   */
  lane(dest: number): Float32Array | null {
    return this.ctx.mod.read(dest)
  }

  panic() {
    for (const s of this.sources) s.panic()
    for (const s of this.bendById) s?.panic()
    for (const s of this.pedals) s.panic()
    for (const s of this.post) s.panic()
    for (const m of this.melodies) m.panic()
    this.supplies?.reset()
    this.fbRetL.fill(0)
    this.fbRetR.fill(0)
    this.dcL.reset()
    this.dcR.reset()
    this.brightLp.reset()
    this.hfEnv.reset()
    this.allEnv.reset()
    for (const lp of this.loops) lp.reset()
    for (const v of this.vactrols) v.reset()
    this.ldr.fill(0)
    this.outEnv.reset()
    this.ctx.mod.panic()
    this.ctx.trig.panic()
    this.sleepers.reset()
    this.ctx.railV.fill(1)
    this.ctx.sag.fill(0)
    this.ctx.droop.fill(0)
    this.ctx.env.fill(0)
    this.ctx.out.fill(0)
    this.ctx.step.fill(0)
    this.ctx.carrier.fill(0)
    this.ctx.logic.fill(0)
    this.ctx.toy.fill(0)
    this.ctx.fm.fill(0)
    this.ctx.send.fill(0)
    this.ctx.bright.fill(0)
    this.ctx.gnd.fill(0)
    this.ctx.regs.fill(0)
    this.ground.reset()
    this.ctx.heat = 0
    this.thermal.reset()
    this.micLine.reset()
    this.relayBurst.reset()
    for (const j of this.joints) j.reset()
    this.order = [0, 1, 2, 3, 4, 5]
    this.walk.set(this.order)
    this.dropped = 0
    this.fbShift = 0
    this.limitEnv = 0
    this.outGainWas = -1
    this.deskEnv.reset()
    this.deskRail = 1
    this.deskLast = 0
    this.taps.fill(0)
    this.tapPrev.fill(0)
    this.tapPrevR.fill(0)
    this.stems.fill(0)
    this.bands.reset()
    this.seated = false
  }

  process(io: StereoBlock, p: Float32Array, mic?: Float32Array) {
    const { n } = io
    const ctx = this.ctx
    this.blockFaults = 0
    this.routeJacks(p, n)
    const micJacked = (this.jacked & (1 << TAP_MIC)) !== 0

    const micLevel = p[IDX.micLevel]!
    const dry = this.micDry
    let micPeak = 0
    for (let i = 0; i < n; i++) {
      const v = micLevel * (mic?.[i] ?? 0)
      dry[i] = v
      const a = v < 0 ? -v : v
      if (a > micPeak) micPeak = a
    }
    if (!micJacked && micPeak > this.taps[TAP_MIC]!)
      this.taps[TAP_MIC] = micPeak
    const kitHz = ctx.trig.stepHzOr(p[IDX.drumBpm]!)
    this.micLine.process(
      dry,
      this.micLate,
      n,
      p[IDX.micDelay]!,
      p[IDX.micRepeats]!,
      Math.round(p[IDX.micDelaySync]!) === 1 ? 1 / kitHz : 0,
      p[IDX.micFreeze]! >= 0.5,
    )
    const delayOn = Math.round(p[IDX.micDelayOn]!)
    ctx.mic.set(delayOn === DELAY_ON_SECOND ? dry : this.micLate)
    ctx.mic2.set(delayOn === DELAY_ON_FIRST ? dry : this.micLate)

    // Supply droop and the mod lanes are built from last block's buses, then
    // the supplies are handed back to whoever owns them at their stock values.
    for (let i = 0; i < n; i++) {
      ctx.fb[i] = 0.5 * (this.fbRetL[i]! + this.fbRetR[i]!)
      ctx.droop[i] = Math.min(Math.max(1 - ctx.railV[i]!, ctx.sag[i]!), 1)
    }
    // Last block's kit hits become the ones a bridged trigger line can read.
    ctx.trig.swap(n)
    for (const m of this.melodies) m.process(n, p, ctx)
    ctx.mod.build(n, p, ctx)
    const bounce = p[IDX.gndBounce]!
    const modBounce = ctx.mod.read(DEST.gndBounce)
    if (bounce > 0 || modBounce)
      this.ground.process(ctx.out, bounce, modBounce, ctx.gnd, n)
    else ctx.gnd.fill(0, 0, n)
    ctx.railV.fill(1, 0, n)
    ctx.sag.fill(0, 0, n)
    ctx.step.fill(0, 0, n)
    ctx.send.fill(0, 0, n)

    const cluster = p[IDX.faultCluster]!
    this.updateHeat(p, n)
    this.updateRelay(p, n, cluster)

    io.l.fill(0, 0, n)
    io.r.fill(0, 0, n)
    // Whatever pin the return is on now, which the relay may have walked off
    // the one on screen. Every stage that consumes the return reads it here
    // rather than off the param, so they all agree about where it went.
    ctx.fbDest = (Math.round(p[IDX.fbDest]!) + this.fbShift) % 4
    if (ctx.fbDest === 0) {
      for (let i = 0; i < n; i++) {
        io.l[i] = this.fbRetL[i]!
        io.r[i] = this.fbRetR[i]!
      }
    }
    const micMix = micInto(p, ctx, MIC.mix)
    if (micMix) {
      for (let i = 0; i < n; i++) {
        io.l[i]! += micMix[i]!
        io.r[i]! += micMix[i]!
      }
      if (micJacked) {
        this.inserts[TAP_MIC]!.l.set(micMix)
        this.inserts[TAP_MIC]!.r.set(micMix)
      }
    }
    this.film.process(io)

    // Each source's own channel, taken as the difference it made to the sum
    // rather than from inside the stage: every one of them adds into the bus,
    // so the difference is what that machine put there, and no stage has to be
    // taught to meter itself. A source its own `when` skipped added nothing, so
    // it costs nothing to leave out — which on a stock board is most of them.
    //
    // The left channel alone, because a meter is a glance: every source but the
    // noise writes the same sample to both, so the noise reads a hair under
    // what it is really putting on the bus.
    //
    // Copied by hand rather than through subarray: a view is an object, and an
    // object per block is 375 of them a second on the thread that cannot afford
    // a collection.
    //
    // While a stem take is running the same difference is written out sample by
    // sample as well, mono. Every source but the noise puts the identical sample
    // on both channels, so a stereo stem would be the same file twice for all
    // but one of them, at twice the memory. The stem is the mid of the pair;
    // the noise keeps its width in the master.
    //
    // A second walk over the block and a second history buffer, and both of
    // them only when the tape is on: the stem loop is written out beside the
    // meter loop rather than branching inside it, because a branch per sample
    // per source is the shape this file spends its comments avoiding.
    //
    // The carrier bus comes off the same difference: the ring mod can multiply
    // by a machine rather than by its own oscillator, and one source on its own
    // is a thing only this loop has.
    const carFrom = RING_FROM_TAP[Math.round(p[IDX.ringFrom]!)] ?? -1
    let carRan = false
    const crushing = p[IDX.crushMix]! > 0
    const logicFrom =
      crushing && p[IDX.crushLogic]! >= 0.5
        ? (CRUSH_WITH_TAP[Math.round(p[IDX.crushWith]!)] ?? -1)
        : -1
    let logicRan = false
    const needs = this.needs(p)
    const toyRef = (needs & NEEDS_TOY) !== 0
    // A toy with units on it hands the kit and the FM chip its wet line, which
    // is ready only once the sources have run: they hear last block's.
    const toyLate = toyRef && (this.inline & (1 << TOY_TAP)) !== 0
    if (toyRef && !toyLate) ctx.toy.fill(0, 0, n)
    const fmTap = (needs & NEEDS_FM) !== 0
    let fmRan = false
    let cords = 0
    for (const s of this.sources) cords |= s.cords?.(p, ctx) ?? 0
    for (const s of this.bendById) cords |= s?.cords?.(p, ctx) ?? 0
    let cordsRan = 0
    const prev = this.tapPrev
    const cap = this.capturing || this.bands.on
    const prevR = this.tapPrevR
    const stems = this.stems
    for (let i = 0; i < n; i++) prev[i] = io.l[i]!
    if (cap) {
      // Every slice cleared first, so a source that did not run this block —
      // its `when` said no, or the board has fewer than `MAX_SOURCES` — lands on the tape
      // as silence rather than as last block's copy of itself.
      stems.fill(0)
      for (let i = 0; i < n; i++) prevR[i] = io.r[i]!
    }
    this.supplies?.begin(n, p, ctx)
    for (let k = 0; k < this.sources.length; k++) {
      const s = this.sources[k]!
      if (this.sleepers.awake(s, p, ctx)) {
        const vca = k < MAX_SOURCES ? ctx.mod.read(SOURCE_LEVEL_DEST[k]!) : null
        const mute = MUTE_IDX[k] ?? NO_MUTE
        const muteTo = mute === NO_MUTE ? 1 : 1 - p[mute]!
        const muteFrom = mute === NO_MUTE ? 1 : this.muteGain[k]!
        const muting = muteTo < 1 || muteFrom < 1
        const jacked = k < MAX_SOURCES && (this.jacked & (1 << k)) !== 0
        if ((vca || muting || jacked) && !cap)
          for (let i = 0; i < n; i++) prevR[i] = io.r[i]!
        // The bus before this source ran, so what the source put there is what
        // the meter loop leaves behind minus it — a subtract afterwards rather
        // than a branch inside the loop that reads it.
        const carrying = k === carFrom
        if (carrying) for (let i = 0; i < n; i++) ctx.carrier[i] = prev[i]!
        const gating = k === logicFrom
        if (gating) for (let i = 0; i < n; i++) ctx.logic[i] = prev[i]!
        s.process(io, p, ctx)
        if (this.contain(s, io, n)) {
          prev.fill(0, 0, n)
          prevR.fill(0, 0, n)
          this.clearInserts(n)
          if (carrying) ctx.carrier.fill(0, 0, n)
          if (gating) ctx.logic.fill(0, 0, n)
        }
        if (carrying) carRan = true
        if (gating) logicRan = true
        if (cords & (1 << k)) {
          const out = ctx.trig.outs[k]!
          for (let i = 0; i < n; i++) out[i] = io.l[i]! - prev[i]!
          cordsRan |= 1 << k
        }
        if (vca) {
          for (let i = 0; i < n; i++) {
            const g = Math.min(Math.max(1 + vca[i]!, 0), 2)
            io.l[i] = prev[i]! + (io.l[i]! - prev[i]!) * g
            io.r[i] = prevR[i]! + (io.r[i]! - prevR[i]!) * g
          }
        }
        if (muting) {
          const step = (muteTo - muteFrom) / n
          for (let i = 0; i < n; i++) {
            const g = muteFrom + step * (i + 1)
            io.l[i] = prev[i]! + (io.l[i]! - prev[i]!) * g
            io.r[i] = prevR[i]! + (io.r[i]! - prevR[i]!) * g
          }
          this.muteGain[k] = muteTo
        }
        if (jacked) {
          const ins = this.inserts[k]!
          for (let i = 0; i < n; i++) {
            ins.l[i] = io.l[i]! - prev[i]!
            ins.r[i] = io.r[i]! - prevR[i]!
          }
        }
        if (toyRef && !toyLate && k === TOY_TAP)
          for (let i = 0; i < n; i++) ctx.toy[i] = io.l[i]! - prev[i]!
        if (fmTap && k === FM_TAP) {
          for (let i = 0; i < n; i++) ctx.fm[i] = io.l[i]! - prev[i]!
          fmRan = true
        }
        let peak = 0
        if (cap && k < MAX_SOURCES) {
          const base = k * BLOCK
          for (let i = 0; i < n; i++) {
            const l = io.l[i]!
            const r = io.r[i]!
            const d = l - prev[i]!
            const a = d < 0 ? -d : d
            if (a > peak) peak = a
            stems[base + i] = 0.5 * (d + (r - prevR[i]!))
            prev[i] = l
            prevR[i] = r
          }
        } else {
          for (let i = 0; i < n; i++) {
            const l = io.l[i]!
            const d = l - prev[i]!
            const a = d < 0 ? -d : d
            if (a > peak) peak = a
            prev[i] = l
          }
        }
        if (carrying) {
          for (let i = 0; i < n; i++)
            ctx.carrier[i] = prev[i]! - ctx.carrier[i]!
        }
        if (gating) {
          for (let i = 0; i < n; i++) ctx.logic[i] = prev[i]! - ctx.logic[i]!
        }
        // A source past `MAX_SOURCES` would still sound, but its meter would
        // land on the mic's; a test holds the two numbers together.
        if (!jacked && k < MAX_SOURCES && peak > this.taps[k]!)
          this.taps[k] = peak
      }
    }
    // A machine whose own `when` said no put nothing on the bus, so the carrier
    // is silence rather than last block's copy of it.
    if (carFrom >= 0 && !carRan) ctx.carrier.fill(0, 0, n)
    if (logicFrom >= 0 && !logicRan) ctx.logic.fill(0, 0, n)
    if (fmTap && !fmRan) ctx.fm.fill(0, 0, n)
    for (let k = 0; k < ctx.trig.outs.length; k++)
      if (cords & ~cordsRan & (1 << k)) ctx.trig.outs[k]!.fill(0, 0, n)
    if (this.jacked) {
      const feeds = this.feeds
      feeds.fill(0)
      if (carFrom >= 0) feeds[carFrom]! |= FEEDS_CARRIER
      if (logicFrom >= 0) feeds[logicFrom]! |= FEEDS_LOGIC
      if (toyRef) feeds[TOY_TAP]! |= FEEDS_TOY
      if (fmTap) feeds[FM_TAP]! |= FEEDS_FM
      this.runInserts(io, p, n, cap)
      if (this.bundled) this.runBundles(io, p, n)
    }
    if (this.bands.on) {
      for (let k = 0; k < MAX_SOURCES; k++)
        this.bands.feed(k, stems, k * BLOCK, n)
      this.bands.feed(TAP_MIC, micJacked ? this.micWet : dry, 0, n)
      this.bands.pass(n)
    }

    // The summing amp the sources meet in. Every desk has one and it is
    // never a wire: at unity it is skipped outright, because a soft clipper
    // asked to pass a bus that already peaks at 0.6 is a decibel of squash
    // nobody dialled in. Wound up it is the one saturation upstream of the
    // bends, so the whole board is driven into them together instead of each
    // stage being driven on its own — and the feedback return lands here, so
    // a howl saturates in the amp it is coming back through.
    const driveDb = p[IDX.mixDrive]!
    const driveFrom = Number.isNaN(this.driveDbWas) ? driveDb : this.driveDbWas
    this.driveDbWas = driveDb
    let busPeak = 0
    if (driveFrom !== driveDb) {
      const dbStep = (driveDb - driveFrom) / n
      for (let i = 0; i < n; i++) {
        const g = Math.pow(10, (driveFrom + dbStep * (i + 1)) / 20)
        const makeup = softclip(BUS_REF) / softclip(BUS_REF * g)
        const l = softclip(io.l[i]! * g) * makeup
        const r = softclip(io.r[i]! * g) * makeup
        io.l[i] = l
        io.r[i] = r
        const a = Math.max(l < 0 ? -l : l, r < 0 ? -r : r)
        if (a > busPeak) busPeak = a
      }
    } else if (driveDb === 0) {
      for (let i = 0; i < n; i++) {
        const l = io.l[i]!
        const r = io.r[i]!
        const a = Math.max(l < 0 ? -l : l, r < 0 ? -r : r)
        if (a > busPeak) busPeak = a
      }
    } else {
      const g = Math.pow(10, driveDb / 20)
      // What the amp took off a bus already sitting at the reference, given
      // back — so a bus that loud comes out that loud wherever the knob is, and
      // what the travel buys is density rather than level. The crest factor
      // still falls from nearly three to just over one.
      //
      // Half the gain back was the rule before, and half of a fixed ceiling is
      // still a fixed ceiling: the amp's own maximum fell a decibel for every
      // two on the knob, twelve of them by the top. So the knob peaked at +6
      // and was a fader above it, and since this is the one saturation upstream
      // of the bends — and where the feedback return lands — a board wound up
      // to slam them arrived twelve dB down instead, which is the opposite of
      // what a hand on a drive knob is asking for.
      const makeup = softclip(BUS_REF) / softclip(BUS_REF * g)
      for (let i = 0; i < n; i++) {
        const l = softclip(io.l[i]! * g) * makeup
        const r = softclip(io.r[i]! * g) * makeup
        io.l[i] = l
        io.r[i] = r
        const a = Math.max(l < 0 ? -l : l, r < 0 ? -r : r)
        if (a > busPeak) busPeak = a
      }
    }
    if (busPeak > this.taps[TAP_BUS]!) this.taps[TAP_BUS] = busPeak

    const tapeAt = Math.round(p[IDX.tapeAt]!)
    if (tapeAt === TAPE_AT_BENDS) this.runTape(io, p)
    this.runBends(io, p, n, cluster)
    if (tapeAt === TAPE_AT_PEDALS) this.runTape(io, p)

    for (const i of pedalOrderAt(p[IDX.pedalOrder]!))
      if (this.pedalAt[i] === ON_MASTER) this.runPedal(i, io, p, n)
    for (const s of this.post) {
      if (s === this.tape && tapeAt !== TAPE_AT_END) continue
      if (this.sleepers.awake(s, p, ctx)) {
        s.process(io, p, ctx)
        this.contain(s, io, n)
      }
    }

    this.tail(io, p, n)
    this.film.print(io, p)
    this.computeFeedback(io, p)
    this.duck = this.limit(io, n)
    this.sleepers.settle(p)

    const leaked =
      !Number.isFinite(io.l[0]!) ||
      !Number.isFinite(io.l[n - 1]!) ||
      !Number.isFinite(io.r[0]!) ||
      !Number.isFinite(this.fbRetL[0]!)
    if (leaked) this.fault('chain')
    if (leaked || this.blockFaults > 1) {
      this.panic()
      io.l.fill(0, 0, n)
      io.r.fill(0, 0, n)
    }
  }

  private needs(p: Float32Array) {
    let needs = 0
    for (const s of this.sources) needs |= s.needs?.(p, this.ctx) ?? 0
    for (const s of this.bendById) needs |= s?.needs?.(p, this.ctx) ?? 0
    for (const s of this.pedals) needs |= s.needs?.(p, this.ctx) ?? 0
    for (const s of this.post) needs |= s.needs?.(p, this.ctx) ?? 0
    return needs
  }

  private heard(u: number, io: StereoBlock, n: number) {
    let peak = 0
    for (let k = 0; k < n; k++) {
      const d = io.l[k]! - this.unitIn[k]!
      const a = d < 0 ? -d : d
      if (a > peak) peak = a
    }
    if (peak > this.returns[u]!) this.returns[u] = peak
  }

  private runPedal(i: number, io: StereoBlock, p: Float32Array, n: number) {
    const s = this.pedals[i]
    if (s) {
      const to = 1 - p[BYPASS_IDX[i]!]!
      if (this.sleepers.awake(s, p, this.ctx)) {
        this.unitIn.set(io.l)
        this.faded(
          s,
          io,
          p,
          n,
          this.bypassGain[i]! * this.pedalSeatFrom[i]!,
          to * this.pedalSeat[i]!,
        )
        this.heard(this.bendAt.length + i, io, n)
      }
      this.bypassGain[i] = to
    }
  }

  private runBend(id: number, io: StereoBlock, p: Float32Array, n: number) {
    const s = this.bendById[id]
    if (s && this.sleepers.awake(s, p, this.ctx)) {
      this.unitIn.set(io.l)
      this.faded(
        s,
        io,
        p,
        n,
        this.bendGain[id - 1]! * this.bendSeatFrom[id - 1]!,
        (1 - p[BEND_BYPASS_IDX[id - 1]!]!) * this.bendSeat[id - 1]!,
      )
      this.heard(id - 1, io, n)
    }
  }

  private reseat(
    at: Int8Array,
    seat: Float32Array,
    from: Float32Array,
    i: number,
    u: number,
    want: number,
    seated: boolean,
  ) {
    const was = seated ? seat[i]! : 0
    const cur = this.unitLines[u]!
    const crossing =
      seated &&
      was === 1 &&
      cur !== 0 &&
      want !== 0 &&
      want !== cur &&
      (cur & want) !== 0
    const moving = !crossing && want !== cur && was === 0
    const lines = crossing || moving ? want : cur
    const leaving = crossing ? cur : 0
    this.unitLines[u] = lines
    this.unitWas[u] = leaving
    at[i] = seatOf(lines, leaving)
    from[i] = seated ? was : 1
    seat[i] = want === lines ? 1 : 0
    return moving && seated
  }

  private routeJacks(p: Float32Array, n: number) {
    let jacked = 0
    let lines = 0
    const { seated } = this
    const bends = BEND_LINES_IDX.length
    for (let i = 0; i < bends; i++) {
      const want = tapMaskOf(p[BEND_LINES_IDX[i]!]!)
      if (
        this.reseat(
          this.bendAt,
          this.bendSeat,
          this.bendSeatFrom,
          i,
          i,
          want,
          seated,
        )
      )
        this.bendById[i + 1]?.panic()
      const t = this.bendAt[i]!
      if (t >= 0) jacked |= 1 << t
      else if (t === BUNDLED) lines |= this.unitLines[i]! | this.unitWas[i]!
    }
    for (let i = 0; i < PEDAL_LINES_IDX.length; i++) {
      const u = bends + i
      const want = tapMaskOf(p[PEDAL_LINES_IDX[i]!]!)
      if (
        this.reseat(
          this.pedalAt,
          this.pedalSeat,
          this.pedalSeatFrom,
          i,
          u,
          want,
          seated,
        )
      )
        this.pedals[i]?.panic()
      const t = this.pedalAt[i]!
      if (t >= 0) jacked |= 1 << t
      else if (t === BUNDLED) lines |= this.unitLines[u]! | this.unitWas[u]!
    }
    this.seated = true
    let ducked = 0
    for (let k = 0; k < DUCK_IDX.length; k++)
      if (this.vactrols[k]!.live(p[DUCK_IDX[k]!]!)) ducked |= 1 << k
    this.ducked = ducked
    this.inline = jacked | ducked
    this.bundled = lines !== 0
    this.jacked = jacked | ducked | lines
    this.clearInserts(n)
  }

  private clearInserts(n: number) {
    for (let t = 0; t < this.inserts.length; t++) {
      if (this.jacked & (1 << t)) {
        const ins = this.inserts[t]!
        ins.n = n
        ins.l.fill(0, 0, n)
        ins.r.fill(0, 0, n)
      }
    }
  }

  // Each machine's line through the units cabled onto it, before the summing
  // amp: the dry line comes off the bus and the wet one goes back on. They run
  // in the racks' order — the bends as the sockets walk them, then any patched
  // bend no socket holds, then the pedals — and the meter, the stem and the
  // buses another stage reads off that machine all carry the wet line. A unit
  // on the machine it reads a bus off hears the dry one, since the wet line is
  // its own output. The lines that feed a bus run first, so a unit on another
  // machine hears them wet.
  private runInserts(
    io: StereoBlock,
    p: Float32Array,
    n: number,
    cap: boolean,
  ) {
    for (let t = 0; t < this.inserts.length; t++)
      if (this.feeds[t]) this.runInsert(t, io, p, n, cap)
    for (let t = 0; t < this.inserts.length; t++)
      if (!this.feeds[t]) this.runInsert(t, io, p, n, cap)
  }

  private runInsert(
    t: number,
    io: StereoBlock,
    p: Float32Array,
    n: number,
    cap: boolean,
  ) {
    if (this.jacked & (1 << t)) {
      const ins = this.inserts[t]!
      let peak = 0
      if (this.inline & (1 << t)) {
        const feeds = this.feeds[t]!
        for (let i = 0; i < n; i++) {
          io.l[i]! -= ins.l[i]!
          io.r[i]! -= ins.r[i]!
        }
        if (feeds) this.carry(feeds, ins.l, n)
        let seen = 0
        for (let k = 0; k < SLOT_IDX.length; k++) {
          const id = Math.round(p[SLOT_IDX[this.order[k]!]!]!)
          if (id > 0 && !(seen & (1 << id))) {
            seen |= 1 << id
            if (this.bendAt[id - 1] === t) this.runBend(id, ins, p, n)
          }
        }
        for (let id = 1; id <= this.bendAt.length; id++)
          if (!(seen & (1 << id)) && this.bendAt[id - 1] === t)
            this.runBend(id, ins, p, n)
        for (const i of pedalOrderAt(p[IDX.pedalOrder]!))
          if (this.pedalAt[i] === t) this.runPedal(i, ins, p, n)
        if (this.ducked & (1 << t)) this.duckLine(t, ins, p)
        if (feeds) this.carry(feeds, ins.l, n)
        for (let i = 0; i < n; i++) {
          const l = ins.l[i]!
          io.l[i]! += l
          io.r[i]! += ins.r[i]!
          const a = l < 0 ? -l : l
          if (a > peak) peak = a
        }
      } else {
        for (let i = 0; i < n; i++) {
          const l = ins.l[i]!
          const a = l < 0 ? -l : l
          if (a > peak) peak = a
        }
      }
      if (peak > this.taps[t]!) this.taps[t] = peak
      if (t === TAP_MIC) {
        for (let i = 0; i < n; i++)
          this.micWet[i] = 0.5 * (ins.l[i]! + ins.r[i]!)
      } else if (cap) {
        const base = t * BLOCK
        for (let i = 0; i < n; i++)
          this.stems[base + i] = 0.5 * (ins.l[i]! + ins.r[i]!)
      }
    }
  }

  private rankUnits(p: Float32Array) {
    const rank = this.unitRank
    let r = 0
    let seen = 0
    for (let k = 0; k < SLOT_IDX.length; k++) {
      const id = Math.round(p[SLOT_IDX[this.order[k]!]!]!)
      if (id > 0 && !(seen & (1 << id))) {
        seen |= 1 << id
        rank[id - 1] = r++
      }
    }
    for (let id = 1; id <= this.bendAt.length; id++)
      if (!(seen & (1 << id))) rank[id - 1] = r++
    for (const i of pedalOrderAt(p[IDX.pedalOrder]!))
      rank[this.bendAt.length + i] = r++
  }

  private bundleKey(b: number) {
    return (
      popcount(this.bundleTo[b]! | this.bundleFrom[b]!) * MAX_BUNDLES +
      this.bundleRank[b]!
    )
  }

  private gatherBundles() {
    const bends = this.bendAt.length
    let count = 0
    for (let u = 0; u < MAX_BUNDLES; u++) {
      const at = u < bends ? this.bendAt[u] : this.pedalAt[u - bends]
      if (at === BUNDLED) {
        const to = this.unitLines[u]!
        const was = this.unitWas[u]!
        const rank = this.unitRank[u]!
        let b = -1
        if (was === 0)
          for (let k = 0; k < count && b < 0; k++)
            if (this.bundleUnit[k] === -1 && this.bundleTo[k] === to) b = k
        if (b >= 0) {
          if (rank < this.bundleRank[b]!) this.bundleRank[b] = rank
        } else {
          this.bundleTo[count] = to
          this.bundleFrom[count] = was === 0 ? to : was
          this.bundleUnit[count] = was === 0 ? -1 : u
          this.bundleRank[count] = rank
          count++
        }
      }
    }
    const order = this.bundleOrder
    for (let k = 0; k < count; k++) {
      const key = this.bundleKey(k)
      let j = k
      while (j > 0 && this.bundleKey(order[j - 1]!) > key) {
        order[j] = order[j - 1]!
        j--
      }
      order[j] = k
    }
    return count
  }

  private feedBundle(
    work: StereoBlock,
    l: Float32Array,
    r: Float32Array,
    base: number,
    inFrom: boolean,
    inTo: boolean,
    n: number,
  ) {
    if (inFrom && inTo) {
      for (let i = 0; i < n; i++) {
        work.l[i]! += l[base + i]!
        work.r[i]! += r[base + i]!
      }
    } else if (inFrom || inTo) {
      for (let i = 0; i < n; i++) {
        const g = (i + 1) / n
        const w = inTo ? g : 1 - g
        work.l[i]! += w * l[base + i]!
        work.r[i]! += w * r[base + i]!
      }
    }
  }

  private inBundle(u: number, b: number) {
    const own = this.bundleUnit[b]!
    return own >= 0
      ? own === u
      : this.unitWas[u] === 0 && this.unitLines[u] === this.bundleTo[b]
  }

  private runBundles(io: StereoBlock, p: Float32Array, n: number) {
    this.rankUnits(p)
    const count = this.gatherBundles()
    const work = this.bundleIo
    const bends = this.bendAt.length
    work.n = n
    for (let ob = 0; ob < count; ob++) {
      const b = this.bundleOrder[ob]!
      const to = this.bundleTo[b]!
      const from = this.bundleFrom[b]!
      const mask = to | from
      work.l.fill(0, 0, n)
      work.r.fill(0, 0, n)
      for (let t = 0; t < this.inserts.length; t++)
        if (mask & (1 << t)) {
          const ins = this.inserts[t]!
          this.feedBundle(
            work,
            ins.l,
            ins.r,
            0,
            (from & (1 << t)) !== 0,
            (to & (1 << t)) !== 0,
            n,
          )
        }
      for (let oc = 0; oc < ob; oc++) {
        const c = this.bundleOrder[oc]!
        const inner = this.bundleTo[c]! | this.bundleFrom[c]!
        this.feedBundle(
          work,
          this.bundleRetL,
          this.bundleRetR,
          c * BLOCK,
          within(inner, from),
          within(inner, to),
          n,
        )
      }
      this.bundleInL.set(work.l)
      this.bundleInR.set(work.r)
      let seen = 0
      for (let k = 0; k < SLOT_IDX.length; k++) {
        const id = Math.round(p[SLOT_IDX[this.order[k]!]!]!)
        if (id > 0 && !(seen & (1 << id))) {
          seen |= 1 << id
          if (this.bendAt[id - 1] === BUNDLED && this.inBundle(id - 1, b))
            this.runBend(id, work, p, n)
        }
      }
      for (let id = 1; id <= bends; id++)
        if (
          !(seen & (1 << id)) &&
          this.bendAt[id - 1] === BUNDLED &&
          this.inBundle(id - 1, b)
        )
          this.runBend(id, work, p, n)
      for (const i of pedalOrderAt(p[IDX.pedalOrder]!))
        if (this.pedalAt[i] === BUNDLED && this.inBundle(bends + i, b))
          this.runPedal(i, work, p, n)
      const base = b * BLOCK
      for (let i = 0; i < n; i++) {
        const l = work.l[i]! - this.bundleInL[i]!
        const r = work.r[i]! - this.bundleInR[i]!
        this.bundleRetL[base + i] = l
        this.bundleRetR[base + i] = r
        io.l[i]! += l
        io.r[i]! += r
      }
    }
  }

  // The channel's vactrol, lit off the kit's trigger line as this block struck
  // it: the kit has run by now, so a duck lands on the sample the hit does.
  private duckLine(t: number, line: StereoBlock, p: Float32Array) {
    const { trig } = this.ctx
    const dark = this.vactrols[t]!.run(
      line,
      p[DUCK_IDX[t]!]!,
      trig.bitsNow,
      trig.gainNow,
      voiceMask(Math.round(p[IDX.duckKey]!)),
      p[IDX.duckRelease]!,
    )
    if (dark > this.ldr[t]!) this.ldr[t] = dark
  }

  private carry(feeds: number, line: Float32Array, n: number) {
    const ctx = this.ctx
    if (feeds & FEEDS_CARRIER)
      for (let i = 0; i < n; i++) ctx.carrier[i] = line[i]!
    if (feeds & FEEDS_LOGIC) for (let i = 0; i < n; i++) ctx.logic[i] = line[i]!
    if (feeds & FEEDS_TOY) for (let i = 0; i < n; i++) ctx.toy[i] = line[i]!
    if (feeds & FEEDS_FM) for (let i = 0; i < n; i++) ctx.fm[i] = line[i]!
  }

  private faded(
    s: Stage,
    io: StereoBlock,
    p: Float32Array,
    n: number,
    from: number,
    to: number,
  ) {
    if (to === 1 && from === 1) {
      s.process(io, p, this.ctx)
      this.contain(s, io, n)
    } else {
      for (let k = 0; k < n; k++) {
        this.dryL[k] = io.l[k]!
        this.dryR[k] = io.r[k]!
      }
      s.process(io, p, this.ctx)
      this.contain(s, io, n)
      const step = (to - from) / n
      for (let k = 0; k < n; k++) {
        const g = from + step * (k + 1)
        io.l[k] = this.dryL[k]! + (io.l[k]! - this.dryL[k]!) * g
        io.r[k] = this.dryR[k]! + (io.r[k]! - this.dryR[k]!) * g
      }
    }
  }

  private contain(s: Stage, io: StereoBlock, n: number) {
    const { l, r } = io
    let sum = 0
    for (let i = 0; i < n; i++) sum += l[i]! + r[i]!
    const poisoned = !Number.isFinite(sum)
    if (poisoned) {
      l.fill(0, 0, n)
      r.fill(0, 0, n)
    }
    const busPoisoned = s.writes !== undefined && this.poisonedBus(s.writes, n)
    if (poisoned || busPoisoned) {
      s.panic()
      this.fault(s.label)
    }
    return poisoned
  }

  private poisonedBus(writes: readonly WrittenBus[], n: number) {
    let poisoned = false
    for (let k = 0; k < writes.length; k++) {
      const bus = this.ctx[writes[k]!]
      let sum = 0
      for (let i = 0; i < n; i++) sum += bus[i]!
      if (!Number.isFinite(sum)) {
        bus.fill(0, 0, n)
        poisoned = true
      }
    }
    return poisoned
  }

  private fault(stage: string) {
    this.faults++
    this.faultStage = stage
    this.blockFaults++
  }

  private runTape(io: StereoBlock, p: Float32Array) {
    const t = this.tape
    if (t && this.sleepers.awake(t, p, this.ctx)) {
      t.process(io, p, this.ctx)
      this.contain(t, io, io.n)
    }
  }

  // The safety tail, in a method of its own so V8 compiles the loop apart from
  // process() and inlines the dc blockers, the clipper and the followers.
  private tail(io: StereoBlock, p: Float32Array, n: number) {
    const ctx = this.ctx
    const gainTo = Math.pow(10, p[IDX.outGain]! / 20)
    const gainFrom = this.outGainWas < 0 ? gainTo : this.outGainWas
    const gainStep = (gainTo - gainFrom) / n
    this.outGainWas = gainTo
    const dcCoef = 1 - (2 * Math.PI * 10) / this.sr
    const envA = coef(0.005, this.sr)
    const envR = coef(0.08, this.sr)
    const hfCoef = lpCoef(2000, this.sr)
    const brightA = coef(0.008, this.sr)
    const brightR = coef(0.05, this.sr)
    for (let i = 0; i < n; i++) {
      const gain = gainFrom + gainStep * (i + 1)
      const l = softclip(this.dcL.process(io.l[i]! * gain, dcCoef))
      const r = softclip(this.dcR.process(io.r[i]! * gain, dcCoef))
      io.l[i] = l
      io.r[i] = r
      ctx.env[i] = this.outEnv.process(
        Math.max(Math.abs(l), Math.abs(r)),
        envA,
        envR,
      )
      // For next block, so a record head somewhere back up the path can lay
      // down what the board put out down here.
      ctx.out[i] = 0.5 * (l + r)
      // The brightness bus, for next block: how much of what is going round is
      // top end. A loop feeding on itself climbs; a loop choking on its own
      // supply falls.
      const mono = 0.5 * (l + r)
      const lp = this.brightLp.process(mono, hfCoef)
      const hf = this.hfEnv.process(mono - lp, brightA, brightR)
      const all = this.allEnv.process(mono, brightA, brightR)
      ctx.bright[i] =
        all > 1e-4
          ? Math.min(Math.max((hf / all - BRIGHT_REF) * 2.5, -1), 1)
          : 0
    }
  }

  private limit(io: StereoBlock, n: number): number {
    const rel = Math.exp(-1 / (0.1 * this.sr))
    let held = 0
    for (let i = 0; i < n; i++) {
      const peak = Math.max(Math.abs(io.l[i]!), Math.abs(io.r[i]!))
      this.limitEnv = flushDenormal(Math.max(peak, this.limitEnv * rel))
      const g = this.limitEnv > LIMIT_CEIL ? LIMIT_CEIL / this.limitEnv : 1
      held += 1 - g
      io.l[i]! *= g
      io.r[i]! *= g
    }
    return held / n
  }

  // Everything the board is being made to dissipate, on one scale. Signal is
  // most of it; a starved rail, a strained supply and a wound-up pedal are the
  // rest, because a circuit fighting its own bias runs hot with nothing coming
  // out of it.
  private updateHeat(p: Float32Array, n: number) {
    let sum = 0
    for (let i = 0; i < n; i++) sum += this.ctx.env[i]!
    const strain =
      1.1 * (sum / n) +
      0.3 * p[IDX.chipStarve]! +
      0.25 * p[IDX.brownAmt]! +
      0.2 * Math.min(p[IDX.fbAmt]!, 1) +
      0.15 * (p[IDX.stompDrive]! / 40) +
      0.1 * p[IDX.chipBattery]!
    this.thermal.tick(strain, n)
    this.ctx.heat = p[IDX.heatAmt]! * this.thermal.value
  }

  // The board re-soldering itself. Two slots swap, or the feedback return walks
  // to the next pin — the settings don't move, the topology does.
  private updateRelay(p: Float32Array, n: number, cluster: number) {
    const rate = p[IDX.relayRate]!
    this.relayBurst.coolFor(n)
    if (rate <= 0) return
    const perBlock = ((0.02 + rate * 1.2) * n) / this.sr
    if (!this.relayBurst.roll(perBlock, cluster, this.rng, n)) return
    if (this.rng() < 0.7) {
      const a = Math.floor(this.rng() * this.order.length)
      const b = Math.floor(this.rng() * this.order.length)
      const swap = this.order[a]!
      this.order[a] = this.order[b]!
      this.order[b] = swap
    } else {
      this.fbShift = (this.fbShift + 1 + Math.floor(this.rng() * 3)) % 4
    }
  }

  // The bend slots, in whatever order the board is wired in this block, each
  // through the joint of the position it is sitting in. A slot whose joint has
  // opened is not in the path at all: no fade, and a click at each end of the
  // gap, which is what a contact breaking under signal actually does.
  //
  // The joint belongs to the position rather than to the bend, because it is
  // the socket that is badly soldered — the relay re-seats which bend sits in
  // which socket and the dry joint stays where it was.
  private runBends(
    io: StereoBlock,
    p: Float32Array,
    n: number,
    cluster: number,
  ) {
    const chatter = p[IDX.jointChatter]!
    const slots = this.slots
    for (let i = 0; i < SLOT_IDX.length; i++) slots[i] = p[SLOT_IDX[i]!]!
    let seen = 0
    let dropped = 0
    for (let k = 0; k < SLOT_IDX.length; k++) {
      this.walk[k] = this.order[k]!
      const id = Math.round(slots[this.order[k]!]!)
      const first = id > 0 && !(seen & (1 << id))
      if (id > 0) seen |= 1 << id
      const joint = this.joints[k]!
      const s =
        first && this.bendAt[id - 1] === ON_MASTER
          ? this.bendById[id]
          : undefined
      // A position with nothing soldered into it has no joint to break, so its
      // joint comes back at rest. Leaving it standing would freeze it mid-break
      // instead: a socket emptied while its contact was open used to hold that
      // break — and the excitement behind it — until something was patched back
      // in, which then arrived already gone.
      if (!s) {
        joint.reset()
        continue
      }
      const passing = joint.pass(chatter, cluster, n)
      if (joint.moved) {
        const click = Math.min(this.ctx.env[0]! * 1.5, 0.5)
        io.l[0]! += click
        io.r[0]! += click
      }
      if (!passing) {
        dropped |= 1 << k
        this.sleepers.hold(s)
        continue
      }
      this.runBend(id, io, p, n)
    }
    for (let i = 0; i < BEND_BYPASS_IDX.length; i++)
      this.bendGain[i] = 1 - p[BEND_BYPASS_IDX[i]!]!
    this.dropped = dropped
  }

  // The no-input desk. Each strip takes a send off the post-softclip tap, tilts
  // it, recirculates it through its own delay and its own amplifier, and drops
  // the return on the bus for next block. The delay is where kHz mixer squeal
  // lives; the block-rate loop round the whole board is far too slow for it.
  //
  // What makes three strips more than three times one is Cross. At rest each
  // recirculates itself, which is the single loop this was for years. Wound up,
  // each one recirculates its *neighbour* instead, and three delays passing a
  // saturated signal round a ring is a system with no fixed point to find: it
  // climbs into one mode, sits there, and falls out of it into another without
  // anything being touched. The strips have to read before any of them writes,
  // or the ring is really a chain and the last one is hearing the future.
  private computeFeedback(io: StereoBlock, p: Float32Array) {
    const { n } = io
    const base = p[IDX.fbAmt]!
    const modAmt = this.ctx.mod.read(DEST.fbAmt)
    const modMs = this.ctx.mod.read(DEST.fbMs)
    const loops = this.loops
    // A wire on the amount can bring the first strip up from a fader that is
    // all the way down, so the desk is running whenever anything could open it.
    loops[0]!.open(
      base,
      p[IDX.fbDelayMs]!,
      p[IDX.fbTone]!,
      this.sr,
      modAmt !== null,
    )
    loops[1]!.open(p[IDX.fb2Amt]!, p[IDX.fb2Ms]!, p[IDX.fb2Tone]!, this.sr)
    loops[2]!.open(p[IDX.fb3Amt]!, p[IDX.fb3Ms]!, p[IDX.fb3Tone]!, this.sr)
    const baseDelay = loops[0]!.delay

    let live = 0
    for (const lp of loops) if (lp.on) live++
    if (live === 0) {
      this.fbRetL.fill(0)
      this.fbRetR.fill(0)
      return
    }

    // Which strip each one is patched across to. A send into a channel whose
    // fader is down is a loop that is simply cut, so Cross skips the strips that
    // aren't there and lands on the next one that is — and with only one strip
    // up it comes back to itself, because there is nothing to cross to.
    const cross = p[IDX.fbCross]!
    for (let k = 0; k < N_LOOPS; k++) {
      let j = k
      for (let hop = 1; hop <= N_LOOPS; hop++) {
        const cand = (k + hop) % N_LOOPS
        if (loops[cand]!.on) {
          j = cand
          break
        }
      }
      const lp = loops[k]!
      lp.other = loops[j]!
      lp.cross = cross
      lp.near = 1 - cross
    }
    const sag = p[IDX.fbSag]!
    // Current goes the instant it is asked for; it comes back through whatever
    // is feeding the reservoir. Held at one rate both ways the rail found a
    // level and sat on it, which is a compressor on the desk. Dumping in
    // milliseconds and refilling over a third of a second is not a level at
    // all: the loop screams, takes the supply out from under itself, dies, and
    // has to wait to be able to do it again.
    const railFall = coef(0.008, this.sr)
    const railRise = coef(0.35, this.sr)
    const deskA = coef(0.004, this.sr)
    const deskR = coef(0.12, this.sr)
    const amp = ampVoicing(
      p[IDX.fbRails]!,
      p[IDX.fbAsym]!,
      p[IDX.fbSlew]!,
      p[IDX.fbBlock]!,
      this.sr,
      this.fbVoicing,
    )

    for (let i = 0; i < n; i++) {
      if (modAmt) {
        loops[0]!.setAmt(Math.min(Math.max(base + modAmt[i]! * 1.5, 0), 1.5))
      }
      if (modMs)
        loops[0]!.delay = Math.max(baseDelay * octaves(2 * modMs[i]!), 1)
      // What the amps are drawing, and what is left of the rail to draw it
      // from. Read off what the desk itself put out last sample rather than off
      // the bus: the bus is everything, and what loads this supply is these
      // three amplifiers. The draw saturates rather than clipping, so a desk
      // being played hard keeps answering how hard rather than pinning on the
      // floor.
      amp.rail = 1
      if (sag > 0) {
        const draw = this.deskEnv.process(this.deskLast, deskA, deskR) * 3
        const want =
          1 - sag * Math.min(Math.max(draw / (1 + draw), this.ctx.droop[i]!), 1)
        this.deskRail = flushDenormal(
          this.deskRail +
            (want < this.deskRail ? railFall : railRise) *
              (want - this.deskRail),
        )
        amp.rail = Math.max(this.deskRail, 0.05)
      }
      for (const lp of loops) if (lp.on) lp.read()
      let sumL = 0
      let sumR = 0
      for (let k = 0; k < N_LOOPS; k++) {
        const lp = loops[k]!
        if (!lp.on) continue
        lp.run(io, i, amp)
        sumL += lp.wL
        sumR += lp.wR
      }
      this.deskLast = 0.5 * (sumL + sumR)
      this.fbRetL[i] = sumL
      this.fbRetR[i] = sumR
    }
  }
}
