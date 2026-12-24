import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'

const AUDIBLE = 0.01
const TAIL_MS = 1500

/** Whether the board has gone on sounding since it was stopped: a loop feeding
    itself, a drone, or a very long echo. */
export const ringing = createStore(false)

// When it was stopped, until it falls silent.
let since: number | null = null
let going = false

function look() {
  const now = engine.songPlaying.get() || engine.drumsPlaying.get()
  if (going && !now) since = performance.now()
  if (now || (since !== null && engine.meter.get().peak < AUDIBLE)) since = null
  going = now
  const rings = since !== null && performance.now() - since > TAIL_MS
  if (rings !== ringing.get()) ringing.set(rings)
}

export function watchRinging() {
  const offs = [
    engine.songPlaying.subscribe(look),
    engine.drumsPlaying.subscribe(look),
    engine.meter.subscribe(look),
  ]
  return () => offs.forEach(off => off())
}
