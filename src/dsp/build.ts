import { SOURCE_TAPS, type SourceTap } from '../engine/params.ts'
import { MACHINES, type GatedDest, type NoteDest } from '../machines.ts'
import { Chain } from './chain.ts'
import { HOWLER_MEMORY, MelodyMemory } from './melodyMemory.ts'
import { Amp } from './stages/amp.ts'
import { Bottle } from './stages/bottle.ts'
import { Brownout } from './stages/brownout.ts'
import { ChaosOsc } from './stages/chaosOsc.ts'
import { Clipper } from './stages/clipper.ts'
import { Codec } from './stages/codec.ts'
import { Comb } from './stages/comb.ts'
import { Crusher } from './stages/crusher.ts'
import { Echo } from './stages/echo.ts'
import { Ensemble } from './stages/ensemble.ts'
import { FmChip } from './stages/fmChip.ts'
import { FourTrack } from './stages/fourTrack.ts'
import { GlitchBuf } from './stages/glitchBuf.ts'
import { HOWLER, MonoSynth } from './stages/monoSynth.ts'
import { Noise } from './stages/noise.ts'
import { Octave } from './stages/octave.ts'
import { PcmKeys } from './stages/pcmKeys.ts'
import { Prattle } from './stages/prattle.ts'
import { RackVerb } from './stages/rackVerb.ts'
import { Radio } from './stages/radio.ts'
import { RingMod } from './stages/ringmod.ts'
import { Sampler } from './stages/sampler.ts'
import { Screech } from './stages/screech.ts'
import { Sheet } from './stages/sheet.ts'
import { Shifter } from './stages/shifter.ts'
import { SpringVerb } from './stages/springVerb.ts'
import { StepFaults } from './stages/stepFaults.ts'
import { Stompbox } from './stages/stompbox.ts'
import { Tape } from './stages/tape.ts'
import { TapeDelay } from './stages/tapeDelay.ts'
import { ToyChip } from './stages/toyChip.ts'
import { ToyDrum } from './stages/toyDrum.ts'
import { Tv } from './stages/tv.ts'
import { Supplies } from './supplies.ts'
import { ToyRail } from './toyRail.ts'
import { Transport } from './transport.ts'
import { mulberry32 } from './util/rng.ts'

import type { Stage } from './stage.ts'

/** A chip a keybed plays. */
export interface KeyedChip {
  noteOn(semitone: number, gain?: number): void
  noteOff(semitone: number): void
  /** Writes the notes it is sounding into `out` and returns how many. */
  soundingNotes(out: Int16Array): number
}

/** The keybeds on Plinky's gate line, in the order it runs through them. */
const GATE_LINE = MACHINES.flatMap(m => ('keyGate' in m ? [m.keybed] : []))

export interface BuiltChain {
  chain: Chain
  toyChip: ToyChip
  toyDrum: ToyDrum
  fmChip: FmChip
  pcmKeys: PcmKeys
  monoSynth: MonoSynth
  melody: MelodyMemory
  leadSynth: MonoSynth
  prattle: Prattle
  leadMelody: MelodyMemory
  sampler: Sampler
  fourTrack: FourTrack
  sheet: Sheet
  bottle: Bottle
  glitchBuf: GlitchBuf
  transport: Transport
  /** Starts or stops the song and the kit. The song stopping lets go of the
      keys its gate struck on Parlor, whose voices otherwise ring out. */
  runTransport(tune: boolean, drums: boolean): void
  /** The shared toy supply, out here because it is the one state worth watching
      from outside the audio thread: the panel draws it, and a test asks it
      whether the watchdog tripped. */
  rail: ToyRail
  /** The shared cells, the second cells and the bench supply. */
  supplies: Supplies
  /** The chip behind each keybed, and how many notes it reports sounding. */
  keybeds: Record<NoteDest, { chip: KeyedChip; voices: number }>
  /** A key let go of, which reaches every chip on the gate line. The strike travels the gate line
      on its own, so nobody has to hand it anywhere; a finger coming up is the
      half of a note no wire between them carries, and both ends need it — the
      toy to drop the voice it is holding, the FM chip to write the key back up
      on a note it was told to hold, the home keyboard to let go of whatever its
      chord button put under that key. */
  noteOff(semitone: number): void
}

// One seed for the whole instrument, drawn from it for each part that needs its
// own stream. A build seeded the same way renders the same audio, which is what
// the tests hold; the worklet seeds itself off the clock, so two takes of one
// board are two takes rather than the same file twice.
//
// Every part that holds an Rng draws here. A stream written into a stage
// instead is a stage that sounds the same on every boot of the instrument —
// which for the noise source is the whole of what it was for.
export function buildBender(sr: number, seed = 1): BuiltChain {
  const draw = mulberry32(seed)
  const next = () => (draw() * 0x1_0000_0000) >>> 0
  const chain = new Chain(sr, next())
  const rail = new ToyRail(sr, next())
  // Seeded off the build's seed rather than drawn, so every stream after it
  // stays the one it was.
  const supplies = new Supplies(sr, rail, seed)
  chain.supplies = supplies
  const transport = new Transport()
  const toyChip = new ToyChip(sr, supplies, transport, next())
  const toyDrum = new ToyDrum(sr, supplies, transport, next())
  const sampler = new Sampler(sr)
  const fmChip = new FmChip(sr, supplies)
  // The third die, which needs the sampler as well as the supply: its last
  // voice is not a ROM at all, it is whatever is threaded next door.
  const pcmKeys = new PcmKeys(sr, supplies, sampler)
  // The fourth, a monosynth voice card. It draws no seed, so every stream
  // after it stays the one it was.
  const monoSynth = new MonoSynth(sr, supplies)
  const melody = new MelodyMemory(sr, supplies, transport)
  // Howler, the same card built again, with a memory of its own. Neither
  // draws a seed.
  const leadSynth = new MonoSynth(sr, supplies, HOWLER)
  const leadMelody = new MelodyMemory(sr, supplies, transport, HOWLER_MEMORY)
  chain.melodies = [melody, leadMelody]
  const chaosOsc = new ChaosOsc(sr)
  const noise = new Noise(sr, next())
  // ids match the bendSlot choices: 1 ring, 2 crush, 3 dist, 4 comb, 5 glitch,
  // 6 filt, 7 shift, 8 oct, 9 codec, 10 rack verb, 11 radio, 12 tv —
  // six slots for twelve bends, so you pick.
  // The codec seeds off the build's seed rather than drawing one.
  const ring = new RingMod(sr, seed ^ 0xc409)
  const crusher = new Crusher(sr, next())
  const glitchBuf = new GlitchBuf(sr, next())
  const rackVerb = new RackVerb(sr, seed ^ 0x5eb)
  rackVerb.tunes = [melody, leadMelody]
  chain.bendById = [
    undefined,
    ring,
    crusher,
    new Clipper(sr, supplies),
    new Comb(sr),
    glitchBuf,
    new Screech(sr),
    new Shifter(sr),
    new Octave(sr),
    new Codec(sr, seed ^ 0xc0dec),
    rackVerb,
    new Radio(sr, seed ^ 0x4ad10),
    new Tv(sr, seed ^ 0x7e1e),
  ]
  chain.pedals = [
    new Stompbox(sr),
    new TapeDelay(sr, next()),
    new Echo(sr),
    new SpringVerb(sr),
    new Ensemble(sr),
    new Amp(sr),
  ]
  const tape = new Tape(sr, next())
  chain.post = [new Brownout(sr, next()), tape, new StepFaults(sr)]
  chain.tape = tape
  // Last of the sources and last to draw a seed, so every stream before it is
  // the one it was before the four-track was on the board.
  const fourTrack = new FourTrack(sr, next())
  const sheet = new Sheet(sr, seed ^ 0x5ee7)
  const bottle = new Bottle(sr, seed ^ 0xb077)
  const prattle = new Prattle(sr, supplies)
  // In SOURCE_TAPS order, which is the order their meter taps come home in — a
  // test holds the two lists together, because the panel reads a channel off
  // its slot number and a source in the wrong one would meter as its neighbour.
  const sources = {
    toyChip,
    toyDrum,
    fmChip,
    pcmKeys,
    monoSynth,
    chaosOsc,
    noise,
    sampler,
    fourTrack,
    sheet,
    bottle,
    leadSynth,
    prattle,
  } satisfies Record<SourceTap, Stage>
  chain.sources = SOURCE_TAPS.map(t => sources[t])
  const gateLine = {
    fm: fmChip,
    pcm: pcmKeys,
    mono: monoSynth,
    lead: leadSynth,
  } satisfies Record<GatedDest, { gateOff(semitone: number): void }>
  return {
    chain,
    toyChip,
    toyDrum,
    fmChip,
    pcmKeys,
    monoSynth,
    melody,
    leadSynth,
    prattle,
    leadMelody,
    sampler,
    fourTrack,
    sheet,
    bottle,
    glitchBuf,
    transport,
    rail,
    supplies,
    runTransport(tune: boolean, drums: boolean) {
      if (transport.tune && !tune) pcmKeys.releaseGated()
      transport.tune = tune
      transport.drums = drums
    },
    keybeds: {
      toy: { chip: toyChip, voices: ToyChip.MAX_SOUNDING },
      fm: { chip: fmChip, voices: 4 },
      pcm: { chip: pcmKeys, voices: PcmKeys.MAX_SOUNDING },
      mono: { chip: monoSynth, voices: 1 },
      lead: { chip: leadSynth, voices: 1 },
    },
    noteOff(semitone: number) {
      toyChip.noteOff(semitone)
      for (const dest of GATE_LINE) gateLine[dest].gateOff(semitone)
    },
  }
}

// Offline rendering (tests): both ROM sequencers run from the first sample.
export function buildChain(sr: number, seed = 1): Chain {
  const built = buildBender(sr, seed)
  built.transport.tune = true
  built.transport.drums = true
  return built.chain
}
