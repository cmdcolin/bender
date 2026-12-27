// A move on a stage's pad, recorded and played round. Each stage keeps its
// own, and a move goes on playing after the page has moved to another stage,
// so several stages can be in motion at once. A combination's pad keeps one
// the same way.
//
// A playing move is held over the board the way a throw is: it reaches the
// sound and leaves the board, the link and the undo history alone, and the
// knobs sit where the hand left them when it stops.

import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { findPad, padPatch, type Pad, type PadAt } from './entries.ts'

import type { Controls } from '../controls.ts'

interface Point extends PadAt {
  t: number
}

export type LoopState = 'idle' | 'recording' | 'playing'

export interface Loop {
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

/** Moves by the id of the pad they play. */
export type Loops = Map<string, Loop>

// The moves of the page on screen. Between two pages, those of the other one
// wait in `far`, and the turn that holds both pages does the holding.
let loops: Loops = new Map()
let far: Loops | undefined
let frame = 0

export const shownLoops = (): Loops => loops

/** Puts a page's moves on screen, and the other page's behind it during a
    turn. */
export function showLoops(near: Loops, other?: Loops) {
  loops = near
  far = other
  publish()
  run()
}

/** Which stages have a move recording or playing. */
export const loopStates = createStore<ReadonlyMap<string, LoopState>>(new Map())

/** Where each playing move has its pad right now. */
export const loopAt = createStore<ReadonlyMap<string, PadAt>>(new Map())

/** The path of each move, as far as it has been recorded, so the pad can
    draw where a move goes. */
export const loopPaths = createStore<ReadonlyMap<string, readonly PadAt[]>>(
  new Map(),
)

const publishPaths = () =>
  loopPaths.set(new Map([...loops].map(([id, l]) => [id, l.path])))

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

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
  publishPaths()
}

/** Where each playing move has its pad at `now`. */
const placesAt = (of: Loops, now: number): ReadonlyMap<string, PadAt> =>
  new Map(
    [...of]
      .filter(([, l]) => l.state === 'playing')
      .map(([id, l]) => [id, pointAt(l.path, (now - l.started) % l.lap)]),
  )

function patchAt(places: ReadonlyMap<string, PadAt>) {
  const patch: Partial<Controls> = {}
  for (const [id, to] of places) {
    const e = findPad(id)
    if (e) Object.assign(patch, padPatch(e, to))
  }
  return patch
}

/** What the playing moves write at `now`. */
export const loopsPatch = (of: Loops, now: number) => patchAt(placesAt(of, now))

function step() {
  frame = 0
  const at = placesAt(loops, performance.now())
  loopAt.set(at)
  if (far) {
    if (at.size > 0) run()
    return
  }
  if (at.size === 0) {
    engine.letGoThrow(LOOPS)
    return
  }
  engine.holdThrow(LOOPS, patchAt(at))
  run()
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
  const other = far?.delete(id) ?? false
  if (!loops.delete(id) && !other) return
  publish()
  run()
}

export function stopAllLoops() {
  if (loops.size === 0 && !far?.size) return
  loops.clear()
  far?.clear()
  publish()
  run()
}

/** The pad's one button: arm, then stop recording and play, then stop. */
export function toggleLoop(e: Pad) {
  const l = loops.get(e.id)
  if (!l) {
    loops.set(e.id, { state: 'recording', path: [], started: 0, lap: 0 })
    publish()
  } else if (l.state === 'recording') finish(e.id, l)
  else stopLoop(e.id)
}

/** Stops every playing move that holds one of `keys`, so what is written to
    them is heard. */
export function freeKnobs(keys: readonly string[]) {
  for (const [id, l] of [...loops, ...(far ?? [])]) {
    const e = findPad(id)
    if (l.state !== 'playing' || !e) continue
    const moves = padPatch(e, { x: 0, y: 0 })
    if (keys.some(k => k in moves)) stopLoop(id)
  }
}

/** Every move the hand makes on the pad. A hand takes its knobs back from any
    move playing on them, this pad's or another's. */
export function handOn(e: Pad, to: PadAt) {
  freeKnobs(Object.keys(padPatch(e, to)))
  const l = loops.get(e.id)
  if (!l) return
  const now = performance.now()
  if (l.path.length === 0) l.started = now
  const t = now - l.started
  l.path.push({ x: clamp01(to.x), y: clamp01(to.y), t })
  if (t >= LONGEST_MS) finish(e.id, l)
  else publishPaths()
}

/** A move written out rather than recorded: the pad passes through each place
    in turn, evenly spaced, and comes back round to the first in `ms`. */
export function sweep(e: Pad, places: readonly PadAt[], ms: number) {
  loops.set(e.id, sweepLoop(places, ms))
  publish()
  run()
}

/** The same move, for a page that is not up yet. */
export const sweepLoop = (places: readonly PadAt[], ms: number): Loop => ({
  state: 'playing',
  path: [...places, places[0]!].map((p, i) => ({
    x: clamp01(p.x),
    y: clamp01(p.y),
    t: (i * ms) / places.length,
  })),
  started: performance.now(),
  lap: ms,
})

// The moves that are playing, written into the address beside the board, so
// a copied link plays them too. Each is the stage, its lap in ms, and its path
// sampled at even times round the lap, each place two characters, one for
// each axis at 64 steps.
const DIGITS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const STEPS = DIGITS.length - 1
const SAMPLE_MS = 125
const SAMPLES = [4, 64] as const

const digit = (v: number) => DIGITS[Math.round(clamp01(v) * STEPS)]!

/** The playing moves as text for the address, or '' when none plays. */
export function movesText(): string {
  const out: string[] = []
  for (const [id, l] of loops) {
    if (l.state !== 'playing') continue
    const n = Math.min(
      Math.max(Math.round(l.lap / SAMPLE_MS), SAMPLES[0]),
      SAMPLES[1],
    )
    let places = ''
    for (let i = 0; i < n; i++) {
      const p = pointAt(l.path, (i * l.lap) / n)
      places += digit(p.x) + digit(p.y)
    }
    out.push(`${id}:${Math.round(l.lap)}:${places}`)
  }
  return out.join(',')
}

/** The moves `text` names, read back; a part that does not read is skipped. */
export function readMoves(
  text: string,
): { id: string; lap: number; places: PadAt[] }[] {
  return text.split(',').flatMap(part => {
    const [id, lapText, places = ''] = part.split(':')
    const lap = Number(lapText)
    if (
      id === undefined ||
      findPad(id) === undefined ||
      !(lap > 0) ||
      places.length < 4 ||
      places.length % 2 !== 0
    )
      return []
    const at: PadAt[] = []
    for (let i = 0; i < places.length; i += 2) {
      const x = DIGITS.indexOf(places[i]!)
      const y = DIGITS.indexOf(places[i + 1]!)
      if (x < 0 || y < 0) return []
      at.push({ x: x / STEPS, y: y / STEPS })
    }
    return [{ id, lap: Math.min(lap, 120_000), places: at }]
  })
}

/** The moves `text` names, for a page that is not up yet. */
export const loopsFrom = (text: string | null): Loops =>
  new Map(
    readMoves(text ?? '').map(m => [m.id, sweepLoop(m.places, m.lap)] as const),
  )

/** Plays the moves `text` names, each round its own lap. */
export function playMoves(text: string | null) {
  for (const m of readMoves(text ?? '')) {
    const e = findPad(m.id)
    if (e) sweep(e, m.places, m.lap)
  }
}
