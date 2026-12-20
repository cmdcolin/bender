// A move on a stage's pad, recorded and played round. Each stage keeps its
// own, and a move goes on playing after the page has moved to another stage,
// so several stages can be in motion at once.
//
// A playing move is held over the board the way a throw is: it reaches the
// sound and leaves the board, the link and the undo history alone, and the
// knobs sit where the hand left them when it stops.

import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { fromPos } from '../ui/slider-scale.ts'
import { experimentById, type Experiment } from './experiments.ts'

import type { Controls } from '../controls.ts'

/** A place on a pad, 0 to 1 along each knob's travel. */
export interface PadAt {
  x: number
  y: number
}

interface Point extends PadAt {
  t: number
}

export type LoopState = 'idle' | 'recording' | 'playing'

interface Loop {
  state: 'recording' | 'playing'
  path: Point[]
  started: number
  lap: number
}

/** A recording longer than this stops and starts playing by itself. */
export const LONGEST_MS = 12_000

// Off the kit's clock, each lap holds its last point for a moment, so a move
// that ends where it began does not jump straight back.
const SEAM_MS = 40

export const LOOPS = 'lab: moves'

const loops = new Map<string, Loop>()
let frame = 0

/** Which stages have a move recording or playing. */
export const loopStates = createStore<ReadonlyMap<string, LoopState>>(new Map())

/** Where each playing move has its pad right now. */
export const loopAt = createStore<ReadonlyMap<string, PadAt>>(new Map())

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

export const padPatch = (e: Experiment, at: PadAt): Partial<Controls> => ({
  [e.pad[0]]: fromPos(sliderFor(e.pad[0]), clamp01(at.x)),
  [e.pad[1]]: fromPos(sliderFor(e.pad[1]), clamp01(at.y)),
})

function pointAt(path: readonly Point[], t: number): PadAt {
  let i = 1
  while (i < path.length - 1 && path[i]!.t < t) i++
  const a = path[i - 1]!
  const b = path[i]!
  const k = b.t > a.t ? clamp01((t - a.t) / (b.t - a.t)) : 1
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

/** The length a recorded move plays at: a whole number of the kit's beats
    while the kit runs, so the move stays on the beat, and its own length with
    a short seam when not. */
export const fitLap = (rawMs: number, beatMs: number | null) =>
  beatMs === null
    ? rawMs + SEAM_MS
    : Math.max(1, Math.round(rawMs / beatMs)) * beatMs

const beatMs = () =>
  engine.drumsPlaying.get() ? 60_000 / engine.controls.get().drumBpm : null

function publish() {
  loopStates.set(new Map([...loops].map(([id, l]) => [id, l.state])))
}

function step() {
  frame = 0
  const now = performance.now()
  const at = new Map<string, PadAt>()
  const patch: Partial<Controls> = {}
  for (const [id, l] of loops) {
    if (l.state !== 'playing') continue
    const to = pointAt(l.path, (now - l.started) % l.lap)
    at.set(id, to)
    Object.assign(patch, padPatch(experimentById(id), to))
  }
  loopAt.set(at)
  if (at.size === 0) {
    engine.letGoThrow(LOOPS)
    return
  }
  engine.holdThrow(LOOPS, patch)
  frame = requestAnimationFrame(step)
}

function run() {
  if (frame === 0) frame = requestAnimationFrame(step)
}

function playPath(id: string, path: Point[], lap: number) {
  loops.set(id, { state: 'playing', path, started: performance.now(), lap })
  publish()
  run()
}

function finish(id: string, l: Loop) {
  const raw = l.path.at(-1)?.t ?? 0
  if (l.path.length < 2 || raw <= 0) {
    stopLoop(id)
    return
  }
  const lap = fitLap(raw, beatMs())
  // Fitted to the beat, the move is stretched to fill its lap.
  const k = lap === raw + SEAM_MS ? 1 : lap / raw
  playPath(
    id,
    l.path.map(p => ({ ...p, t: p.t * k })),
    lap,
  )
}

export function stopLoop(id: string) {
  if (!loops.delete(id)) return
  publish()
  run()
}

export function stopAllLoops() {
  if (loops.size === 0) return
  loops.clear()
  publish()
  run()
}

/** The pad's one button: arm, then stop recording and play, then stop. */
export function toggleLoop(e: Experiment) {
  const l = loops.get(e.id)
  if (!l) {
    loops.set(e.id, { state: 'recording', path: [], started: 0, lap: 0 })
    publish()
  } else if (l.state === 'recording') finish(e.id, l)
  else stopLoop(e.id)
}

/** Every move the hand makes on the pad. A hand on a playing move takes the
    pad back. */
export function handOn(e: Experiment, to: PadAt) {
  const l = loops.get(e.id)
  if (!l) return
  if (l.state === 'playing') {
    stopLoop(e.id)
    return
  }
  const now = performance.now()
  if (l.path.length === 0) l.started = now
  const t = now - l.started
  l.path.push({ x: clamp01(to.x), y: clamp01(to.y), t })
  if (t >= LONGEST_MS) finish(e.id, l)
}

/** A move written out rather than recorded: the pad passes through each place
    in turn, evenly spaced, and comes back round to the first in `ms`. */
export function sweep(e: Experiment, places: readonly PadAt[], ms: number) {
  const path = [...places, places[0]!].map((p, i) => ({
    x: clamp01(p.x),
    y: clamp01(p.y),
    t: (i * ms) / places.length,
  }))
  playPath(e.id, path, ms)
}
