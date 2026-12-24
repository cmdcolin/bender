import { ACCENT_GAIN } from '../../drums.ts'
import { IDX } from '../../engine/params.ts'
import { TUNE_LANES } from '../../tune.ts'
import { Bus, cross, FAULT_NAMES } from '../bus.ts'
import { DEST, hop } from '../modbus.ts'
import { GLINT_REGS, type Ctx, type Stage, type StereoBlock } from '../stage.ts'
import { SupplyTap, type Supplies } from '../supplies.ts'
import {
  GATE_ALL_LANES,
  gateLane,
  KEY_BIAS,
  SEQ_TO_PCM,
  voiceMask,
} from '../trigbus.ts'
import { clamp01 } from '../util/clamp.ts'
import { lpCoef, OnePoleLP } from '../util/onepole.ts'
import { mulberry32 } from '../util/rng.ts'
import { FELT_BANK, PIANO_BANK, zoneFor, type PianoZone } from './pcmPiano.ts'
import {
  PCM_ROM,
  CHORDS,
  FELT_PIANO,
  noteHz,
  PCM_ADDR_LINES,
  PCM_DATA_LINES,
  PIANO,
  RATE_MAX,
  rateReg,
  regHz,
  ROM_HZ,
  ROM_PER_CYCLE,
  SAMPLE_SECS,
  SAMPLED,
} from './pcmRom.ts'

import type { Sampler } from './sampler.ts'

/** What the part shipped with, and what it has with the second die fitted. */
const N_VOICES = 4
const MAX_VOICES = 8

const IDLE = 0
const ATTACK = 1
const DECAY = 2
const SUSTAIN = 3
const RELEASE = 4

const ENV_FLOOR = 0.0005

const ENV_SHAPE = [
  { attack: 0.004, decay: 1.7, sustain: 0 },
  { attack: 0.012, decay: 0.12, sustain: 0.85 },
  { attack: 0.55, decay: 0.9, sustain: 0.75 },
  { attack: 0.002, decay: 3.6, sustain: 0 },
]

const VIB_HZ = 6.2
const VIB_CENTS = 14
const VIB_DELAY = 0.45
const VIB_STEPS = 64
const VIB_FACTOR = Float64Array.from({ length: VIB_STEPS }, (_, i) =>
  Math.pow(2, (VIB_CENTS * Math.sin((2 * Math.PI * i) / VIB_STEPS)) / 1200),
)

const DAC_STEPS = 128
const VOICE_GAIN = 0.38
const OUT_TRIM = 0.8
// The piano card's own output amp: a struck note is mostly peak, so at the wave
// ROM's gain it sits well under the electric one.
const PIANO_GAIN = 1.5

const ADDR_SEED = 0x39
const DATA_SEED = 0x8e
const FAULT_SEED = 0x5a1

const LATCH_KEEPS = 5

const CODE_SEED = 0xc0de
const CODE_WORDS = 2048
const SCAN_HZ = 240
const CARRY_LOW = 3
const HEAT_FLOOR = 0.25
// The rate the fault odds were voiced at. A fault rolled once a sample is
// weighted by it, so the die heats and leaks as fast at 96 kHz as at 48.
const VOICED_SR = 48000
const HEAT_SPAN = 0.6
const SLOT_TOP_HZ = 8000
const SLOT_FLOOR_HZ = 8
const SLOT_GAIN = 2
const WORD_RATE_DEPTH = 32
const ROT_FULL_SECS = 0.4

const SAMPLE_WORDS = Math.round(SAMPLE_SECS * ROM_HZ)

const knob = (base: number, lane: Float32Array | null, i: number) =>
  clamp01(lane ? base + lane[i]! : base)

const bitsFor = (len: number) => Math.max(1, Math.ceil(Math.log2(len)))

interface Voice {
  note: number
  root: number
  pos: number
  inc: number
  reg: number
  env: number
  stage: number
  started: number
  age: number
  held: boolean
  left: number
  gated: boolean
  gain: number
  dir: number
  runOn: boolean
  low: boolean
  at: number
  /** The memory lane whose next step ends the note, or -1. */
  lane: number
  // The stretch of memory this note reads.
  perCycle: number
  base: number
  length: number
  loopStart: number
  loopEnd: number
}

const newVoice = (): Voice => ({
  note: 0,
  root: 0,
  pos: 0,
  inc: 0,
  reg: 1,
  env: 0,
  stage: IDLE,
  started: 0,
  age: 0,
  held: false,
  left: 0,
  gated: false,
  gain: 1,
  dir: 1,
  runOn: false,
  low: false,
  at: 0,
  lane: -1,
  perCycle: ROM_PER_CYCLE,
  base: 0,
  length: 0,
  loopStart: 0,
  loopEnd: 0,
})

function flatten(rom: readonly { data: Int8Array }[]) {
  const flat = new Int8Array(rom.reduce((n, w) => n + w.data.length, 0))
  const base: number[] = []
  let at = 0
  for (const w of rom) {
    base.push(at)
    flat.set(w.data, at)
    at += w.data.length
  }
  return { flat, base }
}

export class PcmKeys implements Stage {
  label = 'pcmKeys'
  static readonly MAX_SOUNDING = MAX_VOICES

  private rom = PCM_ROM
  private voices: Voice[] = Array.from({ length: MAX_VOICES }, newVoice)
  private poly = N_VOICES
  private clock = 0
  private lastNote = 0
  private queued: { note: number; gain: number; held: boolean }[] = []

  private flat: Int8Array
  private romBase: number[]
  private romRam: Int8Array
  private pianoRam = new Int8Array(PIANO_BANK.data.length)
  private zones: readonly PianoZone[] | null = null
  private sampleRam = new Int8Array(SAMPLE_WORDS)
  private ramFor: unknown = null

  private mem: Int8Array | null = null
  private mono: Float32Array | null = null
  private base = 0
  private memLen = 0
  private romLen = 0
  private romBits = 1
  private loopStart = 0
  private loopEnd = 0
  private decim: number

  private addrBus = new Bus(PCM_ADDR_LINES, ADDR_SEED)
  private dataBus = new Bus(PCM_DATA_LINES, DATA_SEED)
  private addrLine = -1
  private addrFault = 0
  private dataLine = -1
  private dataFault = 0
  private busCut = 1
  private addrCross = 0
  private dataCross = 0
  private glintMask = 0
  private regs: Uint8Array | null = null

  private rng = mulberry32(FAULT_SEED)
  private latched = 0
  private keepMask = -1

  private code = new Uint8Array(CODE_WORDS)
  private pc = 0
  private pcPhase = 0
  private scanPhase = 0
  private busy = 0
  private busWord = DAC_STEPS
  private heat = 0
  private readonly perSample: number
  private trip = 1
  private dark = 0
  private faults = 0
  private slotPhase = 0
  private rotDue = 0

  private vibPhase = 0
  private vibFactor = 1
  private toneA = new OnePoleLP()
  private toneB = new OnePoleLP()

  private attackCoef = 1
  private decayCoef = 0
  private releaseCoef = 0
  private sustainAt = 0
  private decayTo = ENV_FLOOR

  private readonly sr: number
  private readonly power: SupplyTap
  private readonly sampler: Sampler

  constructor(sr: number, supplies: Supplies, sampler: Sampler) {
    this.sr = sr
    this.perSample = VOICED_SR / sr
    this.power = new SupplyTap(supplies)
    this.sampler = sampler
    this.decim = sr / ROM_HZ
    const { flat, base } = flatten(this.rom)
    this.flat = flat
    this.romBase = base
    this.romRam = new Int8Array(flat.length)
    const cpu = mulberry32(CODE_SEED)
    for (let i = 0; i < CODE_WORDS; i++) {
      const r = cpu()
      this.code[i] =
        r < 0.3
          ? (cpu() * 16) | 0
          : r < 0.5
            ? 0xc0 | ((cpu() * 64) | 0)
            : r < 0.6
              ? 0xff
              : (cpu() * 256) | 0
    }
  }

  when(p: Float32Array) {
    return p[IDX.pcmLevel]! > 0
  }

  /** A key going down, from the bed drawn under the toy's or off a controller. */
  noteOn(note: number, gain = 1) {
    if (this.queued.length >= this.poly) this.queued.shift()
    this.queued.push({ note, gain, held: true })
  }

  noteOff(note: number) {
    for (const q of this.queued) if (q.note === note) q.held = false
    this.release(note, false)
  }

  /** The toy's key coming up. It ends only what the gate struck. */
  gateOff(note: number) {
    this.release(note, true)
  }

  /** The toy's song stopping, which lets go of every key its gate struck. */
  releaseGated() {
    for (const v of this.voices) if (v.gated && v.stage !== IDLE) this.let(v)
  }

  private release(note: number, gated: boolean) {
    for (const v of this.voices) {
      // A tied note is the memory's to end, not a hand's on the same key.
      if (v.lane >= 0) continue
      if (v.root === note && v.gated === gated && v.stage !== IDLE)
        v.stage = RELEASE
    }
  }

  /** Every note the chip is holding down, for the panel's third keybed. */
  soundingNotes(out: Int16Array): number {
    let n = 0
    for (const v of this.voices) if (v.stage !== IDLE) out[n++] = v.note
    return n
  }

  private pick(note: number, hand: boolean): Voice {
    if (this.poly > N_VOICES) return this.pickOfEight(note, hand)
    for (let k = 0; k < N_VOICES; k++) {
      const v = this.voices[k]!
      if (v.note === note && v.stage !== IDLE) return v
    }
    let steal = this.voices[0]!
    for (let k = 0; k < N_VOICES; k++) {
      const v = this.voices[k]!
      if (v.stage === IDLE) return v
      if (v.started < steal.started) steal = v
    }
    return steal
  }

  // With voices to spare a note struck again leaves the old one to its release
  // and swells on a fresh voice, so a chord change overlaps. On four voices the
  // same strike starts the note over from silence.
  private pickOfEight(note: number, hand: boolean): Voice {
    let quiet: Voice | null = null
    let oldest = this.voices[0]!
    let idle: Voice | null = null
    for (const v of this.voices) {
      if (v.stage === IDLE) {
        idle ??= v
        continue
      }
      if (v.note === note && !(hand && v.lane >= 0)) this.let(v)
      if (v.stage === RELEASE && (!quiet || v.env < quiet.env)) quiet = v
      if (v.started < oldest.started) oldest = v
    }
    return idle ?? quiet ?? oldest
  }

  private let(v: Voice) {
    v.held = false
    v.left = 0
    v.lane = -1
    v.stage = RELEASE
  }

  /** Points a note at the memory it reads. A piano is cut once an octave, so
      each note reads the recording nearest it. */
  private place(v: Voice) {
    let perCycle = ROM_PER_CYCLE
    if (this.zones) {
      const zone = zoneFor(this.zones, noteHz(v.note))
      perCycle = zone.perCycle
      v.base = zone.base
      v.length = zone.length
      v.loopStart = zone.loopStart
      v.loopEnd = zone.loopEnd
    } else {
      v.base = this.base
      v.length = this.romLen
      v.loopStart = this.loopStart
      v.loopEnd = this.loopEnd
    }
    if (perCycle !== v.perCycle) {
      v.perCycle = perCycle
      v.inc = (perCycle * regHz(v.reg)) / this.sr
    }
  }

  private key(
    note: number,
    gain: number,
    held: boolean,
    root: number,
    gated: boolean,
    left: number,
    lane: number,
  ) {
    const v = this.pick(note, held)
    v.note = note
    v.root = root
    v.gain = gain
    v.held = held || left > 0 || lane >= 0
    v.left = left
    v.lane = lane
    v.gated = gated
    v.started = this.clock++
    v.age = 0
    v.pos = 0
    v.env = 0
    v.stage = ATTACK
    v.dir = 1
    v.runOn = false
    v.low = false
    v.reg = rateReg(noteHz(note))
    this.place(v)
    v.inc = (v.perCycle * regHz(v.reg)) / this.sr
  }

  private strike(
    note: number,
    gain: number,
    held: boolean,
    chord: number,
    gated = false,
    left = 0,
    lane = -1,
  ) {
    this.lastNote = note
    for (const step of CHORDS[chord] ?? CHORDS[0]!) {
      this.key(note + step, gain, held, note, gated, left, lane)
    }
  }

  private word(at: number): number {
    if (this.mem) return this.mem[at]! + DAC_STEPS
    const v = this.mono![Math.round(at * this.decim)] ?? 0
    const q = Math.round(v * (DAC_STEPS - 1))
    return (q < -127 ? -127 : q > 127 ? 127 : q) + DAC_STEPS
  }

  private read(v: Voice): number {
    let a = v.pos | 0
    if (this.keepMask !== -1) {
      const own = a
      a = (a & this.keepMask) | (this.latched & ~this.keepMask)
      this.latched = own
    }
    a = cross(a, this.addrCross)
    if (this.addrLine >= 0) {
      a = this.addrBus.read(a, this.addrLine, this.addrFault, this.busCut)
    }
    const lim = v.runOn ? this.memLen : v.length
    if (a >= lim) a %= lim
    let at = v.base + a
    if (at >= this.memLen) at -= this.memLen
    v.at = at
    let word = cross(
      this.busy > 0 ? this.code[this.pc]! : this.word(at),
      this.dataCross,
    )
    if (this.glintMask)
      word =
        (word & ~this.glintMask) |
        ((this.regs![a & (GLINT_REGS - 1)]! ^ 0x80) & this.glintMask)
    if (this.dataLine < 0) {
      this.busWord = word
      return (word - DAC_STEPS) / DAC_STEPS
    }
    const d =
      this.dataBus.read(word, this.dataLine, this.dataFault, this.busCut) & 0xff
    this.busWord = d
    return (d - DAC_STEPS) / DAC_STEPS
  }

  private stepEnv(v: Voice) {
    switch (v.stage) {
      case ATTACK:
        v.env += (1.02 - v.env) * this.attackCoef
        if (v.env >= 1) {
          v.env = 1
          v.stage = DECAY
        }
        break
      case DECAY:
        v.env *= this.decayCoef
        if (v.env <= this.decayTo) {
          v.stage = v.held && this.sustainAt > 0 ? SUSTAIN : RELEASE
        }
        break
      case SUSTAIN:
        v.env = this.sustainAt
        break
      case RELEASE:
        v.env *= this.releaseCoef
        if (v.env < ENV_FLOOR) {
          v.env = 0
          v.stage = IDLE
        }
        break
    }
  }

  private selectPiano(voice: number, writing: boolean) {
    const { data, zones } = voice === PIANO ? PIANO_BANK : FELT_BANK
    if (writing && this.ramFor !== data) {
      this.pianoRam.set(data)
      this.ramFor = data
    }
    this.zones = zones
    this.mem = writing ? this.pianoRam : data
    this.mono = null
    this.base = 0
    this.memLen = data.length
    this.romLen = data.length
    this.romBits = bitsFor(zones[0]!.length)
    return true
  }

  private selectVoice(voice: number, p: Float32Array, writing: boolean) {
    if (voice === PIANO || voice === FELT_PIANO)
      return this.selectPiano(voice, writing)
    this.zones = null
    if (voice !== SAMPLED) {
      const wave = this.rom[voice] ?? this.rom[0]!
      if (writing && this.ramFor !== this.flat) {
        this.romRam.set(this.flat)
        this.ramFor = this.flat
      }
      this.mem = writing ? this.romRam : this.flat
      this.mono = null
      this.base = this.romBase[voice] ?? 0
      this.memLen = this.flat.length
      this.romLen = wave.data.length
      this.romBits = bitsFor(this.romLen)
      this.loopStart = wave.loopStart
      this.loopEnd = wave.loopEnd
      return true
    }
    const mono = this.sampler.mono
    const len = mono
      ? Math.min(SAMPLE_WORDS, Math.floor(mono.length / this.decim))
      : 0
    if (!mono || len < 4) {
      this.mem = null
      this.mono = null
      return false
    }
    if (writing && this.ramFor !== mono) {
      this.mono = mono
      this.mem = null
      for (let i = 0; i < len; i++) this.sampleRam[i] = this.word(i) - DAC_STEPS
      this.ramFor = mono
    }
    const at = (frac: number) =>
      Math.min(Math.max(Math.round((frac * mono.length) / this.decim), 0), len)
    const lo = at(Math.min(p[IDX.loopIn]!, p[IDX.loopOut]!))
    const hi = at(Math.max(p[IDX.loopIn]!, p[IDX.loopOut]!))
    this.mem = writing ? this.sampleRam : null
    this.mono = mono
    this.base = 0
    this.memLen = len
    this.romLen = len
    this.romBits = bitsFor(len)
    this.loopStart = Math.min(lo, len - 2)
    this.loopEnd = Math.max(hi, this.loopStart + 2)
    return true
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const aged = io.n / ctx.sr
    this.addrBus.age(aged)
    this.dataBus.age(aged)
    const level = p[IDX.pcmLevel]!
    const rail = this.power.pick(p[IDX.pcmSupply]!)
    if (this.power.rebooted()) {
      for (const v of this.voices) {
        v.stage = IDLE
        v.env = 0
        v.lane = -1
      }
      this.queued.length = 0
      this.ramFor = null
    }

    const bay = ctx.mod
    this.addrLine =
      hop(p[IDX.pcmAddrLine]!, PCM_ADDR_LINES + 1, bay.read(DEST.pcmAddrLine)) -
      1
    this.addrFault = hop(
      p[IDX.pcmAddrFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.pcmAddrFault),
    )
    this.dataLine =
      hop(p[IDX.pcmDataLine]!, PCM_DATA_LINES + 1, bay.read(DEST.pcmDataLine)) -
      1
    this.dataFault = hop(
      p[IDX.pcmDataFault]!,
      FAULT_NAMES.length,
      bay.read(DEST.pcmDataFault),
    )
    this.busCut = clamp01(p[IDX.pcmBusCut]!)
    this.addrCross = Math.round(p[IDX.pcmAddrCross]!)
    this.dataCross = Math.round(p[IDX.pcmDataCross]!)
    const glint = hop(
      p[IDX.pcmGlint]!,
      PCM_DATA_LINES + 1,
      bay.read(DEST.pcmGlint),
    )
    this.glintMask = (0xff << (PCM_DATA_LINES - glint)) & 0xff
    this.regs = ctx.regs

    const runOnBase = p[IDX.pcmRunOn]!
    const slotBase = p[IDX.pcmSlot]!
    const modSlot = bay.read(DEST.pcmSlot)
    const wordRateBase = p[IDX.pcmWordRate]!
    const modWordRate = bay.read(DEST.pcmWordRate)
    const writeBase = p[IDX.pcmWrite]!
    const signBase = p[IDX.pcmSignDir]!
    const latchBase = p[IDX.pcmLatch]!
    const modRunOn = bay.read(DEST.pcmRunOn)
    const modWrite = bay.read(DEST.pcmWrite)
    const modSign = bay.read(DEST.pcmSignDir)
    const modLatch = bay.read(DEST.pcmLatch)
    const cpuBase = p[IDX.pcmCpuBus]!
    const modCpu = bay.read(DEST.pcmCpuBus)
    const runaway = knob(p[IDX.pcmRunaway]!, bay.read(DEST.pcmRunaway), 0)
    if (runaway === 0) this.heat = 0
    const hot = clamp01((this.heat - HEAT_FLOOR) / HEAT_SPAN) ** 2
    const carry = (0.9 * hot) ** 2
    const leak = hot ** 2
    const leaky = 0.8 * hot
    this.faults = 0
    const rot = knob(p[IDX.pcmRot]!, bay.read(DEST.pcmRot), 0) ** 2
    const writing = knob(writeBase, modWrite, 0) > 0 || rot > 0
    if (!writing) this.ramFor = null

    const chord = Math.round(p[IDX.pcmChord]!)
    const vibrato = Math.round(p[IDX.pcmVibrato]!)
    const lineKeys = ctx.trig.keyLine(p[IDX.pcmKeyGate]!)
    const lineHeld = ctx.trig.heldLine(p[IDX.pcmKeyGate]!)
    const sings = Math.round(p[IDX.monoSeqTo]!) === SEQ_TO_PCM
    const drumMask = voiceMask(Math.round(p[IDX.pcmStruck]!))
    this.poly = p[IDX.pcmPoly]! >= 0.5 ? MAX_VOICES : N_VOICES
    const chordGate = Math.round(p[IDX.pcmKeyGate]!) === GATE_ALL_LANES
    const written = p[IDX.pcmEnds]! >= 0.5
    const lane = gateLane(p[IDX.pcmKeyGate]!)
    const loaded = this.selectVoice(Math.round(p[IDX.pcmVoice]!), p, writing)

    const scale = Math.max(rail.clockFactor, 0.05)
    const shape = ENV_SHAPE[Math.round(p[IDX.pcmEnv]!)] ?? ENV_SHAPE[0]!
    this.attackCoef =
      1 -
      Math.exp(
        -1 / ((Math.max(shape.attack, p[IDX.pcmAttack]!) / scale) * this.sr),
      )
    this.decayCoef = Math.exp(-1 / ((shape.decay / scale) * this.sr))
    this.releaseCoef = Math.exp(-1 / ((p[IDX.pcmRelease]! / scale) * this.sr))
    this.sustainAt = shape.sustain
    this.decayTo = Math.max(shape.sustain, ENV_FLOOR)
    const toneCoef = lpCoef(p[IDX.pcmTone]!, this.sr)
    const vibDelay = VIB_DELAY * this.sr
    const vibStep = (VIB_HZ * scale * VIB_STEPS) / this.sr
    const clock = scale * p[IDX.pcmClockX]!
    const amp = rail.ampFactor * level * OUT_TRIM
    const length = Math.round(p[IDX.pcmLength]! * this.sr)

    for (const q of this.queued) this.strike(q.note, q.gain, q.held, chord)
    this.queued.length = 0
    if (loaded && rot > 0 && this.mem) this.rot(rot, io.n)

    const voiceGain = this.zones ? VOICE_GAIN * PIANO_GAIN : VOICE_GAIN
    const voices = this.voices
    for (const v of voices) this.place(v)
    let load = 0
    let sounding = 0
    for (const v of voices) if (v.stage !== IDLE) sounding++

    for (let i = 0; i < io.n; i++) {
      this.vibPhase += vibStep
      while (this.vibPhase >= VIB_STEPS) this.vibPhase -= VIB_STEPS
      this.vibFactor = vibrato > 0 ? VIB_FACTOR[this.vibPhase | 0]! : 1

      // Whatever the switch says now: a note tied while it said *as written*
      // has nothing else to let go of it.
      this.endLanes(ctx, i)
      const struck = lineKeys && !chordGate ? lineKeys[i]! : 0
      if (struck !== 0) {
        const hand = lineHeld[i]! > 0
        const from = Math.max(lane, 0)
        const tied =
          written && !hand && struck === ctx.trig.laneKey[from]![i] ? from : -1
        this.strike(
          struck - KEY_BIAS,
          1,
          hand,
          chord,
          true,
          hand ? 0 : length,
          tied,
        )
      }
      if (chordGate) this.strikeLanes(ctx, i, chord, length, written)
      const sung = sings ? ctx.trig.seq.key[i]! : 0
      if (sung !== 0) {
        const span = written ? Math.round(ctx.trig.seq.span[i]!) : 0
        this.strike(
          sung - KEY_BIAS,
          1,
          false,
          chord,
          true,
          Math.max(length, span),
        )
      }

      if (drumMask !== 0) {
        const bits = Math.round(ctx.trig.drumBits[i]!) & drumMask
        if (bits !== 0) {
          const gain = Math.min(ctx.trig.drumGain[i]! / ACCENT_GAIN, 1)
          this.strike(this.lastNote, gain, false, chord, false, length)
        }
      }

      if (!loaded) continue
      if (this.dark > 0) {
        this.dark--
        continue
      }

      const cpu = Math.max(knob(cpuBase, modCpu, i), leaky)
      if (cpu > 0) {
        this.scanPhase += SCAN_HZ / this.sr
        if (this.scanPhase >= 1) {
          this.scanPhase -= 1
          this.busy = cpu * (this.sr / SCAN_HZ) * (0.4 + this.rng())
          this.pc = (this.rng() * CODE_WORDS) | 0
        }
      } else this.busy = 0
      if (this.busy > 0) {
        this.busy--
        this.pcPhase += this.perSample
        while (this.pcPhase >= 1) {
          this.pcPhase -= 1
          const op = this.code[this.pc]!
          this.pc =
            op >= 0xf0
              ? (this.code[(this.pc + 1) & (CODE_WORDS - 1)]! << 3) &
                (CODE_WORDS - 1)
              : (this.pc + 1) & (CODE_WORDS - 1)
        }
        this.faults += this.perSample
      }

      const slotKnob = knob(slotBase, modSlot, i)
      let slot = -1
      if (slotKnob > 0) {
        this.slotPhase +=
          (clock * SLOT_TOP_HZ * (SLOT_FLOOR_HZ / SLOT_TOP_HZ) ** slotKnob) /
          this.sr
        if (this.slotPhase >= this.poly) this.slotPhase %= this.poly
        slot = this.slotPhase | 0
      }
      const wordRate = WORD_RATE_DEPTH * knob(wordRateBase, modWordRate, i) ** 2
      const runOn = knob(runOnBase, modRunOn, i) ** 2
      const flip = knob(signBase, modSign, i) ** 2
      const latch = knob(latchBase, modLatch, i)
      this.keepMask =
        latch > 0
          ? (1 <<
              (this.romBits -
                Math.ceil(latch * (this.romBits - LATCH_KEEPS)))) -
            1
          : -1

      let sum = 0
      let raw = 0
      for (let k = 0; k < MAX_VOICES; k++) {
        const v = voices[k]!
        if (v.stage === IDLE) continue
        if (v.left > 0 && --v.left === 0 && v.lane < 0) {
          v.held = false
          v.stage = RELEASE
        }
        this.stepEnv(v)
        v.age++
        const depth =
          vibrato === 2 ? Math.min(v.age / vibDelay, 1) : vibrato > 0 ? 1 : 0
        if (flip === 0) v.dir = 1
        const before = v.pos | 0
        const inc =
          wordRate > 0
            ? (v.perCycle *
                regHz(
                  Math.min(
                    Math.max(
                      v.reg + Math.round(wordRate * (this.busWord - DAC_STEPS)),
                      1,
                    ),
                    RATE_MAX,
                  ),
                )) /
              this.sr
            : v.inc
        v.pos += inc * clock * (1 + (this.vibFactor - 1) * depth) * v.dir
        if (carry > 0 && v.dir > 0) {
          const after = v.pos | 0
          const flipped = before ^ after
          if (flipped >> CARRY_LOW !== 0 && this.rng() < carry) {
            const below = (1 << (31 - Math.clz32(flipped))) - 1
            v.pos =
              this.rng() < 0.75
                ? ((after & below) | (before & ~below)) + (v.pos - after)
                : v.pos + below + 1
            this.faults++
          }
        }
        const span = v.loopEnd - v.loopStart
        if (v.pos < v.loopStart && v.dir < 0)
          v.pos = v.loopEnd - ((v.loopStart - v.pos) % span)
        if (v.pos >= v.loopEnd && !v.runOn) {
          if (runOn > 0 && this.rng() < runOn) v.runOn = true
          else v.pos = v.loopStart + ((v.pos - v.loopStart) % span)
        }
        if (v.runOn && v.pos >= this.memLen) {
          v.pos -= this.memLen
          v.runOn = false
        }
        if (leak > 0 && this.rng() < leak * this.perSample) {
          const high =
            this.rng() < leak ? (this.busWord & 0x0f) << 8 : v.reg & 0xf00
          v.reg = Math.max(high | this.busWord, 1)
          v.inc = (v.perCycle * regHz(v.reg)) / this.sr
          this.faults++
        }
        const s = this.read(v)
        if (flip > 0) {
          const low = s < 0
          if (v.low && !low && v.pos >= v.loopStart && this.rng() < flip)
            v.dir = -v.dir
          v.low = low
        }
        raw += s
        if (slot < 0) sum += s * v.env * v.gain * voiceGain
        else if (k === slot) sum += s * v.env * v.gain * voiceGain * SLOT_GAIN
      }

      if (this.mem && this.ramFor !== null) {
        const chance = knob(writeBase, modWrite, i) ** 2 * this.perSample
        if (chance > 0) {
          const q =
            ((Math.round(raw * DAC_STEPS) + DAC_STEPS) & 0xff) - DAC_STEPS
          for (const v of voices) {
            if (v.stage !== IDLE && this.rng() < chance) this.mem[v.at] = q
          }
        }
      }

      const railed = sum < -1 ? -1 : sum > 1 ? 1 : sum
      const word = Math.round(railed * DAC_STEPS) / DAC_STEPS
      const out =
        this.toneB.process(this.toneA.process(word, toneCoef), toneCoef) * amp
      load += out < 0 ? -out : out
      io.l[i]! += out
      io.r[i]! += out
    }
    rail.drawing += load / io.n
    if (runaway > 0) this.warm(io.n, runaway, sounding)
  }

  /** Lets go of what each lane was holding as the memory moves off it. A note
      whose Note length is still running sees that out first. */
  private endLanes(ctx: Ctx, i: number) {
    for (let lane = 0; lane < TUNE_LANES; lane++) {
      if (ctx.trig.laneEnd[lane]![i] === 0) continue
      for (const v of this.voices) {
        if (v.lane !== lane || v.stage === IDLE) continue
        v.lane = -1
        if (v.left <= 0) this.let(v)
      }
    }
  }

  private strikeLanes(
    ctx: Ctx,
    i: number,
    chord: number,
    length: number,
    written: boolean,
  ) {
    const hand = ctx.trig.key[i]!
    if (hand !== 0 && ctx.trig.keyHeld[i]! > 0)
      this.strike(hand - KEY_BIAS, 1, true, chord, true)
    for (let lane = 0; lane < TUNE_LANES; lane++) {
      const key = ctx.trig.laneKey[lane]![i]!
      if (key !== 0)
        this.strike(
          key - KEY_BIAS,
          1,
          false,
          chord,
          true,
          length,
          written ? lane : -1,
        )
    }
  }

  private rot(rate: number, n: number) {
    const mem = this.mem!
    const from = this.base
    const len = this.romLen
    this.rotDue += (rate * 8 * len * n) / (ROT_FULL_SECS * this.sr)
    while (this.rotDue >= 1) {
      this.rotDue--
      const at = from + ((this.rng() * len) | 0)
      mem[at] = mem[at]! & ~(1 << ((this.rng() * 8) | 0))
    }
  }

  private warm(n: number, runaway: number, sounding: number) {
    const dt = n / this.sr
    const rate = Math.min(this.faults / dt / 3000, 1)
    this.heat +=
      dt * (runaway * (0.012 * sounding + 0.25 * rate) - 0.01 * this.heat)
    if (this.heat >= this.trip) this.cutOut()
  }

  private cutOut() {
    this.heat = 0.3 * this.rng()
    this.trip = 0.75 + 0.4 * this.rng()
    this.dark = Math.round((0.03 + 0.5 * this.rng() ** 2) * this.sr)
    for (const v of this.voices) {
      if (v.stage === IDLE) continue
      v.reg = rateReg(noteHz(v.note))
      v.inc = (v.perCycle * regHz(v.reg)) / this.sr
      v.runOn = false
      v.dir = 1
      v.pos = 0
      v.env = 0
      v.stage = ATTACK
    }
    this.ramFor = null
  }

  panic() {
    for (const v of this.voices) {
      v.stage = IDLE
      v.env = 0
      v.lane = -1
      v.pos = 0
      v.dir = 1
      v.runOn = false
    }
    this.queued.length = 0
    this.clock = 0
    this.lastNote = 0
    this.vibPhase = 0
    this.vibFactor = 1
    this.toneA.reset()
    this.toneB.reset()
    this.addrBus.reset()
    this.dataBus.reset()
    this.rng = mulberry32(FAULT_SEED)
    this.latched = 0
    this.ramFor = null
    this.heat = 0
    this.trip = 1
    this.dark = 0
    this.busy = 0
    this.scanPhase = 0
    this.slotPhase = 0
    this.rotDue = 0
    this.pc = 0
    this.pcPhase = 0
    this.busWord = DAC_STEPS
  }
}
