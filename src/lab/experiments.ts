import { DEFAULT_CONTROLS, isControlKey } from '../controls.ts'
import { VOICE_LABELS, parseRow } from '../drums.ts'
import { RADIO_RIVAL } from '../dsp/stages/radio.ts'
import { MACHINES } from '../machines.ts'
import { PEDALS as PEDAL_UNITS } from '../pedals.ts'
import {
  BEND_SLOT_KEYS,
  BENDS as BEND_UNITS,
  GROUPS,
  bendAt,
  groupKeys,
} from '../ui/controls/index.ts'
import { applyCut, CUTS, cutStands } from '../ui/presets/cuts.ts'
import { applyRig, rigStands, rigsFor } from '../ui/presets/rigs.ts'

import type { ControlKey, Controls } from '../controls.ts'
import type { Group } from '../ui/controls/index.ts'
import type { PadWords } from './sticks.ts'

// One stage of the board at a time. Every experiment works on the one engine,
// so a bend left on in one is still on in the next, and Start over puts back
// only the stage on screen. The combinations, which run several stages at once
// off one pad, are in wild/.
export interface Experiment {
  id: string
  /** The panel group it opens, by the name the app's panel uses. */
  group: string
  /** What it is, under its name. */
  kind: string
  /** What it does to the sound, in a sentence. */
  blurb: string
  shelf: Shelf
  /** The knob that makes it heard: its level, its mix or its amount. */
  level: ControlKey
  /** The beat and the tune every other stage plays through. It stays on, so
      it has no switch and no place in the count of stages on. */
  bed?: true
  /** The sixteen letters were taken when it came, so none switches it. */
  letterless?: true
  /** The two knobs the pad sweeps, across and up. */
  pad: readonly [ControlKey, ControlKey]
  /** The pad's name and edges, on a page where it stands beside others. */
  words?: PadWords
  /** The throws beside the pad, by name. */
  throws: readonly string[]
  /** What it takes to hear the stage at all, put in when the stage is still at
      stock: a bend with its mix at zero is a bend that is not there. Holds
      `level` unless the stage boots audible. */
  needs?: Partial<Controls>
}

export const SHELVES = [
  'Sound sources',
  'Bends',
  'Pedals',
  'Around the board',
] as const
export type Shelf = (typeof SHELVES)[number]

const SOURCES: Shelf = 'Sound sources'
const BENDS: Shelf = 'Bends'
const PEDALS: Shelf = 'Pedals'
const BOARD: Shelf = 'Around the board'

export const EXPERIMENTS: readonly Experiment[] = [
  {
    id: 'plinky',
    group: 'Plinky',
    kind: 'toy keyboard',
    shelf: SOURCES,
    blurb: 'A toy keyboard chip playing its demo tune.',
    level: 'chipLevel',
    bed: true,
    pad: ['chipClockX', 'chipStepTap'],
    words: {
      name: 'Runaway clock',
      across: ['slow', 'fast'],
      up: ['even', 'high notes rush'],
    },
    throws: ['brake', 'reboot', 'unplug'],
  },
  {
    id: 'clatter',
    group: 'Clatter',
    kind: 'toy drums',
    shelf: SOURCES,
    blurb: 'A toy drum machine playing a plain beat.',
    level: 'drumLevel',
    bed: true,
    pad: ['drumTune', 'drumDecay'],
    throws: ['drop', 'stutter', 'cut'],
  },
  {
    id: 'glint',
    group: 'Glint',
    kind: 'FM chip',
    shelf: SOURCES,
    blurb: 'A four-voice FM chip playing along with the toy.',
    level: 'fmLevel',
    pad: ['fmBright', 'fmFeedback'],
    throws: ['stutter', 'stop', 'cut'],
    needs: { fmLevel: 0.6 },
  },
  {
    id: 'growler',
    group: 'Growler',
    kind: 'mono synth',
    shelf: SOURCES,
    blurb: 'A mono synth with a resonant filter.',
    level: 'monoLevel',
    pad: ['monoCutoff', 'monoEmph'],
    words: {
      name: 'Filter',
      across: ['dark', 'bright'],
      up: ['smooth', 'rings'],
    },
    throws: ['dive', 'stutter', 'stop'],
    needs: { monoLevel: 0.6 },
  },
  {
    id: 'chaos',
    group: 'Chaos osc',
    kind: 'cross-modulated oscillators',
    shelf: SOURCES,
    blurb: 'Two oscillators modulating each other.',
    level: 'oscLevel',
    pad: ['oscAHz', 'oscXmod'],
    throws: ['dive', 'crush', 'stop'],
    needs: { oscLevel: 0.4 },
  },
  {
    id: 'parlor',
    group: 'Parlor',
    kind: 'home keyboard',
    shelf: SOURCES,
    blurb: 'A home keyboard playing sampled voices from ROM.',
    level: 'pcmLevel',
    pad: ['pcmClockX', 'pcmTone'],
    throws: ['brake', 'stutter', 'cut'],
    needs: { pcmLevel: 0.6 },
  },
  {
    id: 'howler',
    group: 'Howler',
    kind: 'lead synth',
    shelf: SOURCES,
    blurb: "A three-oscillator lead synth playing along with the toy's tune.",
    level: 'leadLevel',
    pad: ['leadCutoff', 'leadEmph'],
    throws: ['dive', 'stutter', 'stop'],
    needs: { leadLevel: 0.6 },
  },
  {
    id: 'prattle',
    group: 'Prattle',
    kind: 'speech chip',
    shelf: SOURCES,
    blurb:
      "A talking toy's speech chip saying a syllable on each hat, its pitch and speed set by one clock.",
    level: 'talkLevel',
    pad: ['talkClock', 'talkInflect'],
    throws: ['stutter', 'reboot', 'cut'],
    // The chip says its phrase once as the board starts, while its level is
    // still down, so the lab has each hat speak the next syllable.
    needs: { talkLevel: 0.7, talkStruck: VOICE_LABELS.indexOf('hat') + 1 },
  },
  {
    id: 'sheet',
    group: 'Sheet',
    kind: 'struck steel',
    shelf: SOURCES,
    blurb:
      'A hanging steel sheet, struck now and then, that hums along with the board.',
    level: 'sheetLevel',
    pad: ['sheetSize', 'sheetStrikes'],
    throws: ['stutter', 'stop', 'cut'],
    needs: { sheetLevel: 0.8 },
  },
  {
    id: 'bottle',
    group: 'Bottle',
    kind: 'struck glass',
    shelf: SOURCES,
    blurb:
      'A glass bottle with a contact mic, tapped now and then, that sings along with the board.',
    level: 'bottleLevel',
    pad: ['bottleSize', 'bottleFill'],
    throws: ['stutter', 'stop', 'cut'],
    // Struck on the hats, so the glass speaks as the stage opens.
    needs: {
      bottleLevel: 1.5,
      bottleStruckBy: VOICE_LABELS.indexOf('hat') + 1,
    },
  },
  {
    id: 'spool',
    group: 'Spool',
    kind: 'tape loop',
    shelf: SOURCES,
    blurb:
      'A short tape loop that records the board and plays it back, pass after pass.',
    level: 'sampleLevel',
    pad: ['sampleSpeed', 'loopWear'],
    throws: ['brake', 'stutter', 'stop'],
    // The same length as the tape combination: a reel keeps the length it was
    // first threaded at.
    needs: { sampleLevel: 1, loopRec: 0.7, loopSecs: 2, loopErase: 0.5 },
  },
  {
    id: 'crusher',
    group: 'Crusher',
    kind: 'bit crusher',
    shelf: BENDS,
    blurb:
      'Throws away bits and sample rate, so the sound turns gritty and aliased.',
    level: 'crushMix',
    pad: ['srHz', 'bits'],
    throws: ['crush', 'stutter', 'cut'],
    needs: { crushMix: 1, bits: 6, srHz: 8000 },
  },
  {
    id: 'clipper',
    group: 'Clipper',
    kind: 'distortion',
    shelf: BENDS,
    blurb: 'Drives the signal into a clipping circuit until it distorts.',
    level: 'distMix',
    pad: ['distToneHz', 'driveDb'],
    throws: ['crush', 'drop', 'cut'],
    needs: { distMix: 1, driveDb: 24 },
  },
  {
    id: 'filter',
    group: 'Screech filter',
    kind: 'resonant filter',
    shelf: BENDS,
    blurb:
      'A resonant filter that screams once the resonance passes self-oscillation.',
    level: 'filtMix',
    pad: ['filtHz', 'filtRes'],
    throws: ['dive', 'stutter', 'stop'],
    needs: { filtMix: 1, filtHz: 1200, filtRes: 0.9 },
  },
  {
    id: 'comb',
    group: 'Comb',
    kind: 'comb filter',
    shelf: BENDS,
    blurb:
      'A short delay fed back on itself, so everything rings at one pitch.',
    level: 'combMix',
    pad: ['combHz', 'combFb'],
    throws: ['spin', 'stutter', 'cut'],
    needs: { combMix: 0.8, combFb: 0.9 },
  },
  {
    id: 'glitch',
    group: 'Glitch buffer',
    kind: 'stutter buffer',
    shelf: BENDS,
    blurb:
      'Grabs short slices of the sound and repeats or reverses them at random.',
    level: 'glitchMix',
    pad: ['glitchSliceMs', 'glitchProb'],
    throws: ['stutter', 'stop', 'reboot'],
    needs: { glitchMix: 1, glitchProb: 0.5 },
  },
  {
    id: 'ring',
    group: 'Ring mod',
    kind: 'ring modulator',
    shelf: BENDS,
    blurb: 'Multiplies the sound by a carrier for bell-like, metallic tones.',
    level: 'ringMix',
    pad: ['ringHz', 'ringDepth'],
    throws: ['dive', 'stutter', 'cut'],
    needs: { ringMix: 0.8 },
  },
  {
    id: 'shifter',
    group: 'Freq shifter',
    kind: 'frequency shifter',
    shelf: BENDS,
    blurb:
      'Moves every frequency up by the same number of hertz, so the harmonics stop lining up.',
    level: 'shiftMix',
    pad: ['shiftHz', 'shiftFb'],
    throws: ['spin', 'stop', 'cut'],
    needs: { shiftMix: 0.8 },
  },
  {
    id: 'codec',
    group: 'Codec',
    kind: 'broken audio codec',
    shelf: BENDS,
    blurb: 'A low-bitrate audio codec dropping packets and misreading bits.',
    level: 'codecMix',
    pad: ['codecRate', 'codecLoss'],
    throws: ['stutter', 'reboot', 'cut'],
    needs: { codecMix: 1 },
  },
  {
    id: 'octave',
    group: 'Octave',
    kind: 'octave divider',
    shelf: BENDS,
    blurb:
      'Divides the pitch down an octave or two, the way a cheap octave pedal tracks a note.',
    level: 'octMix',
    pad: ['octBreakHz', 'octSub'],
    throws: ['dive', 'drop', 'stop'],
    needs: { octMix: 1 },
  },
  {
    id: 'radio',
    group: 'Radio',
    kind: 'FM transmitter and set',
    shelf: BENDS,
    blurb:
      'Broadcasts the board to a pocket radio while the drum box fights it for the station.',
    level: 'radioMix',
    pad: ['radioDial', 'radioDist'],
    throws: ['drop', 'unplug', 'cut'],
    needs: {
      radioMix: 1,
      radioRival: RADIO_RIVAL.indexOf('Clatter'),
      radioPower: -2,
      radioGap: 700,
    },
    letterless: true,
  },
  {
    id: 'tv',
    group: 'TV',
    kind: 'horizontal hold',
    shelf: BENDS,
    blurb:
      'Draws the board as lines on a television that has lost its hold, so the drums turn into a note.',
    level: 'tvMix',
    pad: ['tvLine', 'tvHold'],
    throws: ['drop', 'stutter', 'cut'],
    needs: { tvMix: 1 },
    letterless: true,
  },
  {
    id: 'rackverb',
    group: 'Rack verb',
    kind: 'digital reverb',
    shelf: BENDS,
    blurb: 'An early digital reverb built on a small memory and a slow clock.',
    level: 'rackMix',
    pad: ['rackSize', 'rackDecay'],
    throws: ['crash', 'stop', 'cut'],
    needs: { rackMix: 0.5 },
  },
  {
    id: 'gnash',
    group: 'Gnash',
    kind: 'fuzz pedal',
    shelf: PEDALS,
    blurb: 'A fuzz pedal on a battery you can run down.',
    level: 'stompMix',
    pad: ['stompTone', 'stompDrive'],
    throws: ['drop', 'crush', 'cut'],
    needs: { stompMix: 1, stompLevel: 0.7 },
  },
  {
    id: 'wraith',
    group: 'Wraith',
    kind: 'tape echo',
    shelf: PEDALS,
    blurb: 'A tape echo whose repeats run away past a feedback of 1.',
    level: 'dlyMix',
    pad: ['delayMs', 'dlyFb'],
    throws: ['spin', 'brake', 'cut'],
    needs: { dlyMix: 0.6 },
  },
  {
    id: 'boing',
    group: 'Boing',
    kind: 'spring reverb',
    shelf: PEDALS,
    blurb: 'A spring reverb tank.',
    level: 'revMix',
    pad: ['revDecayS', 'revBoing'],
    throws: ['crash', 'stop', 'cut'],
    needs: { revMix: 0.5 },
  },
  {
    id: 'ricochet',
    group: 'Ricochet',
    kind: 'bucket-brigade echo',
    shelf: PEDALS,
    blurb:
      'A bucket-brigade echo, which rings at short times and high feedback.',
    level: 'echoLevel',
    pad: ['echoMs', 'echoFb'],
    throws: ['spin', 'stop', 'cut'],
    needs: { echoLevel: 0.6 },
  },
  {
    id: 'chorale',
    group: 'Chorale',
    kind: 'chorus ensemble',
    shelf: PEDALS,
    blurb:
      'A chorus ensemble that thickens the sound with wobbling copies of itself.',
    level: 'ensMix',
    pad: ['ensRate', 'ensDepth'],
    throws: ['stutter', 'stop', 'cut'],
    needs: { ensMix: 0.7 },
  },
  {
    id: 'ember',
    group: 'Ember',
    kind: 'valve amp',
    shelf: PEDALS,
    blurb: 'A valve guitar amp and its speaker.',
    level: 'ampMix',
    pad: ['ampTreble', 'ampGain'],
    throws: ['drop', 'crush', 'cut'],
    needs: { ampMix: 1, ampLevel: 0.7 },
  },
  {
    id: 'feedback',
    group: 'Feedback bus',
    kind: 'the board fed back into itself',
    shelf: BOARD,
    blurb: "Sends the board's output back into its input.",
    level: 'fbAmt',
    pad: ['fbDelayMs', 'fbAmt'],
    throws: ['spin', 'stop', 'cut'],
    needs: { fbAmt: 0.5 },
  },
  {
    id: 'tape',
    group: 'Tape machine',
    kind: 'the master tape',
    shelf: BOARD,
    blurb:
      'Records the whole mix to worn tape, with wow, flutter and dropouts.',
    level: 'tapeMix',
    pad: ['tapeWow', 'tapeDrop'],
    throws: ['brake', 'stop', 'stutter'],
    needs: { tapeMix: 1 },
  },
  {
    id: 'brownout',
    group: 'Brownout',
    kind: 'a supply that sags',
    shelf: BOARD,
    blurb: 'A power supply that sags and drops out under load.',
    level: 'brownAmt',
    pad: ['brownRate', 'brownAmt'],
    throws: ['reboot', 'unplug', 'stop'],
    needs: { brownAmt: 0.4 },
  },
]

/** The stages a letter switches: the bends, then the pedals, in the list's
    order, one to each of the sixteen letters the app plays notes on. */
export const KEYED: readonly Experiment[] = EXPERIMENTS.filter(
  e => !e.letterless && (e.shelf === BENDS || e.shelf === PEDALS),
)

export const experimentById = (id: string | null): Experiment =>
  EXPERIMENTS.find(e => e.id === id) ?? EXPERIMENTS[0]!

export const groupOf = (e: Experiment): Group => {
  const group = GROUPS.find(g => g.name === e.group)
  if (!group) throw new Error(`No panel group named ${e.group}`)
  return group
}

// The stock board has the kit's pattern empty. The lab starts on a plain beat,
// so the kit and every stage after it have something to play.
const groove = (kick: string, snare: string, hat: string) => ({
  drumKick: parseRow(kick).mask,
  drumSnare: parseRow(snare).mask,
  drumHat: parseRow(hat).mask,
})

export const LAB_BOARD: Partial<Controls> = groove(
  'x.....x...x.....',
  '....x.......x...',
  'x.x.x.x.x.x.x.x.',
)

// Six slots run bends, and only the bends in them are on the chain. A bend
// with no slot takes the first one whose bend is silent or bypassed, or the
// last.
const silent = (c: Controls, slot: number) => {
  const b = bendAt(slot)
  return b === undefined || c[b.mix] === 0 || c[b.mute] === 1
}

function slotKeyFor(e: Experiment, c: Controls): ControlKey | undefined {
  if (!BEND_UNITS.some(b => b.group === e.group)) return undefined
  if (BEND_SLOT_KEYS.some(k => bendAt(c[k])?.group === e.group))
    return undefined
  return BEND_SLOT_KEYS.find(k => silent(c, c[k])) ?? BEND_SLOT_KEYS.at(-1)!
}

/** The slot that puts the stage's bend on the chain, when it is not there. */
export function slotFor(e: Experiment, c: Controls): Partial<Controls> {
  const key = slotKeyFor(e, c)
  if (key === undefined) return {}
  return { [key]: BEND_UNITS.findIndex(b => b.group === e.group) + 1 }
}

/** The panel name of the sounding bend that bringing `e` in takes off the
    chain, when all six slots are sounding. */
export function bumps(e: Experiment, c: Controls): string | undefined {
  const key = slotKeyFor(e, c)
  if (key === undefined || silent(c, c[key])) return undefined
  return bendAt(c[key])?.group
}

/** The needs a stage still at stock lacks. A knob the reader has moved stays
    where they put it. */
export function missingNeeds(e: Experiment, c: Controls): Partial<Controls> {
  const out: Partial<Controls> = slotFor(e, c)
  for (const [k, v] of Object.entries(e.needs ?? {}))
    if (isControlKey(k) && c[k] === DEFAULT_CONTROLS[k]) out[k] = v
  return out
}

/** Every control the stage owns back to where the lab started it, then what
    it takes to hear it. */
export function startOverPatch(e: Experiment): Partial<Controls> {
  const start: Controls = { ...DEFAULT_CONTROLS, ...LAB_BOARD }
  const out: Partial<Controls> = {}
  for (const k of groupKeys(e.group)) out[k] = start[k]
  return { ...out, ...e.needs, ...slotFor(e, { ...DEFAULT_CONTROLS, ...out }) }
}

const MUTES = new Map<string, ControlKey>([
  ...BEND_UNITS.map(b => [b.group, b.mute] as const),
  ...PEDAL_UNITS.map(p => [p.group, p.mute] as const),
  ...MACHINES.flatMap(m => ('mute' in m ? [[m.name, m.mute] as const] : [])),
])

/** The stage's bypass, where it has one. */
export const muteOf = (e: Experiment): ControlKey | undefined =>
  MUTES.get(e.group)

/** Every knob the stage owns, its bypass with them. */
export function keysOf(e: Experiment): readonly ControlKey[] {
  const mute = muteOf(e)
  return mute ? [...groupKeys(e.group), mute] : groupKeys(e.group)
}

/** Where `level` sits when the stage is brought in. */
export const levelOn = (e: Experiment): number =>
  e.needs?.[e.level] ?? DEFAULT_CONTROLS[e.level]

/** Whether the stage is adding anything to what you hear. */
export function isOn(e: Experiment, c: Controls): boolean {
  const mute = MUTES.get(e.group)
  return (
    c[e.level] > 0 &&
    (mute === undefined || c[mute] === 0) &&
    Object.keys(slotFor(e, c)).length === 0
  )
}

/** The writes that switch the stage in or out. Out bypasses it where it has a
    bypass, so its settings come back with it, and turns it down where not. */
export function switchPatch(
  e: Experiment,
  c: Controls,
  on: boolean,
): Partial<Controls> {
  const mute = MUTES.get(e.group)
  if (!on) return mute ? { [mute]: 1 } : { [e.level]: 0 }
  return {
    ...(mute ? { [mute]: 0 } : {}),
    ...(c[e.level] > 0 ? {} : { [e.level]: levelOn(e) }),
    ...slotFor(e, c),
  }
}

/** A named setting of the stage, off the app's own cuts and rigs. */
export interface Preset {
  name: string
  blurb: string
  apply: (c: Controls) => Controls
  stands: (c: Controls) => boolean
}

export function presetsFor(e: Experiment): Preset[] {
  // Applied, then switched in, so a preset is always one you can hear.
  const heard = (c: Controls) => ({ ...c, ...switchPatch(e, c, true) })
  return [
    ...rigsFor(e.group).map(rig => ({
      name: rig.name,
      blurb: rig.blurb,
      apply: (c: Controls) => heard(applyRig(rig, c)),
      stands: (c: Controls) => rigStands(rig, c),
    })),
    ...CUTS.filter(cut => cut.group === e.group).map(cut => ({
      name: cut.name,
      blurb: cut.blurb,
      apply: (c: Controls) => heard(applyCut(cut, c)),
      stands: (c: Controls) => cutStands(cut, c),
    })),
  ]
}
