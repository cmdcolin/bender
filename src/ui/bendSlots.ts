import { BEND_SLOT_KEYS, BENDS, bendAt } from './controls/index.ts'
import { bendRuns, patchedInto } from './controls/jacks.ts'

import type { Controls } from '../controls.ts'

export const bendId = (stage: string) =>
  BENDS.findIndex(b => b.group === stage) + 1

const silent = (c: Controls, slot: number) => {
  const bend = bendAt(c[BEND_SLOT_KEYS[slot]!])
  return !bend || c[bend.mix] === 0 || c[bend.mute] > 0.5
}

export const passesMaster = (c: Controls, slot: number) => {
  const bend = bendAt(c[BEND_SLOT_KEYS[slot]!])
  return !bend || patchedInto(c[bend.into]).length > 0
}

const freeSlot = (c: Controls) => {
  const empty = BEND_SLOT_KEYS.findIndex(k => Math.round(c[k]) === 0)
  const through = BEND_SLOT_KEYS.findIndex((_, i) => passesMaster(c, i))
  const quiet = BEND_SLOT_KEYS.findLastIndex((_, i) => silent(c, i))
  return empty !== -1
    ? empty
    : through !== -1
      ? through
      : quiet !== -1
        ? quiet
        : BEND_SLOT_KEYS.length - 1
}

/** The slot a bend goes into to be heard, or nothing when it already runs. */
export const seatFor = (c: Controls, stage: string): Partial<Controls> =>
  bendRuns(c, stage) ? {} : { [BEND_SLOT_KEYS[freeSlot(c)]!]: bendId(stage) }
