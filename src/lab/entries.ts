import { MACHINES } from '../machines.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { fromPos, toPos } from '../ui/slider-scale.ts'
import { EXPERIMENTS, type Experiment } from './experiments.ts'
import { WILDS } from './wild/index.ts'
import { axisAt, wildBoard, wildPatch, type Wild } from './wild/wild.ts'

import type { Controls } from '../controls.ts'

// Everything the lab opens: the combinations, then the stages one at a time,
// in the order the list shows them. Each has an id, a pad and throws.

export type Entry = Wild | Experiment

export const ENTRIES: readonly Entry[] = [...WILDS, ...EXPERIMENTS]

export const isWild = (e: Entry): e is Wild => 'across' in e

export const nameOf = (e: Entry) => (isWild(e) ? e.name : e.group)

export const findEntry = (id: string | null | undefined): Entry | undefined =>
  ENTRIES.find(e => e.id === id)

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

/** What the pad writes with the puck at `at`. */
export const padPatch = (e: Entry, at: PadAt): Partial<Controls> =>
  isWild(e)
    ? wildPatch(e, clamp01(at.x), clamp01(at.y))
    : {
        [e.pad[0]]: fromPos(sliderFor(e.pad[0]), clamp01(at.x)),
        [e.pad[1]]: fromPos(sliderFor(e.pad[1]), clamp01(at.y)),
      }

/** Where the board has the puck. */
export const padAt = (e: Entry, c: Controls): PadAt =>
  isWild(e)
    ? { x: axisAt(e.across, c), y: axisAt(e.up, c) }
    : {
        x: toPos(sliderFor(e.pad[0]), c[e.pad[0]]),
        y: toPos(sliderFor(e.pad[1]), c[e.pad[1]]),
      }
