import { choiceValue } from '../ui/controls/index.ts'

import type { Controls } from '../controls.ts'
import type { Axis } from './wild/wild.ts'

// Small pads side by side on a stage's page, in place of its one big pad. Each
// has one job and moves only its own stage's knobs, so two can be ridden at
// once and a move recorded on one plays on under another.

/** The words at an axis's low end and at its high end. */
export type Ends = readonly [low: string, high: string]

/** What a pad says about itself: its name, and what each edge does. */
export interface PadWords {
  name: string
  across: Ends
  up: Ends
}

export interface Stick {
  /** Lower-case letters and digits, and no stage's or combination's id. It
      goes in links. */
  id: string
  /** The id of the stage whose page it is on. */
  stage: string
  words: PadWords
  across: Axis
  up: Axis
  /** Knobs its axes need standing somewhere before they do anything. A hand on
      the pad puts them there. */
  set?: Partial<Controls>
  /** Knobs that give its axes something to work on, put in by the first touch
      where they are still at stock. One the reader has moved stays. */
  needs?: Partial<Controls>
  /** What a hand is told when that happens. */
  needsNote?: string
}

export const STICKS: readonly Stick[] = [
  {
    id: 'lostplace',
    stage: 'plinky',
    words: {
      name: 'Lost its place',
      across: ['chops', 'growls'],
      up: ['in order', 'jumps about'],
    },
    set: { chipBendSpot: choiceValue('chipBendSpot', 'counter') },
    // The counter stalls on a held note, the note fades on, and the chop turns
    // the fade into thin bright pulses. The stock tune holds nothing.
    needs: { chipTune: choiceValue('chipTune', 'für elise') },
    needsNote: 'Playing für elise: this pad works on held notes.',
    across: {
      name: 'chop',
      // Past 0.9 the chop is slower than a note and mostly adds gaps.
      moves: [
        ['chipPwm', 0.35, 0.9],
        ['chipEnvDiv', 0, 0.5, 'late'],
      ],
    },
    up: {
      name: 'jumps',
      // The pot has the order scrambled by a quarter of its turn, and
      // crosstalk carries the rest of the way up.
      moves: [
        ['chipBendPot', 0, 1],
        ['chipCrosstalk', 0, 1, 'late'],
      ],
    },
  },
  {
    id: 'screamstall',
    stage: 'plinky',
    words: {
      name: 'Screams and stalls',
      across: ['clean', 'screams'],
      up: ['steady', 'races, dies'],
    },
    // Hard sync does little below its middle.
    across: { name: 'scream', moves: [['chipHardSync', 0, 1, 'early']] },
    up: { name: 'stall', moves: [['chipPump', 0, 0.6]] },
  },
  {
    id: 'frozenpitch',
    stage: 'growler',
    words: {
      name: 'Frozen mid-bend',
      across: ['bends', 'folds up'],
      up: ['slides', 'freezes'],
    },
    // The output drags its own pitch about, and the strobe holds whatever pitch
    // it had got to. With the loop at nothing the strobe has nothing to catch.
    across: {
      name: 'pitch loop',
      moves: [
        ['monoLoopPitch', 0.3, 1],
        ['monoFold', 0, 0.6, 'late'],
      ],
    },
    up: { name: 'strobe', moves: [['monoStrobe', 0, 1]] },
  },
  {
    id: 'fedtoitself',
    stage: 'growler',
    words: {
      name: 'Fed to itself',
      across: ['smooth', 'gnarls'],
      up: ['in tune', 'howls'],
    },
    across: { name: 'filter loop', moves: [['monoLoopCutoff', 0, 1]] },
    up: {
      name: 'howl',
      moves: [
        ['monoLoopSync', 0, 0.6],
        ['monoLoop', 0, 1, 'late'],
      ],
    },
  },
]

export const sticksOf = (stage: string): readonly Stick[] =>
  STICKS.filter(s => s.stage === stage)
