import {
  DEFAULT_CONTROLS,
  isControlKey,
  type ControlKey,
  type Controls,
} from '../../controls.ts'
import { AMP_CAB, AMP_VOICE } from '../../dsp/stages/amp.ts'
import { choiceValue, GROUPS, groupKeys, sliderFor } from '../controls/index.ts'

// A whole stage set up, where a cut is three controls under one heading. Some
// machines only say anything with every knob on the panel pointing the same
// way: the feedback desk is sixteen controls of which any one alone does
// nothing audible, and the settings worth hearing are particular combinations
// of a send, a delay time, a destination and how hard the return amps are being
// asked to run. Press one and the rows underneath say what it was, which is the
// same bargain the cuts make — a way in that leaves the settings on screen.
export interface RigDef {
  group: string
  name: string
  blurb: string
  patch: Partial<Controls>
}

// A rig may reach outside its own stage, and two of these have to: a return
// soldered to the oscillator's FM pin or to the toy's supply is a wire to a
// machine that boots silent, and a rig you cannot hear teaches nothing. Only
// the stage's own controls go back to stock when one lands, so what a rig
// brings up elsewhere stays yours to turn down.
const EMPTY = '\u2014'

/** A bend by the short name the slot wears, off the slots' own choice list. */
const slot = (label: string) => choiceValue('bendSlot0', label)

// The settings the ordering rigs are demonstrated with, shared by both halves
// of each pair, because the pair is only worth pressing twice if the one thing
// that differs between them is which stage came first.
const CRUSH = { bits: 5, srHz: 6000, crushMix: 1 }
const FILTER = { filtHz: 900, filtRes: 1.05, filtDriveDb: 6, filtMix: 1 }
const FUZZ = {
  distMode: choiceValue('distMode', 'fuzz'),
  driveDb: 30,
  distToneHz: 6000,
  distMix: 1,
}
const COMB = { combHz: 220, combFb: 0.95, combDampHz: 5000, combMix: 0.8 }
const GLITCH = {
  glitchProb: 0.8,
  glitchSliceMs: 90,
  glitchRepeat: 4,
  glitchRevProb: 0.4,
  glitchMix: 1,
}

/** An effect script by name, off the effect button's own list. */
const fmEffect = (name: string) => choiceValue('fmEffect', name)

export const RAVE_STAB: Partial<Controls> = {
  fmLevel: 1.2,
  fmAlloc: choiceValue('fmAlloc', 'all four'),
  fmStack: choiceValue('fmStack', 'minor'),
  fmVoice: choiceValue('fmVoice', 'brass'),
  fmBright: 1.3,
  fmFeedback: 6,
  fmModRatio: choiceValue('fmModRatio', '0.5×'),
  fmCarRatio: choiceValue('fmCarRatio', '0.5×'),
  fmClockX: 4,
  fmDrive: 18,
  fmLength: 0.06,
}

export const RIGS: RigDef[] = [
  {
    group: 'Feedback bus',
    name: 'one squeal',
    blurb:
      'The whole of the no-input mixer in four controls — one send round a short cord, tilted bright, into amps that saturate',
    patch: {
      fbAmt: 0.5,
      fbDelayMs: 1.7,
      fbTone: 0.3,
      fbRails: 0.35,
    },
  },
  {
    group: 'Feedback bus',
    name: 'slow throb',
    blurb:
      'Two strips a few tenths of a millisecond apart, so the two squeals sit close in pitch without locking together — the beat is the difference between the two cords',
    patch: {
      fbAmt: 0.4,
      fbDelayMs: 3.4,
      fbTone: 0.25,
      fb2Amt: 0.37,
      fb2Ms: 3.9,
      fb2Tone: -0.2,
      fbRails: 0.45,
    },
  },
  {
    group: 'Feedback bus',
    name: 'never settles',
    blurb:
      'Three cords of no common length wired into a ring, each recirculating its neighbour — a squeal, a flutter and an echo with no mode that any of them settles into, wandering untouched',
    patch: {
      fbAmt: 0.32,
      fbDelayMs: 2.6,
      fbTone: 0.35,
      fb2Amt: 0.29,
      fb2Ms: 37,
      fb2Tone: 0,
      fb3Amt: 0.26,
      fb3Ms: 121,
      fb3Tone: -0.35,
      fbCross: 0.9,
      fbRails: 0.5,
      fbSag: 0.35,
    },
  },
  {
    group: 'Feedback bus',
    name: 'motorboat',
    blurb:
      'A dried-out coupling cap on the return: the loop climbs, walks its bias to cutoff, dies, drains and does it again — a rhythm out of a desk with no clock on it',
    patch: {
      fbAmt: 1.2,
      fbDelayMs: 9,
      fbTone: -0.2,
      fbRails: 0.6,
      fbBlock: 0.75,
    },
  },
  {
    group: 'Feedback bus',
    name: 'buzzsaw octave',
    blurb:
      'One loud strip into hard rails set well apart — the wave squares off on one half before the other, so what comes back is an octave under the squeal and a pile of dc',
    patch: {
      fbAmt: 0.55,
      fbDelayMs: 2.4,
      fbTone: 0.15,
      fbRails: 1,
      fbAsym: 0.6,
    },
  },
  {
    group: 'Feedback bus',
    name: 'hash',
    blurb:
      'Three squeals a hair apart through amps too slow to follow any of them — the slew limiter acts on the sum, so the result differs from limiting either part, and none of it has harmonics',
    patch: {
      fbAmt: 0.32,
      fbDelayMs: 1.9,
      fbTone: 0.4,
      fb2Amt: 0.29,
      fb2Ms: 2.3,
      fb2Tone: 0.15,
      fb3Amt: 0.27,
      fb3Ms: 2.9,
      fb3Tone: -0.1,
      fbCross: 0.4,
      fbRails: 0.8,
      fbSlew: 0.7,
      fbAsym: -0.3,
    },
  },
  {
    group: 'Feedback bus',
    name: 'browns out the toy',
    blurb:
      'The return soldered to the supply rail the toy runs on — the louder the desk squeals the less rail is left to make the tune from, and the tune feeds the desk',
    patch: {
      chipLevel: 0.85,
      fbAmt: 1.1,
      fbDelayMs: 60,
      fbTone: -0.3,
      fbDest: choiceValue('fbDest', 'chip rail'),
      fbRails: 0.5,
      fbSag: 0.8,
    },
  },
  {
    group: 'Feedback bus',
    name: 'the loop picks the note',
    blurb:
      'The return on oscillator A’s FM pin, on a cord long enough to hear go round — the loop sets the pitch',
    patch: {
      oscLevel: 0.7,
      fbAmt: 0.55,
      fbDelayMs: 140,
      fbTone: -0.4,
      fbDest: choiceValue('fbDest', 'osc FM'),
      fbRails: 0.4,
      fbSag: 0.3,
    },
  },
  {
    group: 'Signal order',
    name: 'crush, then filter',
    blurb:
      'A five-bit decimator with the filter after it — everything the crusher folded down comes back through 900 Hz, so the aliasing is inside the growl',
    patch: {
      bendSlot0: slot('crush'),
      bendSlot1: slot('filt'),
      bendSlot2: slot(EMPTY),
      bendSlot3: slot(EMPTY),
      bendSlot4: slot(EMPTY),
      bendSlot5: slot(EMPTY),
      ...CRUSH,
      ...FILTER,
    },
  },
  {
    group: 'Signal order',
    name: 'filter, then crush',
    blurb:
      'The same two stages the other way round: the filter passes a band and the crusher folds *that* down, so the aliases sit above the filter and reach the output — the pair to hear against *crush, then filter*',
    patch: {
      bendSlot0: slot('filt'),
      bendSlot1: slot('crush'),
      bendSlot2: slot(EMPTY),
      bendSlot3: slot(EMPTY),
      bendSlot4: slot(EMPTY),
      bendSlot5: slot(EMPTY),
      ...CRUSH,
      ...FILTER,
    },
  },
  {
    group: 'Signal order',
    name: 'fuzz into the comb',
    blurb:
      'Fuzz first, so the comb is given a wave that is already square and rings on its harmonics — a tuned string plucked by a distortion pedal',
    patch: {
      bendSlot0: slot('dist'),
      bendSlot1: slot('comb'),
      bendSlot2: slot(EMPTY),
      bendSlot3: slot(EMPTY),
      bendSlot4: slot(EMPTY),
      bendSlot5: slot(EMPTY),
      ...FUZZ,
      ...COMB,
    },
  },
  {
    group: 'Signal order',
    name: 'comb into the fuzz',
    blurb:
      'The comb first, so what reaches the fuzz is a handful of loud resonant peaks — they intermodulate against each other in the clipper and come out as a chord absent from the input',
    patch: {
      bendSlot0: slot('comb'),
      bendSlot1: slot('dist'),
      bendSlot2: slot(EMPTY),
      bendSlot3: slot(EMPTY),
      bendSlot4: slot(EMPTY),
      bendSlot5: slot(EMPTY),
      ...FUZZ,
      ...COMB,
    },
  },
  {
    group: 'Signal order',
    name: 'chopped, then rung',
    blurb:
      'The stutter ahead of the comb, so every repeat arrives at the string as a fresh pluck and the ring restarts with it',
    patch: {
      bendSlot0: slot('glitch'),
      bendSlot1: slot('comb'),
      bendSlot2: slot(EMPTY),
      bendSlot3: slot(EMPTY),
      bendSlot4: slot(EMPTY),
      bendSlot5: slot(EMPTY),
      ...GLITCH,
      ...COMB,
    },
  },
  {
    group: 'Signal order',
    name: 'rung, then chopped',
    blurb:
      'The stutter after the comb, so what gets sliced and played backwards is the ring itself — the same two stages, and the repeats now cut across the decay',
    patch: {
      bendSlot0: slot('comb'),
      bendSlot1: slot('glitch'),
      bendSlot2: slot(EMPTY),
      bendSlot3: slot(EMPTY),
      bendSlot4: slot(EMPTY),
      bendSlot5: slot(EMPTY),
      ...GLITCH,
      ...COMB,
    },
  },
  {
    group: 'Screech filter',
    name: 'dropped in the post',
    blurb: 'A dark low-pass that crackles along with whatever goes through it',
    patch: {
      filtHz: 520,
      filtRes: 0.85,
      filtDriveDb: 4,
      filtPop: 0.55,
      filtMix: 1,
    },
  },
  {
    group: 'Screech filter',
    name: 'sputter',
    blurb: 'Self-oscillating into a cap that keeps shorting',
    patch: {
      filtHz: 380,
      filtRes: 1.08,
      filtMode: 1,
      filtArc: 0.55,
      filtMix: 1,
    },
  },
  {
    group: 'Glint',
    name: 'below the keybed',
    blurb:
      'The chip’s crystal at a twentieth of its speed — the song drops four octaves into a sub-bass rumble, every envelope twenty times as long, with Drive fuzzing it',
    patch: { fmLevel: 0.8, fmClockX: 0.05, fmDrive: 18 },
  },
  {
    group: 'Glint',
    name: 'bird on fast-forward',
    blurb:
      'The processor’s crystal at sixteen times: the bird script writes faster than the envelopes can follow, and the call turns to static over a chip still in tune',
    patch: { fmLevel: 0.8, fmEffect: fmEffect('bird'), fmCpuClockX: 16 },
  },
  {
    group: 'Glint',
    name: 'rave stab',
    blurb:
      'The allocator keys all four channels a minor chord apart on a bright brass driven hard, and the crystal at four times cuts every envelope to a quarter: one key is a stab',
    patch: RAVE_STAB,
  },
  {
    group: 'Parlor',
    name: 'pad that overlaps',
    blurb:
      'A synth pad on eight voices that swells in slowly, holds each note through its ties and rings on under the next one. Write a chord across the three lanes of Plinky’s memory to hear it whole',
    patch: {
      pcmLevel: 1.3,
      pcmVoice: choiceValue('pcmVoice', 'synth pad'),
      pcmEnv: choiceValue('pcmEnv', 'pad'),
      pcmAttack: 0.7,
      pcmRelease: 2.6,
      pcmTone: 2400,
      pcmPoly: choiceValue('pcmPoly', '8'),
      pcmEnds: choiceValue('pcmEnds', 'as written'),
      pcmKeyGate: choiceValue('pcmKeyGate', 'all lanes'),
    },
  },
  {
    group: 'Parlor',
    name: 'felt piano that rings on',
    blurb:
      'The felt piano on eight voices, with every note left to fade under the ones after it',
    patch: {
      pcmLevel: 1.3,
      pcmVoice: choiceValue('pcmVoice', 'felt piano'),
      pcmEnv: choiceValue('pcmEnv', 'piano'),
      pcmRelease: 2.4,
      pcmTone: 3800,
      pcmPoly: choiceValue('pcmPoly', '8'),
      pcmEnds: choiceValue('pcmEnds', 'as written'),
      pcmKeyGate: choiceValue('pcmKeyGate', 'all lanes'),
    },
  },
  {
    group: 'Layercake',
    name: 'no-input mixer',
    blurb:
      'Track 1 takes its input from the desk’s aux return and sends to it, with its mid boosted at 700 Hz: the loop squeals there. Sweep track 1’s Mid freq to retune it, and Aux master to bring it in',
    patch: {
      fourLevel: 0.5,
      fourAux: 1,
      four1In: choiceValue('four1In', 'aux'),
      four1Fader: 0.8,
      four1Send: 1,
      four1MidHz: 700,
      four1Mid: 12,
    },
  },
  {
    group: 'Layercake',
    name: 'squeal through the echo',
    blurb:
      'Track 1 squeals as in *no-input mixer*, with track 2 taking its input from the board: what the desk sends comes back through the delay pedal and onto the bus again, so the squeal leaves echoes and the echoes feed it. The rig brings the delay pedal up',
    patch: {
      fourLevel: 0.5,
      fourAux: 1,
      four1In: choiceValue('four1In', 'aux'),
      four1Fader: 0.8,
      four1Send: 1,
      four1MidHz: 700,
      four1Mid: 12,
      four2In: choiceValue('four2In', 'board'),
      four2Fader: 0.6,
      echoLevel: 0.7,
    },
  },
  {
    group: 'Ember',
    name: 'dried-out cap',
    blurb:
      'The cathode caps have lost their value: thin, bright and a third of the gain, with the knobs turned up to make it back',
    patch: {
      ampVoice: AMP_VOICE.fender,
      ampGain: 0.85,
      ampMaster: 0.6,
      ampCap: 0.85,
      ampCab: AMP_CAB.open,
      ampLevel: 3,
      ampMix: 1,
    },
  },
  {
    group: 'Ember',
    name: 'dying output tube',
    blurb:
      'One output tube gone weak and arcing: lopsided, full of even harmonics, and frying between notes',
    patch: {
      ampVoice: AMP_VOICE.fender,
      ampGain: 0.35,
      ampMaster: 0.7,
      ampBias: 0.35,
      ampSag: 0.6,
      ampTube: 0.8,
      ampCab: AMP_CAB.closed,
      ampMix: 1,
    },
  },
  {
    group: 'Ember',
    name: 'microphonic',
    blurb:
      'The first tube picks up the cabinet through the tube’s mechanical resonance, so every loud note leaves a howl behind it',
    patch: {
      ampVoice: AMP_VOICE.marshall,
      ampGain: 0.5,
      ampMaster: 0.45,
      ampMicro: 0.6,
      ampCab: AMP_CAB.closed,
      ampLevel: -6,
      ampMix: 1,
    },
  },
]

export const rigsFor = (group: string): RigDef[] =>
  RIGS.filter(r => r.group === group)

// What a rig puts back before it writes: its own stage, and whatever the rest of
// the row reaches for outside it, so pressing a second rig is that rig rather
// than that rig plus what the first one left lying about — a chain named
// *filter, then crush* with the previous chain's comb still wet is not the thing
// it says it is.
//
// A level is the exception. Bringing a machine up is how a rig soldered to a
// chip that boots silent gets heard at all, and turning a machine off again is
// not the row's to do: it is the one control on the board that is only ever
// about whether you can hear something.
const CLEARS = new Map<string, ControlKey[]>()

function clears(group: string): ControlKey[] {
  let keys = CLEARS.get(group)
  if (!keys) {
    // Signal order draws two runs and a rig here only ever sets one of them —
    // its own clearScope says which, so pressing a bend-order rig leaves your
    // pedal order alone rather than putting it back to stock too.
    const scope = GROUPS.find(g => g.name === group)?.clearScope
    const set = new Set<ControlKey>(scope ?? groupKeys(group))
    for (const rig of rigsFor(group))
      for (const key of Object.keys(rig.patch).filter(isControlKey))
        if (sliderFor(key).role !== 'level') set.add(key)
    keys = [...set]
    CLEARS.set(group, keys)
  }
  return keys
}

export function applyRig(rig: RigDef, current: Controls): Controls {
  const next = { ...current }
  for (const key of clears(rig.group)) next[key] = DEFAULT_CONTROLS[key]
  return { ...next, ...rig.patch }
}

/** Whether the board is sitting exactly where this rig puts it — over the same
    controls the rig would clear, so a machine you have since turned down still
    leaves the rig standing and a mix you have moved does not. */
export const rigStands = (rig: RigDef, c: Controls): boolean =>
  clears(rig.group).every(
    key => c[key] === (rig.patch[key] ?? DEFAULT_CONTROLS[key]),
  )
