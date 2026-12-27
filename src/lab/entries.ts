import { MACHINES } from '../machines.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { fromPos, toPos } from '../ui/slider-scale.ts'
import { isCarried } from './carried.ts'
import { EXPERIMENTS, type Experiment } from './experiments.ts'
import { STICKS, sticksOf, type Stick } from './sticks.ts'
import { WILDS } from './wild/index.ts'
import {
  axisAt,
  axisPatch,
  wildBoard,
  wildPatch,
  type Axis,
  type Wild,
} from './wild/wild.ts'

import type { Controls } from '../controls.ts'

// Everything the lab opens: the combinations, then the stages one at a time,
// in the order the list shows them. Each has an id, a pad and throws.

export type Entry = Wild | Experiment

/** Anything with a pad: an entry, by its own, or one of the small pads on a
    stage's page. */
export type Pad = Entry | Stick

export const ENTRIES: readonly Entry[] = [...WILDS, ...EXPERIMENTS]

export const isStick = (p: Pad): p is Stick => 'stage' in p

export const isWild = (p: Pad): p is Wild => 'across' in p && !isStick(p)

export const nameOf = (e: Entry) => (isWild(e) ? e.name : e.group)

export const findEntry = (id: string | null | undefined): Entry | undefined =>
  ENTRIES.find(e => e.id === id)

export const findPad = (id: string): Pad | undefined =>
  findEntry(id) ?? STICKS.find(s => s.id === id)

/** The pads on a stage's page: its small ones, then its own. */
export const padsOf = (e: Experiment): readonly (Stick | Experiment)[] => [
  ...sticksOf(e.id),
  e,
]

export const wildById = (id: string | undefined): Wild | undefined =>
  WILDS.find(w => w.id === id)

/** The stages a combination runs. */
export const stagesOf = (w: Wild): readonly Experiment[] =>
  w.stages.flatMap(id => EXPERIMENTS.filter(e => e.id === id))

/** The machines it plays that have no page in the lab, by name. */
export const othersOf = (w: Wild): readonly string[] => {
  const boards = [wildBoard(w), wildBoard(w, [1, 1])]
  return MACHINES.filter(
    m =>
      !EXPERIMENTS.some(e => e.group === m.name) &&
      boards.some(c => c[m.levels[0]] > 0),
  ).map(m => m.name)
}

/** A place on a pad, 0 to 1 along each axis. */
export interface PadAt {
  x: number
  y: number
}

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

/** The patch without the knobs of the stages being carried. */
const uncarried = (patch: Partial<Controls>): Partial<Controls> =>
  Object.fromEntries(Object.entries(patch).filter(([k]) => !isCarried(k)))

/** What the pad writes with the puck at `at`. A combination's leaves the
    stages being carried alone. */
export function padPatch(p: Pad, at: PadAt): Partial<Controls> {
  const x = clamp01(at.x)
  const y = clamp01(at.y)
  if (isWild(p)) return uncarried(wildPatch(p, x, y))
  if (isStick(p))
    return { ...p.set, ...axisPatch(p.across, x), ...axisPatch(p.up, y) }
  return {
    [p.pad[0]]: fromPos(sliderFor(p.pad[0]), x),
    [p.pad[1]]: fromPos(sliderFor(p.pad[1]), y),
  }
}

/** What a hand moving the pad from one place to another writes. On a small pad
    an axis the hand leaves alone keeps its knobs, which something else may
    have put where the axis never does. */
export function handPatch(p: Pad, from: PadAt, to: PadAt): Partial<Controls> {
  const across = to.x !== from.x
  const up = to.y !== from.y
  if (!isStick(p) || across === up) return padPatch(p, to)
  return {
    ...p.set,
    ...(across ? axisPatch(p.across, to.x) : axisPatch(p.up, to.y)),
  }
}

// The puck reads back off the axis's first knob, or the first that is not
// carried.
function along(axis: Axis, c: Controls) {
  const [first, ...rest] = axis.moves.filter(([key]) => !isCarried(key))
  return axisAt(first ? { ...axis, moves: [first, ...rest] } : axis, c)
}

/** Where the board has the puck. */
export function padAt(p: Pad, c: Controls): PadAt {
  if (isWild(p)) return { x: along(p.across, c), y: along(p.up, c) }
  if (isStick(p)) return { x: axisAt(p.across, c), y: axisAt(p.up, c) }
  return {
    x: toPos(sliderFor(p.pad[0]), c[p.pad[0]]),
    y: toPos(sliderFor(p.pad[1]), c[p.pad[1]]),
  }
}
