import { engine } from '../engine/engine.ts'
import {
  EXPERIMENTS,
  experimentById,
  isOn,
  missingNeeds,
  switchPatch,
  type Experiment,
} from './experiments.ts'

import type { Controls } from '../controls.ts'

const HASH_KEY = 'e'

export const experimentHash = (id: string) => `#${HASH_KEY}=${id}`

export const experimentFromHash = (hash: string): Experiment =>
  experimentById(new URLSearchParams(hash.replace(/^#/, '')).get(HASH_KEY))

/** The experiment `step` places along the list, wrapping at the ends. */
export function stepFrom(e: Experiment, step: number): Experiment {
  const n = EXPERIMENTS.length
  return EXPERIMENTS[(EXPERIMENTS.indexOf(e) + step + n) % n]!
}

/** Brings the stage in, so opening it is enough to hear it. One switched off
    comes back on where its knobs were left. */
export function openExperiment(e: Experiment) {
  const c = engine.controls.get()
  const patch = {
    ...missingNeeds(e, c),
    ...(isOn(e, c) ? {} : switchPatch(e, c, true)),
  }
  if (Object.keys(patch).length > 0) engine.patch(patch)
}

export function switchStage(e: Experiment, on: boolean) {
  engine.armStep()
  engine.patch(switchPatch(e, engine.controls.get(), on))
}

/** Every stage but the beat and the tune switched out, in one undo step. */
export function allOff() {
  const c = engine.controls.get()
  const patch: Partial<Controls> = {}
  for (const e of EXPERIMENTS)
    if (!e.bed && isOn(e, c)) Object.assign(patch, switchPatch(e, c, false))
  engine.armStep()
  engine.patch(patch)
}

const withoutName = (e: Experiment) => `lab: without ${e.group}`

/** The board with the stage switched out for as long as it is held. */
export const holdWithout = (e: Experiment) =>
  engine.holdThrow(withoutName(e), switchPatch(e, engine.controls.get(), false))

export const letGoWithout = (e: Experiment) => engine.letGoThrow(withoutName(e))

// Run stops whatever is running. From silence it starts the toy's tune and the
// kit together, the kit brought up if the board has it down.
export function play() {
  if (engine.songPlaying.get() || engine.drumsPlaying.get()) {
    engine.toggleRun()
    return
  }
  engine.start().catch(() => {})
  if (engine.controls.get().drumLevel === 0) {
    engine.armStep()
    engine.set('drumLevel', 0.7)
  }
  engine.runAll()
}
