import { CHANNELS } from './controls/index.ts'
import { intoOf, lineNamed, patchedLabel, UNITS } from './controls/jacks.ts'
import { useBoardValue } from './ControlsContext.ts'

import type { Controls } from '../controls.ts'

export const MACHINES = new Set(CHANNELS.map(c => c.name))

export const unitsOn = (c: Controls, bit: number) =>
  UNITS.filter(u => (Math.round(c[u.into]) & bit) !== 0)
    .map(u => u.group)
    .join(', ')

/** What is patched, in words: the lines a unit is on, or the units on a
    machine. */
export function usePatched(stage: string): string {
  const into = intoOf(stage)
  return useBoardValue(c =>
    into
      ? (patchedLabel(Math.round(c[into])) ?? '')
      : MACHINES.has(stage)
        ? unitsOn(c, lineNamed(stage))
        : '',
  )
}

export const hasJacks = (stage: string) =>
  intoOf(stage) !== undefined || MACHINES.has(stage)
