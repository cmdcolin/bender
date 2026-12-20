import { engine } from '../engine/engine.ts'
import { experimentById, missingNeeds, type Experiment } from './experiments.ts'

const HASH_KEY = 'e'

export const experimentHash = (id: string) => `#${HASH_KEY}=${id}`

export const experimentFromHash = (hash: string): Experiment =>
  experimentById(new URLSearchParams(hash.replace(/^#/, '')).get(HASH_KEY))

/** Brings the stage in, so opening it is enough to hear it. */
export function openExperiment(e: Experiment) {
  const missing = missingNeeds(e, engine.controls.get())
  if (Object.keys(missing).length > 0) engine.patch(missing)
}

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
