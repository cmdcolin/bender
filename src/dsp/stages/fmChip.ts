import { ACCENT_GAIN } from '../../drums.ts'
import { IDX } from '../../engine/params.ts'
import { MACHINES } from '../../machines.ts'
import { snap } from '../../scale.ts'
import { Bus, FAULT_NAMES, Strobe } from '../bus.ts'
import { MIC, micInto } from '../micJacks.ts'
import { DEST, hop } from '../modbus.ts'
import {
  GLINT_REGS,
  NEEDS_TOY,
  type Ctx,
  type Stage,
  type StereoBlock,
} from '../stage.ts'
import { SupplyTap, type Supplies } from '../supplies.ts'
import { KEY_BIAS, N_DRUM_VOICES, SEQ_TO_FM, voiceMask } from '../trigbus.ts'
import { clamp01 } from '../util/clamp.ts'
import { A3_HZ, octaves } from '../util/pitch.ts'
import { mulberry32 } from '../util/rng.ts'
import { flushDenormal, softclip } from '../util/softclip.ts'
import { WaveRam } from '../waveRam.ts'
import {
  blockOf,
  type Cpu,
  EFFECT_CH,
  EFFECTS,
  FNUM_FULL,
  FNUM_HZ,
  fnumOf,
  loadEffect,
  stopEffect,
} from './fmEffects.ts'
import {
  AM,
  attackSecs,
  BASS_BLOCK,
  BASS_FNUM,
  CAR_HALF,
  fallSecs,
  KEY_ON,
  KIT,
  kslGain,
  KSL_SHIFT,
  MOD_HALF,
  MULT,
  PATCH_ADDR_LINES,
  PATCH_BYTE_BITS,
  PATCH_BYTES,
  PATCH_DATA_LINES,
  PHASE_BITS,
  CARRY_LINES,
  SIGN_DIVIDERS,
  SIGN_TAPS,
  LATCH_CLOCKS,
  REG,
  RHY,
  ROM_PATCH_BYTES,
  scaledRate,
  TEST,
  TOM_BLOCK,
  TOM_FNUM,
  VIB,
} from './fmVoices.ts'
import { WIRE_REBOOT, WIRE_STUCK, WIRE_TOY } from './toySfx.ts'

// The other chip on the board: two operators a voice, four voices, and a
// register file the CPU writes over a bus.
//
// The register file is the point. Nothing here is played — it is *configured*,
// one byte at a time, by a processor that decides what the sound is and then
// tells the chip. Every note is a handful of writes: the patch, the frequency,
// the key going down, and later the key coming up. Cut or short a wire
// carrying those writes and the chip does not malfunction. It receives a byte
// with one bit wrong and executes it perfectly, and it goes on executing it,
// because a register holds what it was last told until something tells it
// otherwise. That persistence is what nothing else on this board does: a bent
// supply is a sound that lasts as long as your hand is on the knob, and a bent
// data line is a sound that lasts until the CPU happens to write that register
// again — which might be the next note, or might be never.
//
// It is why the key-off write is the famous one. Miss it and the note does not
// glitch; it simply never ends.

const N_CH = 4
const DATA_WIDTH = 8
const ADDR_WIDTH = 6
const N_REGS = GLINT_REGS

// Where the percussion bank starts. Set the mode bit and everything from here
// up stops belonging to the keyboard: the bass drum on the first of them, and
// the snare and the hi-hat sharing the two operator slots of the next. The
// board as built starts it at the third channel, which keeps three drums and
// two voices. At full width it starts at the second and the die's last channel
// takes the tom and the cymbal, which is five drums in three voices and one
// voice left for the tune.
const RHYTHM_CH = 2
const FULL_KIT_CH = 1

/** What the hi-hat's slot runs at against the snare's, fixed on the die. */
const HAT_MULT = 8
/** How loud the cymbal's square comes out, against a sine's full scale. */
const CYMBAL_LEVEL = 0.5

// The shift register the percussion runs on: seventeen stages, one tap, and
// free-running from power-on. Nothing on the panel reaches it and nothing
// reseeds it, so the hiss is the same hiss every time the board comes up —
// which is what makes it a part of a chip rather than a random number.
class Lfsr {
  private state = 1

  step() {
    const bit = (this.state ^ (this.state >> 14)) & 1
    this.state = ((this.state >>> 1) | (bit << 16)) & 0x1ffff
    return bit ? 1 : -1
  }

  reset() {
    this.state = 1
  }
}

// The divider tap each channel's frequency counter runs off once the allocator
// keys all four, as its pitch against the key's.
const STACK_TAPS = [
  [1, 3 / 2, 2, 3],
  [1, 2, 4, 1 / 2],
  [1, 6 / 5, 3 / 2, 2],
  [1, 8 / 5, 8 / 11, 8 / 13],
]

// Attenuation, in the two step sizes the register file uses: three quarters of
// a decibel for the modulator's six bits, three for the carrier's four.
const atten = (steps: number, perStep: number) =>
  Math.pow(10, (-steps * perStep) / 20)

// The two powers the operator loop takes every sample, as tables: a block is
// three bits and a channel volume four.
const OCTAVE = Float64Array.from({ length: 8 }, (_, block) =>
  Math.pow(2, block),
)
const VOLUME = Float64Array.from({ length: 16 }, (_, steps) => atten(steps, 3))

// Brightness is the modulator's own volume, and the register counts
// attenuation, so a brighter patch is a smaller number.
const brightened = (byte: number, bright: number) =>
  (byte & 0xc0) | Math.round((byte & 0x3f) * (1 - bright * 0.9))

// Feedback tops out at 7 in its three register bits, and brightness at 1. Past
// those the panel drives a booster wired around the die: each step of feedback
// past 7 doubles the modulator's feedback, and each unit of brightness past 1
// multiplies the modulation index by four.
const FB_REGISTER_MAX = 7
const INDEX_BOOST = 4

const DAC_DRIVE = 0.4

// Output-stage gain for a drive knob in dB, with makeup that puts a full-scale
// sum out at the level it has at 0 dB.
function dacGains(driveDb: number) {
  if (driveDb === 0) return { drive: DAC_DRIVE, makeup: 1 }
  const drive = DAC_DRIVE * Math.pow(10, driveDb / 20)
  const makeup = (softclip(DAC_DRIVE) * drive) / (DAC_DRIVE * softclip(drive))
  return { drive, makeup }
}

// The sine, as the part stores it rather than as mathematics has it: nothing on
// this chip computes a sine, it looks one up. A quarter of a wave, 256 entries,
// and two more bits of phase to build the other three quarters — one mirrors the
// quarter back on itself, one flips the sign.
//
// Which makes the waveform an *address*, and an address is a bus like any other.
// It is the one bus on the chip the processor never touches: the register file
// is written a few times a note, and this is read eight times a sample, so a
// fault here is the opposite bend to a fault on the data lines. Nothing
// accumulates and nothing persists. It is under your hand for as long as the
// note is held, and it changes the shape of the wave rather than the number the
// chip was told.
const SINE_BITS = 10
const SINE_STEPS = 1 << SINE_BITS
/** the quarter the table holds, and the two bits that make the rest of it */
const QUARTER = SINE_STEPS >> 2
const MIRROR = QUARTER
const SIGN = QUARTER << 1

const sineQuarter = Float64Array.from({ length: QUARTER }, (_, i) =>
  Math.sin(((i + 0.5) / QUARTER) * (Math.PI / 2)),
)

// The table's own output word, before the sign goes back on it. The part keeps
// a magnitude here and takes the sign off the phase — which is what makes the
// output word eight wires of its own rather than the sample itself, and is why
// a fault on those wires cuts a step into the amplitude without ever moving
// the note.
const sineMag = (addr: number) => {
  const i = addr & (QUARTER - 1)
  return sineQuarter[addr & MIRROR ? QUARTER - 1 - i : i]!
}

const sineAt = (addr: number) => {
  const s = sineMag(addr)
  return addr & SIGN ? -s : s
}
const SINE_WAVE = Float64Array.from({ length: SINE_STEPS }, (_, i) => sineAt(i))

const KIT_TAP = MACHINES.findIndex(m => m.tap === 'toyDrum')

// The part's own arithmetic, which the linear path above stands in for: the
// table holds −log₂|sin|, every gain is added to it as attenuation in 256ths
// of an octave, and an exp table turns the sum back into a level. The adder
// that forms the sum is what the Log adder control narrows, and a sum past
// its top wraps round to full scale instead of saturating.
const ATT_STEPS = 256
const EXP_TABLE = Float64Array.from({ length: ATT_STEPS }, (_, i) =>
  Math.pow(2, -i / ATT_STEPS),
)
const attOf = (x: number) => Math.max(Math.round(-ATT_STEPS * Math.log2(x)), 0)
/** The adder widths the control offers after linear, in bits. */
const ADDER_BITS = [0, 11, 10, 9, 8, 7]

// The word the adder hands on, as wires. The low eight address the exp table
// and the top four tell the shifter how many octaves down to put what it read,
// so a fault low on the bus is a staircase cut into every level and a fault
// high on it moves whole octaves of loudness at once. A knife here with the
// adder on linear runs the part's arithmetic at a width nothing wraps at, so
// the only thing bent is the wire.
const EXP_LINES = 12
const EXP_TOP = (1 << EXP_LINES) - 1
const UNWRAPPED = 0x7fffffff

// How far the toy's output swings the bus: a tune at its stock level spans most
// of the byte.
const TOY_BUS_GAIN = 2
// The mic on the low six data lines, through the same converter.
const MIC_BUS_BITS = 6

/** The table's word, and the count a full-scale magnitude comes out as. */
const WAVE_DATA_BITS = 8
const WAVE_DATA_FULL = (1 << WAVE_DATA_BITS) - 1

// The one LFO on the die, and the only oscillator on this chip that nothing
// addresses. There is no register for it anywhere: no rate, no depth, no way to
// start it or stop it, and the whole of what a patch gets to say is whether an
// operator is soldered to it. It has been running since the board came up.
//
// Both shapes are counters rather than curves, the way the part built them. The
// tremolo is a triangle off the top of the divider and only ever takes level
// away, because attenuation is the only thing the output stage knows how to
// add. The vibrato is a staircase of eight, which is why a chip like this
// wobbles in steps instead of gliding. Both count off the same divider as the
// pitch and the envelopes, so a starving board slows the wobble down with
// everything else — one oscillator, as ever.
const AM_HZ = 3.7
const VIB_HZ = 6.4
/** How much level the tremolo takes at the bottom of its triangle, in dB. */
const AM_DB = 1.1
/** The steps the vibrato counter walks, and how far the far ones are, in cents. */
const VIB_CENTS = 7
const VIB_STEPS = [0, 1, 2, 1, 0, -1, -2, -1]
const VIB_FACTOR = VIB_STEPS.map(s => Math.pow(2, (s * VIB_CENTS) / 2 / 1200))

/** The tremolo counter, six bits of it, as a gain rather than as decibels. */
const AM_GAIN = Float64Array.from({ length: 64 }, (_, i) =>
  Math.pow(10, -(AM_DB * i) / 63 / 20),
)

/** Which way the stale bit falls on a cut waveform line. */
const WAVE_SEED = 0x1d
/** And on a cut line out of the table, which is a different pin. */
const WAVE_DATA_SEED = 0x6b
/** And on the patch table's two sides. */
const PATCH_ADDR_SEED = 0x2e
const PATCH_DATA_SEED = 0x91
/** And on the exp table's address. */
const EXP_SEED = 0x4d
/** Which reads the blob's last pin is holding down, for a bridge part-made. */
const BLOB_SEED = 0xc4

// What the shift register clocks at with no drum keying it. The bank writes
// block 5 and a count of 256 into the slot the register runs on, so the kit's
// own clock works out at this — the die has one divider for it, and taking the
// mode bit off does not give it another.
const NOISE_HZ = FNUM_HZ * Math.pow(2, 5) * HAT_MULT

const ENV_FLOOR = 0.0005

// One converter, four slots a sample. A slipping slot counter runs slow by
// SLIP_MAX × slip² slots per slot, so it reads one channel twice and skips the
// next at 3·slip²·sr Hz: a flutter low on the knob, a buzz in the middle, and
// at the top one channel a whole sample, interleaved at a quarter of the rate.
const SLIP_MAX = 0.75

/** Octaves a full push of a clock lane moves its crystal, as on the toy. */
const CLOCK_LANE_OCTAVES = 3
const CLOCK_LANE_MAX = 2
const laneOctaves = (x: number) =>
  octaves(
    Math.min(Math.max(x, -CLOCK_LANE_MAX), CLOCK_LANE_MAX) * CLOCK_LANE_OCTAVES,
  )

// What the kit plays when its trigger lines are clipped to this chip's key
// input. A drum machine has no notes to send — a trigger line carries a strike
// and nothing else — so the note has to be decided at this end, and one note per
// voice in the kit's own row order is the decision the wire makes for you. They
// are a pentatonic apart on purpose: a pattern written for drums comes out as a
// riff rather than a cluster.
const DRUM_NOTES = [0, 12, 24, 15, 5, 19, 26, 31]

// And where those same lines land when the bank is switched over and the chip
// has drums of its own to put them on. Three keys for eight voices, so the tom
// goes on the bass drum and everything metal goes on the hat: the wire has no
// more places to put a strike than the die has drums.
const DRUM_KEYS = [
  RHY.bass,
  RHY.snare,
  RHY.hat,
  RHY.snare,
  RHY.bass,
  RHY.hat,
  RHY.hat,
  RHY.hat,
]
// At full width the tom goes on the tom and the bell and the cymbal on the
// cymbal.
const FULL_KIT_KEYS = [
  RHY.bass,
  RHY.snare,
  RHY.hat,
  RHY.snare,
  RHY.tom,
  RHY.cymbal,
  RHY.hat,
  RHY.cymbal,
]

/** The noise byte the effect ROM reads, which is a table on the real part. */
const EFFECT_SEED = 0x5e

const WIRE_SEED = 0x5f

/** What the die comes up holding on a cold boot, one draw per boot. */
const BOOT_SEED = 0x3b

/** Which strobe pulses come out too narrow, which is a race and not a pattern. */
const STROBE_SEED = 0xa3

const FAULT_SEED = 0x7a
const LIVE_REGS = Uint8Array.from([
  0, 1, 2, 3, 4, 5, 6, 7, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x20, 0x21, 0x22,
  0x23, 0x30, 0x31, 0x32, 0x33,
])
const ROT_FLIPS_PER_SEC = 1000
const ROT_HOLD_SECS = 1.5
const RING_CYCLES = 0.5
const PHASE_FULL = 1 << PHASE_BITS
const PHASE_TOP = PHASE_FULL - 1
const INC_SEED = 0x35
const SKEW_SEED = 0x6d
const PITCH_WIRE_HZ = 16000
const BOUNCE_HZ = 80
const BOUNCE_DEPTH = 8
const HEAT_PER_SEC = 0.12
const HEAT_IDLE = 0.5
const HEAT_ROT = 0.3
const COOL_SECS = 0.5
const COLD = 1e-4
const TRIP_LOW = 0.85
const TRIP_SPAN = 0.3
const RESTART_LOW = 0.05
const RESTART_SPAN = 0.25

const KEY_CAP_SECS = 0.02
const KEY_TRIP = 0.7
const KEY_REARM = 0.25
const KEY_REARM_TOP = 0.9
const CHAIN_TRIP_TOP = 0.98

const IDLE = 0
const ATTACK = 1
const DECAY = 2
const SUSTAIN = 3
const RELEASE = 4

// What the panel adds to a patch on its way to the chip: the tone controls the
// keyboard had a button for, and the two ratios and the decay it did not.
interface Panel {
  bright: number
  fb: number
  lfo: number
  modRatio: number
  carRatio: number
  modDecay: number
}

// What the vibrato button does to a patch on its way past. There is no LFO
// register to write, so the only thing the button can be is two bits in each of
// two patch bytes — which is why it takes a voice change to apply it, and why a
// fault on the bus can leave the button down with nothing wobbling.
const LFO_BITS = [0, VIB, AM, AM | VIB]

interface Op {
  phase: number
  env: number
  stage: number
  /** last two outputs, for the modulator's feedback into itself */
  fb1: number
  fb2: number
  /** how many times the accumulator has wrapped, for the sign line's divider */
  wraps: number
  unheld: boolean
  chainedOn: boolean
}

const newOp = (): Op => ({
  phase: 0,
  env: 0,
  stage: IDLE,
  fb1: 0,
  fb2: 0,
  wraps: 0,
  unheld: false,
  chainedOn: true,
})

const fallenUnder = (op: Op, trip: number) =>
  !op.chainedOn && op.stage !== ATTACK && op.env < trip

const newPanel = (): Panel => ({
  bright: -1,
  fb: -1,
  lfo: -1,
  modRatio: -1,
  carRatio: -1,
  modDecay: -1,
})

function strike(op: Op) {
  op.unheld = false
  op.chainedOn = false
  op.stage = ATTACK
  op.phase = 0
  op.fb1 = 0
  op.fb2 = 0
}

function kitEdge(before: number, now: number, bit: number, op: Op) {
  const was = (before & bit) !== 0
  const is = (now & bit) !== 0
  if (is && !was) strike(op)
  else if (was && !is && op.stage !== IDLE) op.stage = RELEASE
}

const wrap = (x: number) => x - Math.floor(x)

// A pitch wire can drive the step negative, and a phase run backwards past zero
// has crossed it as surely as one run forwards past one.
const crossed = (was: number, now: number, step: number) =>
  step < 0 ? now > was : now < was

function turn(op: Op, step: number) {
  const was = op.phase
  op.phase = wrap(was + step)
  return crossed(was, op.phase, step)
}

function clear(op: Op) {
  op.wraps = 0
  op.unheld = false
  op.chainedOn = true
  op.phase = 0
  op.env = 0
  op.stage = IDLE
  op.fb1 = 0
  op.fb2 = 0
}

interface Channel {
  mod: Op
  car: Op
  note: number
  started: number
  /** samples until the CPU gets round to writing the key back up */
  offIn: number
  /** struck off the toy's gate, so the toy's key-up is the one that ends it */
  gated: boolean
}

// One coefficient set per operator per block. Recomputed from the rail once a
// block rather than once a sample: an envelope rate that arrives 2.7 ms late is
// an envelope rate nobody can hear arriving late, and the alternative is eight
// exponentials a sample for a stage that is only sometimes on.
interface Rates {
  attack: number
  decay: number
  release: number
  sustain: number
  mult: number
  level: number
  half: number
  sustained: boolean
  /** whether this operator is wired to the die's LFO, either way round */
  am: boolean
  vib: boolean
  /** the two-bit key scaling, kept as its setting because the gain it comes to
      depends on the note, and the note is read off the registers per sample */
  ksl: number
  /** how much of itself the modulator gets back; nothing on a carrier */
  fb: number
}

const newRates = (): Rates => ({
  attack: 1,
  decay: 1,
  release: 1,
  sustain: 1,
  mult: 1,
  level: 1,
  half: 0,
  sustained: false,
  am: false,
  vib: false,
  ksl: 0,
  fb: 0,
})

/** The two operators of one channel, as the sample loop wants them. */
const newPair = () => ({ mod: newRates(), car: newRates() })

export class FmChip implements Stage {
  label = 'fmChip'
  private regs = new Uint8Array(N_REGS)
  private ch: Channel[] = Array.from({ length: N_CH }, () => ({
    mod: newOp(),
    car: newOp(),
    note: 0,
    started: 0,
    offIn: 0,
    gated: false,
  }))
  private clock = 0
  /** the chip's own crystal this block, which the envelope rates count off */
  private crystal = 1
  // One rate set per operator per channel, rather than one for the chip. Four
  // channels can be running four different patches now: the instrument nibble
  // is a per-channel register, so a wire under it leaves one voice reading the
  // die's ROM while its neighbours go on reading the register file. Key scaling
  // splits them too, since the rate an operator counts at depends on the octave
  // the channel was keyed at.
  private chRates = Array.from({ length: N_CH }, newPair)
  private raceRates = newRates()
  // The kit's four, which never read the register file: the bass drum's two
  // operators, and one rate set each for the two slots wired to the shift
  // register.
  private bass = newPair()
  private snareRates = newRates()
  private hatRates = newRates()
  private tomRates = newRates()
  private cymbalRates = newRates()
  private noise = new Lfsr()
  /** the bit the register is holding, the slower one the snare latched off it,
      and where each of the two clocks has got to */
  private hiss = 0
  private snareHiss = 0
  private noiseClock = 0
  private snareClock = 0
  /** whether the mode bit was set last time the driver looked */
  private kitOn = false
  /** the channel the percussion bank starts at */
  private kitCh = RHYTHM_CH
  /** the hi-hat channel's phase generator, which the cymbal reads its bits
      off whether or not the hat is sounding */
  private hatPhase = 0
  /** where the die's LFO has got to, and what it is worth this sample */
  private amPhase = 0
  private vibPhase = 0
  private amGain = 1
  private vibFactor = 1
  /** what the die is clocked at this sample, for the LFO and the noise */
  private dieClock = 1
  private wavePhase = 0
  private waveOut = 0
  private dataBus = new Bus(DATA_WIDTH)
  private addrBus = new Bus(ADDR_WIDTH)
  private dataLine = -1
  private dataFault = 0
  private addrLine = -1
  private addrFault = 0
  private busCut = 1
  // The wave ROM's address lines. One bus for the whole chip, because there is
  // one operator datapath on the die and every operator takes its turn on it —
  // so a stale bit here carries the phase of whichever operator went before,
  // which is a different operator every time.
  private waveBus = new Bus(SINE_BITS, WAVE_SEED)
  private waveLine = -1
  private waveFault = 0
  // And the table's output word, which behaves the other way round: a fault on
  // the address reads a different correct sample, a fault here reads a
  // corrupted one — a step cut into the amplitude at one bit position, on every
  // operator's turn on the datapath.
  private waveDataBus = new Bus(WAVE_DATA_BITS, WAVE_DATA_SEED)
  private waveDataLine = -1
  private waveDataFault = 0
  // The patch table's address and data wires, read once a block per channel.
  private patchBus = new Bus(PATCH_ADDR_LINES, PATCH_ADDR_SEED)
  private patchLine = -1
  private patchFault = 0
  private patchDataBus = new Bus(PATCH_DATA_LINES, PATCH_DATA_SEED)
  private patchDataLine = -1
  private patchDataFault = 0
  private fetched = new Uint8Array(1 << PATCH_BYTE_BITS)
  // The exp table's address, which every operator on the log path reads its
  // level back out by, eight or more times a sample.
  private expBus = new Bus(EXP_LINES, EXP_SEED)
  private expLine = -1
  private expFault = 0
  // The blob of solder from the shift register's output onto those same pins,
  // and how far across them it ran. A hardware mod rather than a register
  // write, so nothing the CPU does touches it: it survives every patch, every
  // effect and every panic, and it is the one thing on this chip that reaches
  // the shift register without the percussion bank's mode bit.
  private blob = 0
  private blobRng = mulberry32(BLOB_SEED)
  private blobClock = 0
  /** what the output latch is holding, for the test bit that stops it taking */
  private held = 0
  private slotOut = new Float64Array(N_CH)
  /** the channel a stuck allocator hands every note, or -1 */
  private stuckCh = -1
  private stacked = false
  private taps = new Float64Array(N_CH).fill(1)
  private cold = false
  /** the attenuation adder's mask, or 0 for the linear path */
  private adderMask = 0
  private bootRng = mulberry32(BOOT_SEED)
  private dacSlot = -1
  private bodge = -1
  private bodgeR = -1
  private bodged = false
  private lift = 0
  private liftR = 0
  private slotPos = 0.5
  // Notes struck on the chip's own keys, waiting for the block to start. A key
  // pressed between two blocks is a message on a queue rather than a wire, so
  // it lands with the patch the block is about to run rather than the one the
  // last block left standing.
  private queued: { note: number; vol: number; held: boolean }[] = []
  // The write strobe, and how often its pulse comes out too narrow for the
  // address latch to catch.
  private strobe = 0
  // The modulator level a wire on the brightness last wrote, or -1 while the
  // register holds what the knob sent.
  private laneBright = -1
  private addrLatch = new Strobe(STROBE_SEED)
  // What the CPU last sent the chip, so it only sends the patch again when
  // something it knows about has moved. A processor that rewrote eight registers
  // every sample would paper over every fault the moment it landed.
  private sentVoice = -1
  private readonly sent = newPanel()
  private readonly panel = newPanel()
  // The effect ROM, and the driver running it: a script of writes over time,
  // clocked off the CPU rather than off the rail.
  private effect = -1
  // The effect button a finger is on, which runs over whatever the Effect
  // switch is set to for as long as it is held.
  private heldEffect = -1
  // The wire onto the effect buttons: what it last pressed, and how many
  // samples it holds that button down for yet. The scripts loop, so a press off
  // the wire lasts as long as Press length says.
  private wireEffect = -1
  private wireLeft = 0
  private wireNext = -1
  private wirePick = 0
  private wireStuck = false
  private wireRng = mulberry32(WIRE_SEED)
  private effectTick = 0
  private effectClock = 0
  private cpu: Cpu = {
    write: (addr, data) => this.write(addr, data),
    rng: mulberry32(EFFECT_SEED),
    s: new Float64Array(4),
  }

  // What the processor last drove onto the two buses, and the bits the toy's
  // output pin is holding on the data side.
  private busAddr: number = REG.keyBlock
  private busData = 0
  private toyBits = 0
  private toyHeld = 0
  private micHeld = 0

  private now = 0
  private writtenAt = new Float64Array(N_REGS)
  private faultRng = mulberry32(FAULT_SEED)
  private ringLatch = 0
  private incBus = new Bus(PHASE_BITS, INC_SEED)
  private incLine = -1
  private incFault = 0
  private carry = -1
  private phaseFault = false
  private slotInc = new Float64Array(2 * N_CH)
  private lastSlotInc = 0
  private skewRng = mulberry32(SKEW_SEED)
  /** the sign line's tap: -1 on the phase, a divider stage, or the slot before */
  private signTap = -1
  /** the sign the table puts on this operator's word, or -1 for the phase's */
  private signNeg = -1
  private lastHalf = 0
  private selfBits = 0
  private selfHeld = 0
  private ground = 0
  /** the channel whose carrier wraps clock the output latch, or -1 */
  private latchFrom = -1
  private latchDue = false
  private blockAnd = 7
  private blockOr = 0
  private kitMode = false
  private keyCap = 0
  private keyLifted = false
  private readonly keyDrain: number
  private readonly groundLp: number
  private readonly ram: WaveRam
  private temp = 0
  private tripped = false
  private tripAt = TRIP_LOW + TRIP_SPAN / 2
  private restartAt = RESTART_LOW

  private readonly sr: number
  private readonly power: SupplyTap

  constructor(sr: number, supplies: Supplies) {
    this.sr = sr
    this.power = new SupplyTap(supplies)
    this.ram = new WaveRam(sr, SINE_WAVE)
    this.groundLp = 1 - Math.exp((-2 * Math.PI * BOUNCE_HZ) / sr)
    this.keyDrain = Math.exp(-1 / (KEY_CAP_SECS * sr))
  }

  needs(p: Float32Array, ctx: Ctx) {
    return p[IDX.fmToyBus]! > 0 || ctx.mod.read(DEST.fmToyBus) !== null
      ? NEEDS_TOY
      : 0
  }

  when(p: Float32Array) {
    return p[IDX.fmLevel]! > 0
  }

  sleep() {
    this.ram.clear()
  }

  cords(p: Float32Array) {
    return p[IDX.fmLevel]! > 0 && p[IDX.fmWaveRam]! > 0 ? 1 << KIT_TAP : 0
  }

  // The only way anything reaches the register file. Both buses are in the path,
  // so a fault on the address side files a perfectly good byte under the wrong
  // register and a fault on the data side files the wrong byte under the right
  // one — and either way it stays there.
  private write(addr: number, data: number) {
    this.busAddr = addr
    this.busData = data
    this.commit(addr, data)
  }

  // The toy's output soldered onto the low bits of the data bus through a
  // crude converter, its loudest bits on the bus's lowest wires. Each time one
  // of those bits changes, the edge crosses onto the write strobe, and the latch
  // commits the bus as it stands into whichever register the processor last
  // addressed.
  private toyOnBus(x: number) {
    const mask = (1 << this.toyBits) - 1
    const level =
      Math.round(clamp01(0.5 + x * TOY_BUS_GAIN) * 0xff) >> (8 - this.toyBits)
    if (level === this.toyHeld) return
    this.toyHeld = level
    this.commit(this.busAddr, (this.busData & ~mask) | level)
  }

  private micOnBus(x: number) {
    const mask = (1 << MIC_BUS_BITS) - 1
    const level =
      Math.round(clamp01(0.5 + x * TOY_BUS_GAIN) * 0xff) >> (8 - MIC_BUS_BITS)
    if (level === this.micHeld) return
    this.micHeld = level
    this.commit(this.busAddr, (this.busData & ~mask) | level)
  }

  private selfOnBus(x: number) {
    const mask = (1 << this.selfBits) - 1
    const level =
      Math.round(clamp01(0.5 + x * TOY_BUS_GAIN) * 0xff) >> (8 - this.selfBits)
    if (level === this.selfHeld) return
    this.selfHeld = level
    this.commit(this.busAddr, (this.busData & ~mask) | level)
  }

  // Two gates on this were tried. Ignoring the busy flag lost the address of
  // every write in a burst after the first, so a note's frequency never landed
  // and it played at 0 Hz. An enable opened by a kit hit arrives a block after
  // the note struck with it, and the sakura tune landed 0 of 38 writes.
  private commit(addr: number, data: number) {
    const a = this.addrBus.read(
      addr,
      this.addrLine,
      this.addrFault,
      this.busCut,
    )
    const d = this.dataBus.read(
      data,
      this.dataLine,
      this.dataFault,
      this.busCut,
    )
    // Both bytes have crossed the bus by now. Where the value lands is the
    // strobe's decision: a pulse the latch missed leaves the last register it
    // caught still standing, so this write commits there instead.
    const reg = this.addrLatch.latch(a, this.strobe) % N_REGS
    const before = this.regs[reg]!
    this.regs[reg] = d & 0xff
    this.writtenAt[reg] = this.now
    if (!this.keyLifted) this.landed(reg, before)
  }

  private landed(reg: number, before: number) {
    // The chip watches its own key bits, and an edge on one is the only thing
    // that ever starts or ends a note. Which is the whole bend in one line: a
    // wire that cannot change is a wire the chip never sees change. The
    // processor can write the key up as often as it likes and the envelope has
    // no reason to move, so the note goes on — and the next note lands on the
    // same channel as a change of pitch under an envelope that never restarted.
    // The percussion bank keys the same way and off the same kind of edge, only
    // with three keys in one byte instead of one key per register — so a wire
    // that cannot fall is a drum that never lifts, exactly as it is a note that
    // never ends one register up.
    if (reg === REG.rhythm) {
      this.kitKeys(before, this.regs[reg]!)
      return
    }
    const ch = reg - REG.keyBlock
    if (ch < 0 || ch >= N_CH) return
    const was = (before & KEY_ON) !== 0
    const now = (this.regs[reg]! & KEY_ON) !== 0
    if (now && !was) this.attack(ch)
    else if (was && !now) this.release(ch)
  }

  // An averaging capacitor with the trip level on the knob was tried: a held
  // organ chord re-keyed 9 times a second at every setting and fell to 0.40 of
  // its level at the top.
  private keyLine(depth: number) {
    this.keyCap = flushDenormal(
      Math.max(Math.abs(this.held), this.keyCap * this.keyDrain),
    )
    const rearm = KEY_TRIP * (KEY_REARM + (KEY_REARM_TOP - KEY_REARM) * depth)
    if (this.keyLifted) {
      if (depth <= 0 || this.keyCap < rearm) {
        this.keyLifted = false
        this.rekey(true)
      }
    } else if (this.keyCap > KEY_TRIP) {
      this.rekey(false)
      this.keyLifted = true
    }
  }

  private rekey(down: boolean) {
    const kit = this.regs[REG.rhythm]!
    const melody = kit & RHY.on ? this.kitCh : N_CH
    for (let n = 0; n < melody; n++) {
      const keyed = (this.regs[REG.keyBlock + n]! & KEY_ON) !== 0
      if (keyed && down) this.attack(n)
      else if (keyed) this.release(n)
    }
    if (down) this.kitKeys(kit & RHY.on, kit)
    else this.kitKeys(kit, kit & RHY.on)
  }

  private strikeNext(n: number, c: Channel) {
    c.mod.chainedOn = true
    c.car.chainedOn = true
    const after = (n + 1) % N_CH
    const next = this.ch[after]!
    const unheld = (this.regs[REG.keyBlock + after]! & KEY_ON) === 0
    strike(next.mod)
    strike(next.car)
    next.mod.unheld = unheld
    next.car.unheld = unheld
  }

  // Shorting each channel's block wires to the slot before alone was tried:
  // the sakura stem read 0.28 under 120 Hz against 0.41 for one set of wires
  // across all four.
  private shortBlocks(highWins: boolean) {
    let shared = 7
    let any = 0
    for (let n = 0; n < N_CH; n++) {
      const c = this.ch[n]!
      if (
        c.car.stage !== IDLE ||
        (this.kitMode && n > this.kitCh && c.mod.stage !== IDLE)
      ) {
        const block = (this.regs[REG.keyBlock + n]! >> 1) & 7
        shared &= block
        any |= block
      }
    }
    this.blockAnd = highWins ? 7 : shared
    this.blockOr = highWins ? any : 0
  }

  private blockOn(key: number) {
    return ((key >> 1) & 7 & this.blockAnd) | this.blockOr
  }

  // Three drums keyed out of one byte. The bass drum is an ordinary pair of
  // operators so both of its slots move together; the snare and the hi-hat have
  // a slot each on the channel above and move on their own.
  private kitKeys(before: number, now: number) {
    if ((now & RHY.on) === 0) return
    const bass = this.ch[this.kitCh]!
    const pair = this.ch[this.kitCh + 1]!
    kitEdge(before, now, RHY.bass, bass.car)
    kitEdge(before, now, RHY.bass, bass.mod)
    kitEdge(before, now, RHY.snare, pair.car)
    kitEdge(before, now, RHY.hat, pair.mod)
    if (this.kitCh === FULL_KIT_CH) {
      const top = this.ch[this.kitCh + 2]!
      kitEdge(before, now, RHY.tom, top.mod)
      kitEdge(before, now, RHY.cymbal, top.car)
    }
  }

  private attack(i: number) {
    strike(this.ch[i]!.mod)
    strike(this.ch[i]!.car)
  }

  private release(i: number) {
    const c = this.ch[i]!
    if (c.mod.stage !== IDLE) c.mod.stage = RELEASE
    if (c.car.stage !== IDLE) c.car.stage = RELEASE
  }

  // The patch, as the CPU sends it: eight bytes out of the voice table with the
  // panel folded in on the way past. Which is why moving a slider is when a cut
  // line bites — the corruption arrives with the write, not with the note.
  //
  // Everything the panel does to a patch it does here, in the byte, because
  // that is the only way anything reaches this chip. There is no layer between
  // the knob and the register: a ratio is four bits of a flags byte and a decay
  // is a nibble, so the knobs have the resolution the part had and no more.
  private sendVoice(voice: number, panel: Panel) {
    // The two writes every driver for this part sends before anything else,
    // and the only times one goes near either register: the test bits cleared,
    // and the percussion bank put where the panel says it should be. Both are
    // bytes on the same eight wires as the patch, so both are what they mean
    // exactly as far as the wires allow — which is how a chip nobody asked for
    // drums from can end up making them, one bit at a time.
    this.write(REG.test, 0)
    this.write(REG.rhythm, this.kitOn ? RHY.on : 0)
    const bytes = PATCH_BYTES[voice] ?? PATCH_BYTES[0]!
    this.laneBright = -1
    for (let i = 0; i < 8; i++) {
      let byte = bytes[i]!
      if (i === REG.modLevel) byte = brightened(byte, panel.bright)
      // The button is the same two bits in both flags bytes, because one LFO
      // serving the whole die is one switch on the front of the case. It only
      // ever sets them: a voice that came with a wobble keeps it with the
      // button up, exactly as a voice keeps its ratios with the knobs at zero.
      if (panel.lfo > 0 && (i === REG.modFlags || i === REG.carFlags))
        byte |= LFO_BITS[panel.lfo]!
      if (i === REG.feedback) byte = (byte & ~0x07) | panel.fb
      // A ratio knob at nothing is a ratio the voice keeps, so the eight
      // patches stay the eight patches until you ask for something else.
      if (i === REG.modFlags && panel.modRatio > 0)
        byte = (byte & ~0x0f) | (panel.modRatio - 1)
      if (i === REG.carFlags && panel.carRatio > 0)
        byte = (byte & ~0x0f) | (panel.carRatio - 1)
      if (i === REG.modAttack && panel.modDecay > 0)
        byte = (byte & ~0x0f) | (16 - panel.modDecay)
      this.write(i, byte)
    }
  }

  // The rhythm button, going down or coming up. Everything it does it does
  // through the register file, because there is no other way in: the mode bit
  // and the kit's tuning are writes like any other, so they cross the same
  // wires and land wherever those wires let them. A fault on the bus can leave
  // the button pressed with nothing switched over, or switched over with the
  // button up.
  private sendRhythm(on: boolean) {
    if (on) {
      const at = this.kitCh
      // Where ROM says the bass drum sits, out through the ordinary frequency
      // registers — the one part of the kit still tuned rather than fixed.
      this.write(REG.fnumLo + at, BASS_FNUM & 0xff)
      this.write(REG.keyBlock + at, ((BASS_FNUM >> 8) & 1) | (BASS_BLOCK << 1))
      // And the noise pair, whose registers no longer pick a note — what they
      // still decide is how fast the hi-hat's gate runs.
      this.write(REG.fnumLo + at + 1, 0)
      this.write(REG.keyBlock + at + 1, (5 << 1) | 1)
      this.write(REG.instVol + at, 0)
      this.write(REG.instVol + at + 1, 0)
      if (at === FULL_KIT_CH) {
        this.write(REG.fnumLo + at + 2, TOM_FNUM & 0xff)
        this.write(
          REG.keyBlock + at + 2,
          ((TOM_FNUM >> 8) & 1) | (TOM_BLOCK << 1),
        )
        this.write(REG.instVol + at + 2, 0)
      }
    }
    this.write(REG.rhythm, on ? RHY.on : 0)
  }

  // Which drum a strike is, once it has reached a chip that has no notes left
  // to play it as. The kit's own lines keep their voices — a kick is a bass
  // drum — and everything arriving on the key line is a bass drum too, because
  // that is the one a driver puts under a melody.
  private keyDrum(bit: number) {
    const r = this.regs[REG.rhythm]!
    // Down and up in the same breath: the key bit has to fall before it can
    // rise again, or the die sees no edge and the drum does not restrike.
    this.write(REG.rhythm, r & ~bit)
    this.write(REG.rhythm, r | bit)
  }

  // A driver running an effect keeps the top channel for it and gives the
  // keyboard the rest, which is what four channels and one effect button always
  // meant: the sound the button makes is a voice you no longer have.
  private pick(note: number): Channel {
    if (this.stuckCh >= 0) return this.ch[this.stuckCh]!
    const free = this.kitOn ? this.kitCh : this.effect >= 0 ? EFFECT_CH : N_CH
    for (let i = 0; i < free; i++) {
      const c = this.ch[i]!
      if (c.note === note && c.car.stage !== IDLE) return c
    }
    for (let i = 0; i < free; i++)
      if (this.ch[i]!.car.stage === IDLE) return this.ch[i]!
    let steal = this.ch[0]!
    for (let i = 1; i < free; i++)
      if (this.ch[i]!.started < steal.started) steal = this.ch[i]!
    return steal
  }

  // A note, as the CPU spells it out: the frequency split into a count and an
  // octave, the low byte, then the high bits and the key going down in one
  // write — which is the write that also carries the top bit of the frequency,
  // exactly as the part laid it out. One wire wrong up there moves the pitch and
  // whether the note happens at all.
  private keyOn(note: number, lengthSamples: number, vol = 0, gated = false) {
    if (this.stacked)
      for (let i = 0; i < N_CH; i++)
        this.keyChannel(i, note, lengthSamples, vol, gated)
    else
      this.keyChannel(
        this.ch.indexOf(this.pick(note)),
        note,
        lengthSamples,
        vol,
        gated,
      )
  }

  private keyChannel(
    i: number,
    note: number,
    lengthSamples: number,
    vol: number,
    gated: boolean,
  ) {
    const hz = A3_HZ * Math.pow(2, note / 12)
    const block = blockOf(hz)
    const fnum = Math.min(Math.round(fnumOf(hz, block)), 511)
    const c = this.ch[i]!
    c.note = note
    c.started = this.clock++
    c.offIn = lengthSamples
    c.gated = gated
    // The key up before the key down, which is how a driver retriggers a channel
    // it is already using: the chip has no other way to be told this is a new
    // note. It is also the write that stops arriving first when a line goes.
    this.write(REG.keyBlock + i, this.regs[REG.keyBlock + i]! & ~KEY_ON)
    // Volume goes out with the note, as the part expected: one nibble, and a
    // wire stuck in it leaves that channel at the wrong level for good. It is
    // also the only place a strike's weight can go — an accented step on the kit
    // is a note this chip is told to play at a different attenuation, because
    // there is nothing else in the register file that means loud.
    this.write(REG.instVol + i, vol)
    this.write(REG.fnumLo + i, fnum & 0xff)
    this.write(REG.keyBlock + i, ((fnum >> 8) & 1) | (block << 1) | KEY_ON)
  }

  // The write the whole bend is named after. The CPU clears one bit of one
  // register; a wire that cannot go low means the bit never clears, the chip
  // goes on being told the key is down, and the note does not end.
  private keyOff(i: number) {
    this.ch[i]!.offIn = 0
    this.write(REG.keyBlock + i, this.regs[REG.keyBlock + i]! & ~KEY_ON)
  }

  // The chip's own keys, for whoever cut the jumper off the toy's gate. A hand
  // is a hand at either end of that wire: the key stays down until it comes up,
  // so nothing here decides a length. Weight lands where a strike's weight can
  // land on this part at all — the volume nibble, four steps of it.
  noteOn(note: number, gain = 1) {
    const vol = Math.min(Math.max(Math.round((1 - gain) * 3), 0), 3)
    // A chip with its level at the floor is a chip the chain steps over, so
    // nothing drains this. Four channels means four notes are all it could
    // strike anyway, and the ones underneath would be stolen the moment it
    // came back up — so the queue holds the last of them rather than growing
    // for as long as the level is down.
    if (this.queued.length >= N_CH) this.queued.shift()
    this.queued.push({ note, vol, held: true })
  }

  // A key that came up before its block began lands as an edge, so it still
  // sounds and *Note length* ends it.
  // A press off the wire, which restarts the script even when it is the one
  // already running.
  private wirePress(hold: number) {
    const pick = this.wirePick
    const n =
      pick === EFFECTS.length
        ? Math.floor(this.wireRng() * EFFECTS.length)
        : pick === EFFECTS.length + 1
          ? (this.wireNext = (this.wireNext + 1) % EFFECTS.length)
          : pick
    this.wireEffect = n
    this.wireLeft = hold
    this.setEffect(n)
  }

  // The wire letting go: a stuck button on random or next presses again, a
  // stuck one on a single effect keeps it running, and anything else hands the
  // channel back to the hand and the Effect switch.
  private wireRelease(hold: number, base: number) {
    if (this.wireStuck) {
      if (this.wirePick >= EFFECTS.length) this.wirePress(hold)
      else this.wireLeft = hold
      return
    }
    this.wireEffect = -1
    if (base !== this.effect) this.setEffect(base)
  }

  sfxOn(effect: number) {
    if (EFFECTS[effect]) this.heldEffect = effect
  }

  sfxOff(effect: number) {
    if (effect === this.heldEffect) this.heldEffect = -1
  }

  noteOff(note: number) {
    for (const q of this.queued) if (q.note === note) q.held = false
    this.keyUp(note, false)
  }

  /** The toy's key coming up. It ends only what the gate struck, so it still
      reaches a note held across a cut jumper and never one on these keys. */
  gateOff(note: number) {
    this.keyUp(note, true)
  }

  private keyUp(note: number, gated: boolean) {
    const n = this.stacked
      ? N_CH
      : Math.max(this.melodyChannels(), this.stuckCh + 1)
    for (let i = 0; i < n; i++) {
      const c = this.ch[i]!
      if (c.note === note && c.gated === gated) this.keyOff(i)
    }
  }

  /** Every note the chip is holding down, for the panel's second keybed — its
      own keys, the toy's gate where that is still soldered on, and whatever the
      kit's trigger lines struck. The effect ROM's channels are not notes
      anybody played, so a bird call lights nothing. */
  soundingNotes(out: Int16Array): number {
    let n = 0
    const chans = this.melodyChannels()
    for (let i = 0; i < chans; i++) {
      const c = this.ch[i]!
      if (c.car.stage !== IDLE) out[n++] = c.note
    }
    return n
  }

  /** How many channels the keyboard still has. The effect script takes the top
      one; the percussion bank takes the top two, and takes them first, because
      a driver that has been asked for drums does not have a fourth voice to
      lend an effect either. */
  private melodyChannels() {
    if (this.kitOn) return this.kitCh
    return this.effect >= 0 ? EFFECT_CH : N_CH
  }

  // The effect button, pressed or let go. Going in, eight patch bytes; coming
  // out, the one write that ends whatever the script left keyed on, and the
  // melody patch sent again the way a driver re-selects its instrument. Both are
  // writes like any other, so both are somewhere a cut line can land.
  private setEffect(next: number) {
    this.effect = next
    this.effectTick = 0
    this.effectClock = 0
    this.cpu.s.fill(0)
    // One key-up, whichever direction the button moved. Going out it ends what
    // the script left keyed on; going in it ends whatever the keyboard was
    // still holding on the channel the script is about to take, because the
    // key-up that channel had queued is not the driver's to send any more.
    this.ch[EFFECT_CH]!.offIn = 0
    stopEffect(this.cpu)
    const eff = EFFECTS[next]
    if (eff) loadEffect(this.cpu, eff)
    else this.sentVoice = -1
  }

  // One operator's rate set, off the four bytes that describe it, read once a
  // block. Every rate counts off the same divider as the pitch, so a starving
  // rail or a slow crystal stretches all of them together.
  private rates(
    out: Rates,
    clockFactor: number,
    key: number,
    flags: number,
    ad: number,
    sr: number,
    level: number,
    half: number,
    ksl: number,
    fb: number,
  ) {
    const scale = this.envStretch(clockFactor)
    // Every rate goes past the octave on the way out of the nibble. With the
    // scaling bit clear that is the nibble itself; with it set the counter
    // takes the note's own octave into the step it walks, which is what stops a
    // patch that rings for a second at the bottom of the keyboard from ringing
    // for a second at the top of it as well.
    const a = scaledRate(ad >> 4, key, flags)
    const d = scaledRate(ad & 0x0f, key, flags)
    const r = scaledRate(sr & 0x0f, key, flags)
    out.mult = MULT[flags & 0x0f]!
    out.sustained = (flags & 0x20) !== 0
    out.am = (flags & AM) !== 0
    out.vib = (flags & VIB) !== 0
    out.attack = 1 - Math.exp(-1 / (attackSecs(a) * scale * this.sr))
    out.decay = Math.exp(-1 / (fallSecs(d) * scale * this.sr))
    out.release = Math.exp(-1 / (fallSecs(r) * scale * this.sr))
    out.sustain = atten(sr >> 4, 3)
    out.level = level
    out.half = half
    out.ksl = ksl
    out.fb = fb
  }

  private envStretch(clockFactor: number) {
    return 1 / (Math.max(clockFactor, 0.05) * this.crystal)
  }

  // Both operators of one channel, off eight bytes and the key register. The
  // bytes are the register file's own or the die's, and nothing below here can
  // tell which — a patch is eight numbers whichever side of the bus it came
  // from, which is the whole reason the nibble is worth cutting.
  private readOperators(
    out: { mod: Rates; car: Rates },
    bytes: ArrayLike<number>,
    key: number,
    clockFactor: number,
  ) {
    const shape = bytes[REG.feedback]!
    const modLevel = bytes[REG.modLevel]!
    this.rates(
      out.mod,
      clockFactor,
      key,
      bytes[REG.modFlags]!,
      bytes[REG.modAttack]!,
      bytes[REG.modSustain]!,
      atten(modLevel & 0x3f, 0.75),
      shape & MOD_HALF,
      modLevel >> KSL_SHIFT,
      (shape & 0x07) === 0 ? 0 : Math.pow(2, (shape & 0x07) - 8),
    )
    this.rates(
      out.car,
      clockFactor,
      key,
      bytes[REG.carFlags]!,
      bytes[REG.carAttack]!,
      bytes[REG.carSustain]!,
      1,
      shape & CAR_HALF,
      shape >> KSL_SHIFT,
      0,
    )
  }

  // The kit's rates, which come out of ROM rather than out of the register
  // file — so a fault on the patch bytes never reaches them, and the drums stay
  // crisp on a board where nothing else does. The rail still reaches them.
  private readKit(clockFactor: number) {
    // The kit is keyed off its own byte rather than off a key register, so
    // there is no octave for the scaling hardware to read and every drum counts
    // at the rate ROM gave it. A drum machine has no top of the keyboard.
    this.readOperators(this.bass, KIT.bass, 0, clockFactor)
    this.rates(
      this.snareRates,
      clockFactor,
      0,
      1,
      KIT.snare.ad,
      KIT.snare.sr,
      1,
      0,
      0,
      0,
    )
    this.rates(
      this.hatRates,
      clockFactor,
      0,
      1,
      KIT.hat.ad,
      KIT.hat.sr,
      1,
      0,
      0,
      0,
    )
    if (this.kitCh === FULL_KIT_CH) {
      this.rates(
        this.tomRates,
        clockFactor,
        0,
        1,
        KIT.tom.ad,
        KIT.tom.sr,
        1,
        0,
        0,
        0,
      )
      this.rates(
        this.cymbalRates,
        clockFactor,
        0,
        1,
        KIT.cymbal.ad,
        KIT.cymbal.sr,
        1,
        0,
        0,
        0,
      )
    }
  }

  // Every melody channel's patch, once a block. Which eight bytes a channel
  // reads is the top nibble of its volume register: zero is the register file,
  // where the processor has just put whichever voice the panel asked for, and
  // anything else is one of the fifteen the die holds in ROM. The driver only
  // ever writes zero there, so on an unbroken board this is four channels
  // reading the same eight bytes and the loop below cannot tell.
  private readPatch(clockFactor: number) {
    for (let n = 0; n < N_CH; n++) {
      const inst = this.regs[REG.instVol + n]! >> 4
      this.readOperators(
        this.chRates[n]!,
        this.patchLine >= 0 || this.patchDataLine >= 0
          ? this.fetchPatch(inst)
          : inst === 0
            ? this.regs
            : ROM_PATCH_BYTES[inst - 1]!,
        this.regs[REG.keyBlock + n]!,
        clockFactor,
      )
    }

    // The envelope counter with its carry forced: its fastest step on every
    // operator, still counted off the divider, so a starving rail lengthens the
    // click.
    const fast = Math.exp(
      -1 / (fallSecs(15) * this.envStretch(clockFactor) * this.sr),
    )
    this.raceRates.attack = 1
    this.raceRates.decay = fast
    this.raceRates.release = fast
    this.raceRates.sustain = ENV_FLOOR
    this.raceRates.sustained = false
  }

  // The eight bytes across the table's own wires, which only happens once a
  // fault is on them. A stuck wire reads the same wrong byte every fetch.
  private fetchPatch(inst: number) {
    const out = this.fetched
    for (let b = 0; b < out.length; b++) {
      const addr = this.patchBus.read(
        (inst << PATCH_BYTE_BITS) | b,
        this.patchLine,
        this.patchFault,
        this.busCut,
      )
      const row = addr >> PATCH_BYTE_BITS
      const at = addr & (out.length - 1)
      out[b] = this.patchDataBus.read(
        row === 0 ? this.regs[at]! : ROM_PATCH_BYTES[row - 1]![at]!,
        this.patchDataLine,
        this.patchDataFault,
        this.busCut,
      )
    }
    return out
  }

  // One operator's turn on the wave ROM. The phase's top bits are the address;
  // half a sine is not a rectifier but the sign bit's half of the table read as
  // silence, which is how the part did it — so a sign line held low is a reedy
  // patch that has forgotten how to be reedy.
  //
  // Both sides of the table are in the path, and neither is in it on a board
  // nobody has been at: the word only comes out as a word once something is
  // soldered or cut across the pins carrying it, so an unbent chip reads the
  // table at the width the table is stored at.
  /** The sine table at `wavePhase`, into `waveOut`. Both are fields so that no
      double crosses the call, which V8 boxes when it does not inline it. */
  private wave(half: number) {
    let addr = Math.floor(this.wavePhase * SINE_STEPS) & (SINE_STEPS - 1)
    if (this.waveLine >= 0)
      addr = this.waveBus.read(addr, this.waveLine, this.waveFault, this.busCut)
    const neg = this.signNeg < 0 ? addr & SIGN : this.signNeg
    this.lastHalf = addr & SIGN
    if (half && neg) this.waveOut = 0
    else if (this.ram.bent) this.waveOut = this.fromRam(addr)
    else if (this.waveDataLine < 0 && this.blob <= 0)
      this.waveOut =
        this.signNeg < 0 ? sineAt(addr) : neg ? -sineMag(addr) : sineMag(addr)
    else {
      let word = Math.round(sineMag(addr) * WAVE_DATA_FULL)
      // The blob first and the fault after, because a pin the fault has taken
      // to a rail is a pin the blob has lost: one is a bodge wire and the
      // other is a short, and a short wins.
      if (this.blob > 0) word = this.solder(word)
      if (this.waveDataLine >= 0)
        word = this.waveDataBus.read(
          word,
          this.waveDataLine,
          this.waveDataFault,
          this.busCut,
        )
      const s = word / WAVE_DATA_FULL
      this.waveOut = neg ? -s : s
    }
  }

  // The same pins with a RAM in the socket. Its words carry their own sign,
  // which a rewired sign line overrules.
  private fromRam(addr: number) {
    const cell = this.ram.table[addr]!
    const neg = this.signNeg < 0 ? cell < 0 : this.signNeg > 0
    let mag = Math.abs(cell)
    if (this.waveDataLine >= 0 || this.blob > 0) {
      let word = Math.round(mag * WAVE_DATA_FULL)
      if (this.blob > 0) word = this.solder(word)
      if (this.waveDataLine >= 0)
        word = this.waveDataBus.read(
          word,
          this.waveDataLine,
          this.waveDataFault,
          this.busCut,
        )
      mag = word / WAVE_DATA_FULL
    }
    return neg ? -mag : mag
  }

  // The blob, on one word. It sits on the pins from the least significant up,
  // because that is the end of the bus the solder can reach without bridging
  // the whole table: a touch of it is dirt riding on the sample, and all the
  // way across is eight pins holding one bit, which is the sine gone and the
  // shift register in its place. The pin at the edge of the blob is only
  // sometimes under it, so the sweep between those two is a sweep rather than
  // eight steps.
  private solder(word: number) {
    const reach = this.blob * WAVE_DATA_BITS
    const whole = Math.floor(reach)
    let mask = (1 << whole) - 1
    if (whole < WAVE_DATA_BITS && this.blobRng() < reach - whole)
      mask |= 1 << whole
    return this.hiss > 0 ? word | mask : word & ~mask
  }

  // The two channels the mode bit took. One is an ordinary pair of operators
  // tuned where ROM says; the other has had both its slots cut off from the
  // sine table and handed the shift register, which is why nothing here has a
  // pitch — what the frequency registers still decide on that one is how fast
  // the hi-hat's gate runs, and that is the whole difference between a tick and
  // a ring.
  private percussion(
    n: number,
    c: Channel,
    raced: boolean,
    wideOpen: boolean,
    pitch: number,
  ) {
    const key = this.regs[REG.keyBlock + n]!
    const fnum = this.regs[REG.fnumLo + n]! | ((key & 1) << 8)
    const inc =
      ((fnum / FNUM_FULL) * FNUM_HZ * OCTAVE[this.blockOn(key)]! * pitch) /
      this.sr
    const vol = this.volume(n)

    if (n === this.kitCh + 2)
      return this.tomCymbal(c, raced, wideOpen, inc, vol, pitch)
    if (n === this.kitCh) {
      if (c.car.stage === IDLE) return 0
      // The test bit races the envelope counter and nothing else. What an
      // operator is — its multiplier, its level, how much of itself it gets
      // back — is the patch's business either way, and no counter is involved
      // in any of it.
      const mod = this.bass.mod
      const car = this.bass.car
      this.stepEnv(c.mod, raced ? this.raceRates : mod)
      this.stepEnv(c.car, raced ? this.raceRates : car)
      this.advance(c.mod, inc * mod.mult, 0)
      const self = (c.mod.fb1 + c.mod.fb2) * mod.fb
      this.wavePhase = c.mod.phase + self
      this.wave(0)
      const ms = this.waveOut
      const modEnv = wideOpen ? 1 : c.mod.env
      const m = this.adderMask
        ? this.logMul(ms, modEnv * mod.level)
        : ms * modEnv * mod.level
      c.mod.fb2 = c.mod.fb1
      c.mod.fb1 = m
      this.advance(c.car, inc * car.mult, 0)
      this.wavePhase = c.car.phase + m * 2
      this.wave(0)
      const cs = this.waveOut
      const carEnv = wideOpen ? 1 : c.car.env
      return this.adderMask ? this.logMul(cs, carEnv * vol) : cs * carEnv * vol
    }

    // The shift register is clocked off this channel's own phase generator
    // rather than off the sample, which is what gives the hiss a colour instead
    // of being white: the bit holds between clocks, so the register these two
    // slots no longer use for a note still decides how coarse the noise is.
    // Wind it down and the kit turns into a rumble; wind it up and it turns
    // into sand. Nothing else on the chip makes that sweep.
    //
    // The two slots take it at different rates off the one divider, which is
    // the whole of why they do not sound alike: the hi-hat gets every bit, and
    // the snare latches one in eight and holds it, so the same register is sand
    // at one tap and a rattle at the other.
    this.noiseClock += inc * HAT_MULT
    while (this.noiseClock >= 1) {
      this.noiseClock -= 1
      this.hiss = this.noise.step()
    }
    this.snareClock += inc
    while (this.snareClock >= 1) {
      this.snareClock -= 1
      this.snareHiss = this.hiss
    }

    let out = 0
    let logged = 0
    if (c.car.stage !== IDLE) {
      // The snare. The die switches the table out rather than disconnecting it,
      // so a little of the operator's own phase is still in there — which is
      // why a real one is pitched rather than pure sand.
      this.stepEnv(c.car, raced ? this.raceRates : this.snareRates)
      this.advance(c.car, inc, 0)
      this.wavePhase = c.car.phase
      this.wave(0)
      const src = this.snareHiss * 0.75 + this.waveOut * 0.25
      const env = wideOpen ? 1 : c.car.env
      if (this.adderMask) logged += this.logMul(src, env * vol)
      else out += src * env
    }
    if (c.mod.stage !== IDLE) {
      // And the hi-hat, which is the same register gated off a phase eight
      // times up: what makes it metal rather than more sand.
      this.stepEnv(c.mod, raced ? this.raceRates : this.hatRates)
      this.advance(c.mod, inc * HAT_MULT, 0)
      this.wavePhase = c.mod.phase
      this.wave(0)
      const src = this.waveOut > 0 ? this.hiss : -this.hiss
      const env = wideOpen ? 1 : c.mod.env
      if (this.adderMask) logged += this.logMul(src, env * 0.7 * vol)
      else out += src * env * 0.7
    }
    return this.adderMask ? logged : out * vol
  }

  // The last channel at full width: the tom on one slot, a sine like the bass
  // drum's with nothing modulating it, and the cymbal on the other. The
  // cymbal has no sine and no shift register. It is a handful of phase bits
  // gated together, three off the hi-hat channel's phase generator next door
  // and two off its own, which is how the part made metal: the high bits beat
  // and the low ones alias into a hash, and the hi-hat's tuning is the
  // cymbal's.
  private tomCymbal(
    c: Channel,
    raced: boolean,
    wideOpen: boolean,
    inc: number,
    vol: number,
    pitch: number,
  ) {
    const hatKey = this.regs[REG.keyBlock + this.kitCh + 1]!
    const hatFnum =
      this.regs[REG.fnumLo + this.kitCh + 1]! | ((hatKey & 1) << 8)
    this.hatPhase =
      (this.hatPhase +
        ((hatFnum / FNUM_FULL) *
          FNUM_HZ *
          OCTAVE[this.blockOn(hatKey)]! *
          pitch) /
          this.sr) %
      1
    let out = 0
    let logged = 0
    if (c.mod.stage !== IDLE) {
      this.stepEnv(c.mod, raced ? this.raceRates : this.tomRates)
      this.advance(c.mod, inc, 0)
      this.wavePhase = c.mod.phase
      this.wave(0)
      const env = wideOpen ? 1 : c.mod.env
      if (this.adderMask) logged += this.logMul(this.waveOut, env * vol)
      else out += this.waveOut * env
    }
    if (c.car.stage !== IDLE) {
      this.stepEnv(c.car, raced ? this.raceRates : this.cymbalRates)
      this.advance(c.car, inc, 0)
      const hh = (this.hatPhase * SINE_STEPS) | 0
      const tc = (c.car.phase * SINE_STEPS) | 0
      const metal =
        ((((hh >> 2) ^ (hh >> 7)) | (hh >> 3)) ^ (tc >> 3) ^ (tc >> 5)) & 1
      const src = metal ? CYMBAL_LEVEL : -CYMBAL_LEVEL
      const env = wideOpen ? 1 : c.car.env
      if (this.adderMask) logged += this.logMul(src, env * vol)
      else out += src * env
    }
    return this.adderMask ? logged : out * vol
  }

  // The LFO, one step on. Both counters run whether or not any operator is
  // listening — there is no enable anywhere on the die, only a pair of bits per
  // patch deciding who is soldered to the result — so a note that arrives finds
  // the wobble already somewhere rather than starting it.
  //
  // Skipping the LFO's divider with a test bit, for tremolo near 3.7 kHz and
  // vibrato near 6.4 kHz, was tried: with both wired the sakura stem read
  // 0.001 flat with 0.0004 of its power in the air band.
  private stepLfo() {
    const clockFactor = this.dieClock
    this.amPhase = (this.amPhase + (AM_HZ * clockFactor) / this.sr) % 1
    this.vibPhase = (this.vibPhase + (VIB_HZ * clockFactor) / this.sr) % 1
    this.amGain = AM_GAIN[(Math.abs(this.amPhase - 0.5) * 126) | 0]!
    this.vibFactor = VIB_FACTOR[(this.vibPhase * 8) | 0]!
  }

  // The shift register's own clock, for a chip whose percussion bank is not
  // switched over. The bank's slot runs the register when the mode bit is set
  // and nothing runs it when the bit is clear — which is the gate the blob is
  // there to take off, so the divider the bank would have used runs it here
  // instead. One register and one clock either way, and the rail drags this one
  // like everything else on the die: starve the board and the sand turns into
  // a rumble.
  private stepNoise() {
    const clockFactor = this.dieClock
    this.blobClock += (NOISE_HZ * clockFactor) / this.sr
    while (this.blobClock >= 1) {
      this.blobClock -= 1
      this.hiss = this.noise.step()
    }
  }

  private rotStep(rate: number) {
    const r = LIVE_REGS[(this.faultRng() * LIVE_REGS.length) | 0]!
    const age = (this.now - this.writtenAt[r]!) / this.sr
    const chance =
      ((rate * ROT_FLIPS_PER_SEC * LIVE_REGS.length) / this.sr) *
      (1 - Math.exp(-age / ROT_HOLD_SECS))
    if (this.faultRng() < chance) {
      const before = this.regs[r]!
      this.regs[r] = before ^ (1 << ((this.faultRng() * 8) | 0))
      if (!this.keyLifted) this.landed(r, before)
    }
  }

  private stepHeat(heat: number) {
    if (this.tripped) {
      this.temp -= this.temp / (COOL_SECS * this.sr)
      if (this.temp < this.restartAt) {
        this.tripped = false
        this.powerUp()
      }
    } else if (heat <= 0) {
      this.temp -= this.temp / (COOL_SECS * this.sr)
      if (this.temp < COLD) this.temp = 0
    } else {
      this.temp +=
        (heat * HEAT_PER_SEC * (HEAT_IDLE + Math.abs(this.held))) / this.sr
      if (this.temp > this.tripAt) {
        this.tripped = true
        this.tripAt = TRIP_LOW + this.faultRng() * TRIP_SPAN
        this.restartAt = RESTART_LOW + this.faultRng() * RESTART_SPAN
      }
    }
  }

  // A wire from the floor comparator back to key-on was tried as a bass bend:
  // patches that sustain at 0 dB never fall to the trip, and the sakura stem
  // kept 0.12 of its level under 120 Hz at every setting. Clocking the
  // envelope counter off one carrier's wraps was tried too: the stem kept 0.11
  // under 120 Hz, and every envelope stopped while the clocking voice was idle.
  private stepEnv(op: Op, r: Rates) {
    switch (op.stage) {
      case ATTACK:
        op.env += (1.02 - op.env) * r.attack
        if (op.env >= 1) {
          op.env = 1
          op.stage = DECAY
        }
        break
      case DECAY:
        op.env *= r.decay
        if (op.env <= r.sustain)
          op.stage = r.sustained && !op.unheld ? SUSTAIN : RELEASE
        break
      case RELEASE:
        op.env *= r.release
        if (op.env < ENV_FLOOR) {
          op.env = 0
          op.stage = IDLE
        }
        break
    }
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const aged = io.n / ctx.sr
    this.dataBus.age(aged)
    this.addrBus.age(aged)
    this.waveBus.age(aged)
    this.waveDataBus.age(aged)
    this.patchBus.age(aged)
    this.patchDataBus.age(aged)
    this.expBus.age(aged)
    this.incBus.age(aged)
    const level = p[IDX.fmLevel]!
    const voice = Math.round(p[IDX.fmVoice]!)
    const brightKnob = p[IDX.fmBright]!
    const fbKnob = Math.round(p[IDX.fmFeedback]!)
    const panel = this.panel
    panel.bright = Math.min(brightKnob, 1)
    panel.fb = Math.min(fbKnob, FB_REGISTER_MAX)
    panel.lfo = Math.round(p[IDX.fmLfo]!)
    panel.modRatio = Math.round(p[IDX.fmModRatio]!)
    panel.carRatio = Math.round(p[IDX.fmCarRatio]!)
    panel.modDecay = Math.round(p[IDX.fmModDecay]!)
    const bay = ctx.mod
    this.dataLine =
      hop(p[IDX.fmDataLine]!, DATA_WIDTH + 1, bay.read(DEST.fmDataLine)) - 1
    this.dataFault = hop(
      p[IDX.fmDataFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmDataFault),
    )
    this.addrLine =
      hop(p[IDX.fmAddrLine]!, ADDR_WIDTH + 1, bay.read(DEST.fmAddrLine)) - 1
    this.addrFault = hop(
      p[IDX.fmAddrFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmAddrFault),
    )
    this.busCut = p[IDX.fmBusCut]!
    this.strobe = p[IDX.fmStrobe]!
    this.waveLine =
      hop(p[IDX.fmWaveLine]!, SINE_BITS + 1, bay.read(DEST.fmWaveLine)) - 1
    this.waveFault = hop(
      p[IDX.fmWaveFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmWaveFault),
    )
    this.waveDataLine =
      hop(
        p[IDX.fmWaveDataLine]!,
        WAVE_DATA_BITS + 1,
        bay.read(DEST.fmWaveDataLine),
      ) - 1
    this.waveDataFault = hop(
      p[IDX.fmWaveDataFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmWaveDataFault),
    )
    this.patchLine =
      hop(
        p[IDX.fmPatchLine]!,
        PATCH_ADDR_LINES + 1,
        bay.read(DEST.fmPatchLine),
      ) - 1
    this.patchFault = hop(
      p[IDX.fmPatchFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmPatchFault),
    )
    this.patchDataLine =
      hop(
        p[IDX.fmPatchDataLine]!,
        PATCH_DATA_LINES + 1,
        bay.read(DEST.fmPatchDataLine),
      ) - 1
    this.patchDataFault = hop(
      p[IDX.fmPatchDataFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmPatchDataFault),
    )
    // And the fault's own two: how far through the trace it went, and how far
    // across the pins the solder ran. Read per block like everything else here,
    // except the blob, which is a sound rather than a setting and takes its
    // wire per sample down in the loop.
    const modCut = bay.read(DEST.fmBusCut)
    const modBlob = bay.read(DEST.fmNoiseBlob)
    if (modCut) this.busCut = clamp01(this.busCut + modCut[0]!)
    const baseBlob = p[IDX.fmNoiseBlob]!
    this.dacSlot =
      hop(p[IDX.fmDacSlot]!, N_CH + 1, bay.read(DEST.fmDacSlot)) - 1
    this.bodge = hop(p[IDX.fmBodge]!, N_CH + 1, bay.read(DEST.fmBodge)) - 1
    this.bodgeR = hop(p[IDX.fmBodgeR]!, N_CH + 1, bay.read(DEST.fmBodgeR)) - 1
    this.bodged = this.bodge >= 0 || this.bodgeR >= 0
    const baseSlip = p[IDX.fmDacSlip]!
    const alloc = hop(p[IDX.fmAlloc]!, N_CH + 2, bay.read(DEST.fmAlloc))
    this.stuckCh = alloc > N_CH ? -1 : alloc - 1
    this.stacked = alloc > N_CH
    const taps = this.stacked ? STACK_TAPS[Math.round(p[IDX.fmStack]!)]! : null
    for (let n = 0; n < N_CH; n++) this.taps[n] = taps ? taps[n]! : 1
    const adder = hop(
      p[IDX.fmAdder]!,
      ADDER_BITS.length,
      bay.read(DEST.fmAdder),
    )
    this.expLine =
      hop(p[IDX.fmExpLine]!, EXP_LINES + 1, bay.read(DEST.fmExpLine)) - 1
    this.expFault = hop(
      p[IDX.fmExpFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmExpFault),
    )
    this.adderMask =
      adder > 0
        ? (1 << ADDER_BITS[adder]!) - 1
        : this.expLine >= 0
          ? UNWRAPPED
          : 0
    this.toyBits = hop(p[IDX.fmToyBus]!, 9, bay.read(DEST.fmToyBus))
    const toy = ctx.toy
    const micOnBus = micInto(p, ctx, MIC.glintBus)
    const modSlip = bay.read(DEST.fmDacSlip)
    const baseRot = p[IDX.fmRot]!
    const modRot = bay.read(DEST.fmRot)
    const baseHeat = p[IDX.fmHeat]!
    const modHeat = bay.read(DEST.fmHeat)
    const baseRing = p[IDX.fmRing]!
    const modRing = bay.read(DEST.fmRing)
    this.incLine =
      hop(p[IDX.fmIncLine]!, PHASE_BITS + 1, bay.read(DEST.fmIncLine)) - 1
    this.incFault = hop(
      p[IDX.fmIncFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.fmIncFault),
    )
    this.carry =
      hop(p[IDX.fmCarry]!, CARRY_LINES + 1, bay.read(DEST.fmCarry)) - 1
    this.phaseFault = this.incLine >= 0 || this.carry >= 0
    const baseSkew = p[IDX.fmSkew]!
    const modSkew = bay.read(DEST.fmSkew)
    const baseWire = p[IDX.fmPitchWire]!
    const modWire = bay.read(DEST.fmPitchWire)
    this.signTap =
      hop(p[IDX.fmSign]!, SIGN_TAPS.length, bay.read(DEST.fmSign)) - 1
    const baseBounce = p[IDX.fmGroundLoop]!
    const modBounce = bay.read(DEST.fmGroundLoop)
    this.selfBits = hop(p[IDX.fmSelfBus]!, 9, bay.read(DEST.fmSelfBus))
    this.latchFrom =
      hop(p[IDX.fmLatch]!, LATCH_CLOCKS.length, bay.read(DEST.fmLatch)) - 1
    const blockShort = Math.round(p[IDX.fmBlockShort]!)
    this.blockAnd = 7
    this.blockOr = 0
    const keyLoop = p[IDX.fmKeyLoop]!
    const chainDepth = p[IDX.fmEnvChain]!
    const chainTrip =
      chainDepth > 0
        ? CHAIN_TRIP_TOP *
          Math.pow(ENV_FLOOR / CHAIN_TRIP_TOP, (1 - chainDepth) ** 2)
        : 0
    this.blob = baseBlob
    const rail = this.power.pick(p[IDX.fmSupply]!)
    const railAmp = rail.ampFactor
    const lengthSamples = Math.round(p[IDX.fmLength]! * this.sr)

    const drumMask = voiceMask(Math.round(p[IDX.fmStruck]!))
    // The kit's notes are the wire's choice rather than anybody's, so the key
    // line's matrix gets them too — a riff off a drum pattern in whatever key
    // the rest of the board is in.
    const keyScale = Math.round(p[IDX.keyScale]!)
    const keyRoot = Math.round(p[IDX.keyRoot]!)
    // The jumper off the toy's gate. Cut it and the chip stops hearing the
    // keyboard next door — its own keys, the kit's lines and the effect ROM are
    // all still soldered where they were.
    const lineKeys = ctx.trig.keyLine(p[IDX.fmKeyGate]!)
    const lineHeld = ctx.trig.heldLine(p[IDX.fmKeyGate]!)
    const sings = Math.round(p[IDX.monoSeqTo]!) === SEQ_TO_FM

    const modCold = bay.read(DEST.fmColdBoot)
    const cold = p[IDX.fmColdBoot]! + (modCold ? modCold[0]! : 0) > 0.5
    if (cold && !this.cold) {
      this.cold = true
      this.powerUp()
    }
    this.cold = cold
    const rebooted = this.power.rebooted()
    if (rebooted) {
      this.queued.length = 0
      this.powerUp()
    }

    const base =
      this.heldEffect >= 0 ? this.heldEffect : Math.round(p[IDX.fmEffect]!) - 1
    const sfxWire = Math.round(p[IDX.fmSfxWire]!)
    const holdSamples = Math.max(Math.round(p[IDX.fmSfxHold]! * this.sr), 1)
    this.wirePick = Math.round(p[IDX.fmSfxPick]!)
    const stuck = sfxWire === WIRE_STUCK
    if (stuck !== this.wireStuck) {
      this.wireStuck = stuck
      if (stuck) this.wirePress(holdSamples)
      else this.wireLeft = 0
    }
    if (rebooted && sfxWire === WIRE_REBOOT) this.wirePress(holdSamples)
    const wireMask = voiceMask(sfxWire < WIRE_TOY ? sfxWire : 0)
    const wireToy = sfxWire === WIRE_TOY
    const effect = this.wireEffect >= 0 ? this.wireEffect : base
    if (effect !== this.effect) this.setEffect(effect)
    let script = EFFECTS[this.effect]

    // The rhythm button. An effect and the kit want the same channels and the
    // effect asked first, so pressing one puts the other down — which is the
    // arithmetic of four voices and no more, not a rule anybody wrote.
    const rhythm = p[IDX.fmRhythm]!
    const wantKit = rhythm > 0.5 && this.effect < 0
    const kitCh = rhythm > 1.5 ? FULL_KIT_CH : RHYTHM_CH
    if (wantKit !== this.kitOn || kitCh !== this.kitCh) {
      this.kitOn = wantKit
      this.kitCh = kitCh
      this.sendRhythm(wantKit)
    }
    // What the die is actually doing, which is a different question: the button
    // is on the panel and the mode bit is in the register file, and everything
    // between them is wire.
    const kit = (this.regs[REG.rhythm]! & RHY.on) !== 0
    this.kitMode = kit

    // A driver with an effect running does not re-select the melody instrument
    // behind it. The script owns the patch registers until the button comes up,
    // and letting it go is what sends the voice again — so a knob moved while a
    // bird is calling is a knob nothing acts on until the calling stops. Send it
    // anyway and it lands on top of the effect's own patch, which is the whole
    // sound of the effect: the feedback the weather is made of never arrives.
    const sent = this.sent
    if (
      voice !== this.sentVoice ||
      panel.bright !== sent.bright ||
      panel.fb !== sent.fb ||
      panel.lfo !== sent.lfo ||
      panel.modRatio !== sent.modRatio ||
      panel.carRatio !== sent.carRatio ||
      panel.modDecay !== sent.modDecay
    ) {
      this.sentVoice = voice
      sent.bright = panel.bright
      sent.fb = panel.fb
      sent.lfo = panel.lfo
      sent.modRatio = panel.modRatio
      sent.carRatio = panel.carRatio
      sent.modDecay = panel.modDecay
      if (this.effect < 0) this.sendVoice(voice, panel)
    }

    const modBright = ctx.mod.read(DEST.fmBright)
    const bright = modBright
      ? Math.min(
          Math.max(brightKnob + modBright[0]!, 0),
          Math.max(brightKnob, 1),
        )
      : brightKnob
    if (this.effect < 0 && (modBright || this.laneBright >= 0)) {
      const byte = brightened(
        (PATCH_BYTES[voice] ?? PATCH_BYTES[0]!)[REG.modLevel]!,
        Math.min(bright, 1),
      )
      if (byte !== this.laneBright) this.write(REG.modLevel, byte)
      this.laneBright = modBright ? byte : -1
    }

    const boosted = this.effect < 0
    const fbBoost =
      boosted && fbKnob > FB_REGISTER_MAX ? 2 ** (fbKnob - FB_REGISTER_MAX) : 1
    const indexBoost = boosted && bright > 1 ? INDEX_BOOST ** (bright - 1) : 1

    // Two crystals: the chip's, which everything on the die counts off, and the
    // processor's, which every timer the driver keeps counts off.
    const chipX = p[IDX.fmClockX]!
    const cpuX = p[IDX.fmCpuClockX]!
    const modChipX = bay.read(DEST.fmClock)
    const modCpuX = bay.read(DEST.fmCpuClock)
    this.crystal = modChipX ? chipX * laneOctaves(modChipX[0]!) : chipX
    this.readPatch(rail.clockFactor)
    if (kit) this.readKit(rail.clockFactor)
    // The keys, before the block.
    for (const q of this.queued)
      this.keyOn(q.note, q.held ? 0 : lengthSamples, q.vol)
    this.queued.length = 0
    const { drive, makeup } = dacGains(p[IDX.fmDrive]!)
    const ramKnob = p[IDX.fmWaveRam]!
    // The kit runs ahead of this chip, so its output and its hits are both this
    // block's.
    const hits = ctx.trig.bitsNow
    const drums = ramKnob > 0 ? ctx.trig.outs[KIT_TAP]! : null
    if (drums) this.ram.leak(ramKnob, io.n)
    else this.ram.clear()
    let load = 0

    for (let i = 0; i < io.n; i++) {
      const xtal = modChipX ? chipX * laneOctaves(modChipX[i]!) : chipX
      const cpu = modCpuX ? cpuX * laneOctaves(modCpuX[i]!) : cpuX
      this.dieClock = rail.clockFactor * xtal
      this.stepLfo()
      if (drums) this.ram.write(drums[i]!, hits[i]! !== 0)
      if (this.toyBits > 0) this.toyOnBus(toy[i]!)
      if (micOnBus) this.micOnBus(micOnBus[i]!)
      if (this.selfBits > 0) this.selfOnBus(this.held)
      if (keyLoop > 0 || this.keyLifted) this.keyLine(keyLoop)
      if (modBlob) this.blob = clamp01(baseBlob + modBlob[i]!)
      if (this.blob > 0 && !kit) this.stepNoise()

      // The effect ROM, running. Its rate is the CPU's crystal, which the rail
      // does not reach, so the gesture keeps its own time however far the rail
      // has dragged the chip it is writing to — which is the whole sound of it:
      // a bird call in tempo, driving a synthesiser that has been told nonsense.
      if (
        (wireMask && Math.round(ctx.trig.drumBits[i]!) & wireMask) ||
        (wireToy && ctx.trig.key[i]! !== 0)
      ) {
        this.wirePress(holdSamples)
        script = EFFECTS[this.effect]
      } else if (this.wireEffect >= 0 && --this.wireLeft <= 0) {
        this.wireRelease(holdSamples, base)
        script = EFFECTS[this.effect]
      }
      if (script) {
        this.effectClock += (script.hz * cpu) / this.sr
        while (this.effectClock >= 1) {
          this.effectClock -= 1
          const tick = this.effectTick++
          script.run(this.cpu, tick, tick / script.hz)
        }
      }

      // The key line the toy brings out, which is every note anything on this
      // board strikes: the demo song, your hands, a controller, or a drum hit
      // that came back round. Somebody soldered it onto this chip's key input,
      // so the two boxes play the same part.
      //
      // A gate carries a level as well as an edge, and the driver reads it: a
      // key with a hand still on it is a note nothing has to guess the length
      // of, so the processor holds it and writes the key back up when the hand
      // comes off. Everything else on that wire — the ROM's tune, a drum hit
      // through the patch — is an edge and nothing more, and an edge is where
      // *Note length* comes in.
      const sung = sings ? ctx.trig.seq.key[i]! : 0
      if (sung !== 0) this.keyOn(sung - KEY_BIAS, lengthSamples, 0, true)
      const struck = lineKeys ? lineKeys[i]! : 0
      if (struck !== 0) {
        this.keyOn(
          struck - KEY_BIAS,
          lineHeld[i]! > 0 ? 0 : lengthSamples,
          0,
          true,
        )
        // With the bank switched over there is a bass drum sitting on the
        // channel the note would have had, and a driver asked for rhythm puts
        // it under every note — which is the whole of what the button was for.
        if (kit) this.keyDrum(RHY.bass)
      }

      // And the kit's own lines, for whoever clipped them on here as well. The
      // kit is wired behind this chip in the source order, so what arrives is
      // last block's hits — 2.7 ms, which is under the resolution of a trigger
      // line and nowhere near the resolution of a drum machine.
      if (drumMask !== 0) {
        const bits = Math.round(ctx.trig.drumBits[i]!) & drumMask
        if (bits !== 0) {
          const vol = Math.round((1 - ctx.trig.drumGain[i]! / ACCENT_GAIN) * 3)
          for (let v = 0; v < N_DRUM_VOICES; v++) {
            if ((bits & (1 << v)) === 0) continue
            // A trigger line carries a strike and nothing else, so what it
            // becomes is decided at this end. With the bank switched over there
            // is somewhere for a strike to go as a strike, and the kit next
            // door lands on the kit on the die — otherwise it has to come out
            // as a note, which is the wire's own choice of one.
            if (kit)
              this.keyDrum(
                (this.kitCh === FULL_KIT_CH ? FULL_KIT_KEYS : DRUM_KEYS)[v]!,
              )
            else
              this.keyOn(
                snap(DRUM_NOTES[v]!, keyScale, keyRoot),
                lengthSamples,
                Math.max(vol, 0),
              )
          }
        }
      }

      // The test register, read down here with the operators rather than up
      // with the patch, because what it switches is the counters and the latch
      // themselves and those run at the sample.
      const test = this.regs[REG.test]!
      const wideOpen = (test & TEST.envMax) !== 0
      const raced = (test & TEST.envRace) !== 0

      this.now++
      const rot = modRot ? clamp01(baseRot + modRot[i]!) : baseRot
      const heat = modHeat ? clamp01(baseHeat + modHeat[i]!) : baseHeat
      const ring = modRing ? clamp01(baseRing + modRing[i]!) : baseRing
      if (heat > 0 || this.temp > 0) this.stepHeat(heat)
      const warm = this.temp * this.temp
      const hot = warm * warm
      const rotRate = rot * rot * rot * rot + hot * hot * HEAT_ROT
      if (rotRate > 0) this.rotStep(rotRate)
      const ringIn = ring * RING_CYCLES

      let sum = 0
      this.lift = 0
      this.liftR = 0
      if (blockShort > 0) this.shortBlocks(blockShort > 1)
      const pitch = rail.pitchFactor * xtal
      const skew = modSkew ? clamp01(baseSkew + modSkew[i]!) : baseSkew
      const wire =
        ((modWire ? clamp01(baseWire + modWire[i]!) : baseWire) *
          PITCH_WIRE_HZ *
          pitch) /
        this.sr
      if (skew > 0) this.fillSlots(pitch)
      const slip = modSlip ? clamp01(baseSlip + modSlip[i]!) : baseSlip
      const bounceDepth = modBounce
        ? clamp01(baseBounce + modBounce[i]!)
        : baseBounce
      if (bounceDepth > 0)
        this.ground = flushDenormal(
          this.ground + this.groundLp * (this.held - this.ground),
        )
      const bounce = bounceDepth * BOUNCE_DEPTH * this.ground
      const slotted = this.dacSlot >= 0 || slip > 0
      if (slotted) this.slotOut.fill(0)
      for (let n = 0; n < N_CH; n++) {
        const c = this.ch[n]!
        // The CPU coming back to write the key up. Whether that write does
        // anything is between it and the wires.
        if (c.offIn > 0 && (c.offIn -= cpu) <= 0) this.keyOff(n)
        if (kit && n >= this.kitCh) {
          const carOn = c.car.stage !== IDLE
          const modOn = n > this.kitCh && c.mod.stage !== IDLE
          const v = this.percussion(n, c, raced, wideOpen, pitch)
          if (
            chainTrip > 0 &&
            ((carOn && fallenUnder(c.car, chainTrip)) ||
              (modOn && fallenUnder(c.mod, chainTrip)))
          )
            this.strikeNext(n, c)
          if (this.bodged) sum += this.tap(n, v)
          else sum += v
          if (slotted) this.slotOut[n] = v
          continue
        }
        if (c.car.stage === IDLE) continue

        // Frequency straight back out of the registers rather than off the note
        // that was asked for, so a byte that landed wrong is a pitch that comes
        // out wrong.
        const key = this.regs[REG.keyBlock + n]!
        const fnum = this.regs[REG.fnumLo + n]! | ((key & 1) << 8)
        const block = this.blockOn(key)
        // Dropping the block an octave per halving of the envelope was tried:
        // the drops land in the quiet tail, and a bell kept 0.46 of its level
        // under 120 Hz against 0.39 clean.
        const hz =
          (fnum / FNUM_FULL) * FNUM_HZ * OCTAVE[block]! * pitch * this.taps[n]!

        const { mod, car } = this.chRates[n]!
        this.stepEnv(c.mod, raced ? this.raceRates : mod)
        this.stepEnv(c.car, raced ? this.raceRates : car)
        if (chainTrip > 0 && fallenUnder(c.car, chainTrip))
          this.strikeNext(n, c)
        // Wide open is not a loud envelope, it is no envelope: the stages go on
        // running underneath, so notes still start and still end — they simply
        // stop having a shape between the two.
        //
        // Key scaling and the tremolo ride on top of whatever is left, because
        // neither is an envelope: one is what the octave costs an operator and
        // the other is a counter nothing on this chip can address, and both go
        // on taking level from a note whose envelope has stopped having a shape.
        //
        // Two envelope skews were tried. With each operator on the envelope of
        // the slot before, the modulators fell silent and the sakura stem's
        // centroid dropped from 1.67 kHz to 0.49 kHz at 0.00001 flat. With each
        // channel on the envelopes of the channel before, the stem lost 0.29 of
        // its level and the kit board read 0.48 under 120 Hz. A fault on the
        // seven-bit attenuation word was tried as well: the 6 dB and 24 dB
        // lines to ground deviated 0.31 and 0.37 on the stem, and to +V they
        // left 0.56 and 0.08 of its level.
        const modAm = mod.am ? this.amGain : 1
        const carAm = car.am ? this.amGain : 1
        const modEnv =
          (wideOpen ? 1 : c.mod.env) * kslGain(mod.ksl, block, fnum) * modAm
        const carEnv =
          (wideOpen ? 1 : c.car.env) * kslGain(car.ksl, block, fnum) * carAm

        const inc = hz / this.sr
        // The vibrato is one staircase for the die, so two operators wired to
        // it step together and stay in ratio. An operator wired to it against
        // one that is not is the pair coming apart and going back, which is the
        // only detune anywhere on a chip that has no detune register.
        let modStep = inc * mod.mult * (mod.vib ? this.vibFactor : 1)
        let carStep = inc * car.mult * (car.vib ? this.vibFactor : 1)
        if (skew > 0) {
          if (this.skewRng() < skew) carStep = modStep
          if (this.skewRng() < skew)
            modStep = n === 0 ? this.lastSlotInc : this.slotInc[2 * n - 1]!
        }
        if (
          this.phaseFault
            ? this.advance(c.mod, modStep, 0)
            : turn(c.mod, modStep)
        )
          c.mod.wraps++
        const self = (c.mod.fb1 + c.mod.fb2) * mod.fb * fbBoost
        this.wavePhase = c.mod.phase + self + ringIn * this.ringLatch + bounce
        if (this.signTap >= 0) this.signNeg = this.signOf(c.mod)
        this.wave(mod.half)
        const ms = this.waveOut
        const m = this.adderMask
          ? this.logMul(ms, modEnv * mod.level)
          : ms * modEnv * mod.level
        c.mod.fb2 = c.mod.fb1
        c.mod.fb1 = m

        const carWrapped =
          this.phaseFault || wire > 0
            ? this.advance(c.car, carStep, wire * m)
            : turn(c.car, carStep)
        // A wrap resetting the other channels' phases, and a wrap kicking the
        // next channel's phase, were tried as bass bends: they moved the
        // sakura stem's share under 120 Hz from 0.12 to 0.14 and 0.26.
        if (carWrapped) {
          c.car.wraps++
          if (n === this.latchFrom) this.latchDue = true
        }
        // The modulator's swing in carrier cycles: what makes it an FM chip and
        // not two oscillators.
        this.wavePhase = c.car.phase + m * 2 * indexBoost + bounce
        if (this.signTap >= 0) this.signNeg = this.signOf(c.car)
        this.wave(car.half)
        this.signNeg = -1
        const cs = this.waveOut
        const v = this.adderMask
          ? this.logMul(cs, carEnv * this.volume(n))
          : cs * carEnv * this.volume(n)
        if (ringIn > 0) this.ringLatch = cs * carEnv
        if (this.bodged) sum += this.tap(n, v)
        else sum += v
        if (slotted) this.slotOut[n] = v
      }
      this.lastSlotInc = this.slotInc[2 * N_CH - 1]!
      if (slotted) sum = this.dac(slip)

      // One small output stage for four voices, as ever on a board like this,
      // and the latch in front of it — the last place on the chip a test bit
      // can reach. A latch that only takes every other slot holds through the
      // one it missed, and a sign line held is everything below the line folded
      // back over it.
      if (
        ((test & TEST.dacSkew) === 0 || (i & 1) === 0) &&
        (this.latchFrom < 0 || this.latchDue || this.unclocked(kit))
      ) {
        this.latchDue = false
        const word = (softclip(sum * drive) / drive) * makeup
        this.held = test & TEST.dacSign ? Math.abs(word) : word
      }
      const out = this.tripped ? 0 : this.held * railAmp * level * 0.3
      load += Math.abs(out)
      if (this.bodged) {
        const jack = this.tripped ? 0 : (makeup * railAmp * level * 0.3) / drive
        const left = jack * softclip(this.lift * drive)
        const right = jack * softclip(this.liftR * drive)
        load += Math.abs(left) + Math.abs(right)
        io.l[i]! += out + left
        io.r[i]! += out + right
      } else {
        io.l[i]! += out
        io.r[i]! += out
      }
    }
    rail.drawing += load / io.n
    ctx.regs.set(this.regs)
  }

  private advance(op: Op, inc: number, push: number) {
    const step =
      (this.incLine < 0
        ? inc
        : this.incBus.read(
            Math.min(Math.round(inc * PHASE_FULL), PHASE_TOP),
            this.incLine,
            this.incFault,
            this.busCut,
          ) / PHASE_FULL) + push
    const was = op.phase
    if (this.carry < 0) op.phase = wrap(was + step)
    else {
      const below = (2 << this.carry) - 1
      const acc = Math.floor(op.phase * PHASE_FULL) & PHASE_TOP
      const word = Math.round(step * PHASE_FULL)
      op.phase =
        ((((acc & below) + (word & below)) & below) |
          (((acc & ~below) + (word & ~below)) & PHASE_TOP)) /
        PHASE_FULL
    }
    return crossed(was, op.phase, step)
  }

  private unclocked(kit: boolean) {
    return (
      this.ch[this.latchFrom]!.car.stage === IDLE ||
      (kit && this.latchFrom >= this.kitCh)
    )
  }

  private signOf(op: Op) {
    return this.signTap < SIGN_DIVIDERS
      ? (op.wraps >> this.signTap) & 1
      : this.lastHalf
        ? 1
        : 0
  }

  private fillSlots(pitch: number) {
    for (let n = 0; n < N_CH; n++) {
      const key = this.regs[REG.keyBlock + n]!
      const fnum = this.regs[REG.fnumLo + n]! | ((key & 1) << 8)
      const inc =
        ((fnum / FNUM_FULL) *
          FNUM_HZ *
          OCTAVE[this.blockOn(key)]! *
          pitch *
          this.taps[n]!) /
        this.sr
      const { mod, car } = this.chRates[n]!
      this.slotInc[2 * n] = inc * mod.mult * (mod.vib ? this.vibFactor : 1)
      this.slotInc[2 * n + 1] = inc * car.mult * (car.vib ? this.vibFactor : 1)
    }
  }

  // The four slots through the one converter. A stuck counter sends one
  // channel's sample in every slot; a slipping one reads a slot twice and skips
  // the next.
  private dac(slip: number) {
    const out = this.slotOut
    if (this.dacSlot >= 0 && !this.bodged) return N_CH * out[this.dacSlot]!
    const rate = 1 - SLIP_MAX * slip * slip
    let sum = 0
    for (let s = 0; s < N_CH; s++) {
      const v =
        this.dacSlot >= 0 ? out[this.dacSlot]! : out[Math.floor(this.slotPos)]!
      sum += this.bodged ? this.tap(s, v) : v
      if (this.dacSlot < 0) this.slotPos = (this.slotPos + rate) % N_CH
    }
    return sum
  }

  private tap(slot: number, v: number) {
    const left = slot === this.bodge
    const right = slot === this.bodgeR
    if (left) this.lift = v
    if (right) this.liftR = v
    return left || right ? 0 : v
  }

  // One operator's output through the log domain: two attenuations added on
  // an adder this.adderMask wide, then across the exp table's wires and back
  // through the table.
  private logMul(s: number, gain: number) {
    if (s === 0 || gain <= 0) return 0
    const sum = (attOf(Math.abs(s)) + attOf(gain)) & this.adderMask
    const att =
      this.expLine < 0
        ? sum
        : this.expBus.read(
            Math.min(sum, EXP_TOP),
            this.expLine,
            this.expFault,
            this.busCut,
          )
    const out = EXP_TABLE[att & (ATT_STEPS - 1)]! / (1 << (att >> 8))
    return s < 0 ? -out : out
  }

  private volume(n: number) {
    return VOLUME[this.regs[REG.instVol + n]! & 0x0f]!
  }

  /** What the percussion bank's register holds, for a test to read. The button
      is on the panel and the bit is in the register file, and the whole of the
      bend is that those two can disagree. */
  rhythmReg() {
    return this.regs[REG.rhythm]!
  }

  /** The eight patch bytes as they currently stand, for a test to read. */
  patchRegs() {
    return this.regs.slice(0, PATCH_BYTES[0]!.length)
  }

  /** Which instrument each channel is on, off the top of its volume register.
      The driver writes zero there with every note it sends, so anything else
      is a number the wires put in. */
  instRegs() {
    return Array.from(
      { length: N_CH },
      (_, n) => this.regs[REG.instVol + n]! >> 4,
    )
  }

  /** The test register, which only a test can read. */
  testReg() {
    return this.regs[REG.test]!
  }

  thermalTrip() {
    return this.tripped
  }

  panic() {
    this.queued.length = 0
    this.heldEffect = -1
    this.wireEffect = -1
    this.wireStuck = false
    this.temp = 0
    this.tripped = false
    this.ram.clear()
    this.tripAt = TRIP_LOW + TRIP_SPAN / 2
    this.restartAt = RESTART_LOW
    this.faultRng = mulberry32(FAULT_SEED)
    this.skewRng = mulberry32(SKEW_SEED)
    this.powerUp()
  }

  // A power cycle. Cold, the register file comes up as whatever the die felt
  // like and a channel whose key bit came up set is already sounding. The
  // driver's patch write clears the patch, test and rhythm registers, and a
  // channel's own registers stay garbage until a note lands on it.
  private powerUp() {
    this.regs.fill(0)
    this.effect = -1
    this.effectTick = 0
    this.effectClock = 0
    this.cpu.s.fill(0)
    this.cpu.rng = mulberry32(EFFECT_SEED)
    for (const c of this.ch) {
      clear(c.mod)
      clear(c.car)
      c.offIn = 0
      c.gated = false
    }
    this.noise.reset()
    this.blobRng = mulberry32(BLOB_SEED)
    this.blobClock = 0
    this.amPhase = 0
    this.vibPhase = 0
    this.amGain = 1
    this.vibFactor = 1
    this.hiss = 0
    this.snareHiss = 0
    this.noiseClock = 0
    this.snareClock = 0
    this.kitOn = false
    this.hatPhase = 0
    this.dataBus.reset()
    this.addrBus.reset()
    this.waveBus.reset()
    this.waveDataBus.reset()
    this.patchBus.reset()
    this.patchDataBus.reset()
    this.expBus.reset()
    this.held = 0
    this.slotPos = 0.5
    this.addrLatch.reset()
    this.sentVoice = -1
    this.sent.bright = -1
    this.laneBright = -1
    this.writtenAt.fill(this.now)
    this.ringLatch = 0
    this.incBus.reset()
    this.lastSlotInc = 0
    this.lastHalf = 0
    this.selfHeld = 0
    this.ground = 0
    this.latchDue = false
    this.keyCap = 0
    this.keyLifted = false
    if (!this.cold) return
    for (let r = 0; r < N_REGS; r++)
      this.regs[r] = Math.floor(this.bootRng() * 256)
    for (let n = 0; n < N_CH; n++)
      if (this.regs[REG.keyBlock + n]! & KEY_ON) this.attack(n)
  }
}
