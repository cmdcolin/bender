import { engine } from '../engine/engine.ts'
import { confine, confineToOne } from './fitted.ts'
import {
  huntCandidates,
  mutate,
  randomLook,
  SCENARIOS,
  tailCandidates,
} from './presets/index.ts'

import type { Controls } from '../controls.ts'
import type { MorphSeconds } from './morph.ts'

// The plain roll and the edge hunt change only the stages on the map. A named
// roll's blurb names the stages it brings, and those join the map.
const confined = (roll: (c: Controls, rand: () => number) => Controls) => {
  const current = engine.controls.get()
  return confine(roll(current, Math.random), current, Math.random)
}

const confinedAll = (roll: (c: Controls, rand: () => number) => Controls[]) => {
  const current = engine.controls.get()
  return roll(current, Math.random).map(b => confine(b, current, Math.random))
}

const land = (target: Controls, seconds: MorphSeconds) => {
  engine.morphTo(target, seconds)
  engine.playIfStopped(target)
}

export interface Roll {
  name: string
  label: string
  blurb: string
  /** a hunt is not a roll and does not return a board; it goes and finds one */
  run: (seconds: MorphSeconds, onLanded: (ok: boolean) => void) => void
}

/** What the `randomize` button does. */
export const BLIND: Roll = {
  name: 'blind',
  label: 'randomize',
  blurb:
    'A random preset, nudged off itself, on the stages already on the board. Stages off the board stay off, and your song, pattern and levels stay put. The board menu has more ways to randomize.',
  run: seconds => land(confined(randomLook), seconds),
}

const HUNT: Roll = {
  name: 'hunt',
  label: 'hunt an edge',
  blurb:
    'Rolls six boards, plays each one, and keeps whichever came nearest running away — judged off the limiter, which is the only thing that can tell an edge from a board that is merely loud. A dialog says where it has got to, and is where you call it off.',
  run: (_seconds, onLanded) => {
    onLanded(false)
    void engine
      .hunt(confinedAll(huntCandidates))
      .then(best => onLanded(best !== null))
  },
}

const HUNT_TAIL: Roll = {
  name: 'hunt tail',
  label: 'hunt a tail',
  blurb:
    'Plays six dub boards and keeps the one that rings on most between the kit’s hits. Run the drums first.',
  run: (_seconds, onLanded) => {
    onLanded(false)
    void engine
      .hunt(tailCandidates(engine.controls.get(), Math.random), 1600, 'tail')
      .then(best => onLanded(best !== null))
  },
}

/** The rolls that hand you a board at once. */
export const NAMED_ROLLS: Roll[] = SCENARIOS.map(s => ({
  name: s.name,
  label: s.label,
  blurb: s.blurb,
  run: seconds => land(s.roll(engine.controls.get(), Math.random), seconds),
}))

export const HUNTS: Roll[] = [HUNT, HUNT_TAIL]

export const MUTATE_HELP =
  'Keeps this board and nudges the controls of the stages on it a little way off where they sit. The tempo stays put and the timed things land back on the grid — shift for a wild nudge, alt for a gentle one.'

export const mutateBoard = (amount: number, seconds: MorphSeconds) => {
  const current = engine.controls.get()
  engine.morphTo(
    confine(mutate(current, amount, Math.random), current, Math.random),
    seconds,
  )
}

export const DRIFT_HELP =
  'Lets the stages on the board nudge themselves somewhere near where they stand, one stage at a time, every fifteen seconds or every run of the land lock, forever. None of it lands in the walk, so one undo puts back the board you set drifting.'

export const startDrift = () =>
  engine.startDrift(() => {
    const current = engine.controls.get()
    return confineToOne(mutate(current, 0.1, Math.random), current, Math.random)
  })
