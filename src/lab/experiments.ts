import { DEFAULT_CONTROLS, isControlKey } from '../controls.ts'
import { parseRow } from '../drums.ts'
import {
  BEND_SLOT_KEYS,
  BENDS as BEND_UNITS,
  GROUPS,
  bendAt,
  groupKeys,
} from '../ui/controls/index.ts'

import type { ControlKey, Controls } from '../controls.ts'
import type { Group } from '../ui/controls/index.ts'

// One stage of the board at a time. Every experiment works on the one engine,
// so a bend left on in one is still on in the next, and Start over puts back
// only the stage on screen.
export interface Experiment {
  id: string
  /** The panel group it opens, by the name the app's panel uses. */
  group: string
  /** What it is, under its name. */
  kind: string
  shelf: Shelf
  /** The two knobs the pad sweeps, across and up. */
  pad: readonly [ControlKey, ControlKey]
  /** The throws beside the pad, by name. */
  throws: readonly string[]
  /** What it takes to hear the stage at all, put in when the stage is still at
      stock: a bend with its mix at zero is a bend that is not there. */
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
    pad: ['chipClockX', 'chipCrosstalk'],
    throws: ['brake', 'reboot', 'unplug'],
  },
  {
    id: 'clatter',
    group: 'Clatter',
    kind: 'toy drums',
    shelf: SOURCES,
    pad: ['drumTune', 'drumDecay'],
    throws: ['drop', 'stutter', 'cut'],
  },
  {
    id: 'glint',
    group: 'Glint',
    kind: 'FM chip',
    shelf: SOURCES,
    pad: ['fmBright', 'fmFeedback'],
    throws: ['stutter', 'stop', 'cut'],
    needs: { fmLevel: 0.6 },
  },
  {
    id: 'growler',
    group: 'Growler',
    kind: 'mono synth',
    shelf: SOURCES,
    pad: ['monoCutoff', 'monoEmph'],
    throws: ['dive', 'stutter', 'stop'],
    needs: { monoLevel: 0.6 },
  },
  {
    id: 'chaos',
    group: 'Chaos osc',
    kind: 'cross-modulated oscillators',
    shelf: SOURCES,
    pad: ['oscAHz', 'oscXmod'],
    throws: ['dive', 'crush', 'stop'],
    needs: { oscLevel: 0.4 },
  },
  {
    id: 'crusher',
    group: 'Crusher',
    kind: 'bit crusher',
    shelf: BENDS,
    pad: ['srHz', 'bits'],
    throws: ['crush', 'stutter', 'cut'],
    needs: { crushMix: 1, bits: 6, srHz: 8000 },
  },
  {
    id: 'clipper',
    group: 'Clipper',
    kind: 'distortion',
    shelf: BENDS,
    pad: ['distToneHz', 'driveDb'],
    throws: ['crush', 'drop', 'cut'],
    needs: { distMix: 1, driveDb: 24 },
  },
  {
    id: 'filter',
    group: 'Screech filter',
    kind: 'resonant filter',
    shelf: BENDS,
    pad: ['filtHz', 'filtRes'],
    throws: ['dive', 'stutter', 'stop'],
    needs: { filtMix: 1, filtHz: 1200, filtRes: 0.9 },
  },
  {
    id: 'comb',
    group: 'Comb',
    kind: 'comb filter',
    shelf: BENDS,
    pad: ['combHz', 'combFb'],
    throws: ['spin', 'stutter', 'cut'],
    needs: { combMix: 0.8, combFb: 0.9 },
  },
  {
    id: 'glitch',
    group: 'Glitch buffer',
    kind: 'stutter buffer',
    shelf: BENDS,
    pad: ['glitchSliceMs', 'glitchProb'],
    throws: ['stutter', 'stop', 'reboot'],
    needs: { glitchMix: 1, glitchProb: 0.5 },
  },
  {
    id: 'ring',
    group: 'Ring mod',
    kind: 'ring modulator',
    shelf: BENDS,
    pad: ['ringHz', 'ringDepth'],
    throws: ['dive', 'stutter', 'cut'],
    needs: { ringMix: 0.8 },
  },
  {
    id: 'shifter',
    group: 'Freq shifter',
    kind: 'frequency shifter',
    shelf: BENDS,
    pad: ['shiftHz', 'shiftFb'],
    throws: ['spin', 'stop', 'cut'],
    needs: { shiftMix: 0.8 },
  },
  {
    id: 'codec',
    group: 'Codec',
    kind: 'broken audio codec',
    shelf: BENDS,
    pad: ['codecRate', 'codecLoss'],
    throws: ['stutter', 'reboot', 'cut'],
    needs: { codecMix: 1 },
  },
  {
    id: 'octave',
    group: 'Octave',
    kind: 'octave divider',
    shelf: BENDS,
    pad: ['octBreakHz', 'octSub'],
    throws: ['dive', 'drop', 'stop'],
    needs: { octMix: 1 },
  },
  {
    id: 'gnash',
    group: 'Gnash',
    kind: 'fuzz pedal',
    shelf: PEDALS,
    pad: ['stompTone', 'stompDrive'],
    throws: ['drop', 'crush', 'cut'],
    needs: { stompMix: 1, stompLevel: 0.7 },
  },
  {
    id: 'wraith',
    group: 'Wraith',
    kind: 'tape echo',
    shelf: PEDALS,
    pad: ['delayMs', 'dlyFb'],
    throws: ['spin', 'brake', 'cut'],
    needs: { dlyMix: 0.6 },
  },
  {
    id: 'boing',
    group: 'Boing',
    kind: 'spring reverb',
    shelf: PEDALS,
    pad: ['revDecayS', 'revBoing'],
    throws: ['crash', 'stop', 'cut'],
    needs: { revMix: 0.5 },
  },
  {
    id: 'ember',
    group: 'Ember',
    kind: 'valve amp',
    shelf: PEDALS,
    pad: ['ampTreble', 'ampGain'],
    throws: ['drop', 'crush', 'cut'],
    needs: { ampMix: 1, ampLevel: 0.7 },
  },
  {
    id: 'feedback',
    group: 'Feedback bus',
    kind: 'the board fed back into itself',
    shelf: BOARD,
    pad: ['fbDelayMs', 'fbAmt'],
    throws: ['spin', 'stop', 'cut'],
    needs: { fbAmt: 0.5 },
  },
  {
    id: 'tape',
    group: 'Tape machine',
    kind: 'the master tape',
    shelf: BOARD,
    pad: ['tapeWow', 'tapeDrop'],
    throws: ['brake', 'stop', 'stutter'],
    needs: { tapeMix: 1 },
  },
  {
    id: 'brownout',
    group: 'Brownout',
    kind: 'a supply that sags',
    shelf: BOARD,
    pad: ['brownRate', 'brownAmt'],
    throws: ['reboot', 'unplug', 'stop'],
    needs: { brownAmt: 0.4 },
  },
]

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
// with no slot takes the first one whose bend is silent, or the last.
function slotFor(e: Experiment, c: Controls): Partial<Controls> {
  const at = BEND_UNITS.findIndex(b => b.group === e.group)
  if (at < 0) return {}
  if (BEND_SLOT_KEYS.some(k => bendAt(c[k])?.group === e.group)) return {}
  const quiet =
    BEND_SLOT_KEYS.find(k => {
      const b = bendAt(c[k])
      return b === undefined || c[b.mix] === 0
    }) ?? BEND_SLOT_KEYS.at(-1)!
  return { [quiet]: at + 1 }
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
