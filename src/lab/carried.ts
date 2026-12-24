// The stages carried from page to page. A combination is a board of its own;
// a carried stage keeps the reader's settings on every one they turn to, so
// one beat, or one bend, can run under them all.

import { createStore } from '../listeners.ts'
import {
  EXPERIMENTS,
  isOn,
  keysOf,
  slotFor,
  type Experiment,
} from './experiments.ts'

import type { Controls } from '../controls.ts'

export const carried = createStore<ReadonlySet<string>>(new Set())

let keys = new Set<string>()

const stages = () => EXPERIMENTS.filter(e => carried.get().has(e.id))

/** Whether the knob belongs to a stage being carried, and so to the reader
    rather than to the page's pad. */
export const isCarried = (key: string) => keys.has(key)

export function setCarried(ids: Iterable<string>) {
  carried.set(new Set(ids))
  keys = new Set(stages().flatMap(keysOf))
}

export function toggleCarried(e: Experiment) {
  const next = new Set(carried.get())
  if (!next.delete(e.id)) next.add(e.id)
  setCarried(next)
}

/** `board` with the carried stages as `live` has them. A carried bend takes a
    slot on the board's chain. */
export function withCarried(board: Controls, live: Controls): Controls {
  let out = board
  for (const e of stages()) {
    out = { ...out }
    for (const k of keysOf(e)) out[k] = live[k]
    if (isOn(e, live)) out = { ...out, ...slotFor(e, out) }
  }
  return out
}
