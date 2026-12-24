// Turning from one board to another, with every place on the way a board you
// can stop at and play. Both pages stay live while they are held apart: each
// keeps its own board and goes on playing its own moves, and what is heard is
// the blend of the two.
//
// The board under the blend is written to the engine, so the bench, the link
// and the undo history have the board in between. The moves are held over it,
// as padLoops.ts holds them.

import { CONTROL_KEYS, isControlKey, type Controls } from '../controls.ts'
import { engine, nextFrame } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { planBlend, type Blend } from './blend.ts'
import { findEntry, padPatch, type Entry, type PadAt } from './entries.ts'
import { EXPERIMENTS, isOn } from './experiments.ts'
import {
  LOOPS,
  loopStates,
  loopsPatch,
  showLoops,
  type Loops,
} from './padLoops.ts'

/** A page: its pad, its board and the moves playing on it. */
export interface Side {
  e: Entry
  board: Controls
  loops: Loops
  /** The reader's own board, rather than a combination's. */
  yours?: boolean
  /** Where a turn was cut short, which is no page to come back to. */
  passing?: boolean
}

export type End = 0 | 1

interface Turn {
  /** The page on the left, then the one on the right. */
  sides: [Side, Side]
  at: number
  blend: Blend
  /** The board as the turn last wrote it, to tell what a hand has changed. */
  wrote: Controls
  landed: (arrived: Side, left: Side) => void
  glide?: { from: number; to: End; started: number; ms: number }
}

/** The turn as the page draws it. */
export interface TurnView {
  left: Side
  right: Side
  /** 0 at the left page, 1 at the right. */
  at: number
  /** Where it is gliding to, when no hand holds it and it is not at rest. */
  to?: End
}

export const turn = createStore<TurnView | null>(null)

/** The page nearer by has changed, or the turn has landed on one. */
export const nearer = createStore<{ e: Entry; from: Entry } | null>(null)

let now: Turn | null = null
let cancel: (() => void) | undefined

const nearOf = (t: Turn): End => (t.at < 0.5 ? 0 : 1)

/** The page nearer by, which the pad and its buttons belong to. */
export const nearSide = (): Side | undefined =>
  now ? now.sides[nearOf(now)] : undefined

/** The board of the page `e` names, while a turn holds it. */
export const boardOf = (e: Entry): Controls | undefined =>
  now?.sides.find(s => s.e === e)?.board

const CORNERS: readonly PadAt[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
]

// A pad can bring a stage up from nothing, so a stage counts as playing if it
// does at either end of the pads the page has.
function playing({ e, board, loops }: Side): ReadonlySet<string> {
  const pads = [e, ...[...loops.keys()].flatMap(id => findEntry(id) ?? [])]
  const boards = [
    board,
    ...pads.flatMap(p => CORNERS.map(at => ({ ...board, ...padPatch(p, at) }))),
  ]
  return new Set(
    EXPERIMENTS.filter(x => boards.some(c => isOn(x, c))).map(x => x.group),
  )
}

const movedKeys = (s: Side) =>
  CONTROL_KEYS.filter(
    k =>
      k in padPatch(s.e, CORNERS[0]!) ||
      [...s.loops.keys()].some(id => {
        const e = findEntry(id)
        return e !== undefined && k in padPatch(e, CORNERS[0]!)
      }),
  )

const plan = ([a, b]: Turn['sides']) =>
  planBlend(a.board, b.board, {
    playsA: playing(a),
    playsB: playing(b),
    moved: [...movedKeys(a), ...movedKeys(b)],
  })

function publish(t: Turn | null) {
  turn.set(
    t && {
      left: t.sides[0],
      right: t.sides[1],
      at: t.at,
      ...(t.glide ? { to: t.glide.to } : {}),
    },
  )
}

function show(t: Turn) {
  const near = nearOf(t)
  showLoops(t.sides[near].loops, t.sides[near === 0 ? 1 : 0].loops)
}

/** Edits both pages' boards at once. */
export function editBoth(edit: (board: Controls) => Controls) {
  if (!now) return
  const [a, b] = now.sides
  now.sides = [
    { ...a, board: edit(a.board) },
    { ...b, board: edit(b.board) },
  ]
  now.blend = plan(now.sides)
}

// A knob moved by anything else since the last frame goes onto both pages, so
// it stays where it was put wherever the page goes next.
function adopt(t: Turn) {
  const live = engine.controls.get()
  if (live === t.wrote) return
  const { wrote } = t
  const moved = CONTROL_KEYS.filter(k => live[k] !== wrote[k])
  t.wrote = live
  if (moved.length === 0) return
  const patch = Object.fromEntries(moved.map(k => [k, live[k]]))
  editBoth(board => ({ ...board, ...patch }))
}

const differs = (patch: Partial<Controls>, c: Controls) =>
  Object.entries(patch).some(([k, v]) => isControlKey(k) && c[k] !== v)

/** Writes the blend, and says whether anything is still moving. */
function draw(t: Turn): boolean {
  adopt(t)
  const [a, b] = t.sides
  const base = t.blend(a.board, b.board, t.at)
  if (differs(base, engine.controls.get())) engine.carry(base)
  t.wrote = engine.controls.get()
  const ms = performance.now()
  const onA = loopsPatch(a.loops, ms)
  const onB = loopsPatch(b.loops, ms)
  const still = Object.keys({ ...onA, ...onB }).length === 0
  if (still) engine.letGoThrow(LOOPS)
  else {
    const live = t.blend({ ...a.board, ...onA }, { ...b.board, ...onB }, t.at)
    engine.holdThrow(
      LOOPS,
      Object.fromEntries(
        Object.entries(live).filter(
          ([k, v]) => isControlKey(k) && base[k] !== v,
        ),
      ),
    )
  }
  return !still
}

const ease = (k: number) => k * k * (3 - 2 * k)

function tick() {
  cancel = undefined
  if (!now) return
  const { glide } = now
  if (glide) {
    const k = Math.min((performance.now() - glide.started) / glide.ms, 1)
    if (k >= 1) {
      landOn(glide.to)
      return
    }
    moveTo(now, glide.from + (glide.to - glide.from) * ease(k))
    publish(now)
  }
  if (draw(now) || glide) wake()
}

function wake() {
  if (now) cancel ??= nextFrame(tick)
}

// A move recorded or started on the pad between pages has to be drawn too.
loopStates.subscribe(wake)

function moveTo(t: Turn, at: number) {
  const was = nearOf(t)
  t.at = at
  const is = nearOf(t)
  if (was === is) return
  show(t)
  nearer.set({ e: t.sides[is].e, from: t.sides[was].e })
}

function stop() {
  cancel?.()
  cancel = undefined
  now = null
}

/** Ends the turn on one of its pages. */
export function landOn(end: End) {
  if (!now) return
  adopt(now)
  const { sides, landed } = now
  const near = nearOf(now)
  const arrived = sides[end]
  const left = sides[end === 0 ? 1 : 0]
  stop()
  engine.carry(arrived.board)
  showLoops(arrived.loops)
  landed(arrived, left)
  publish(null)
  if (near !== end) nearer.set({ e: arrived.e, from: left.e })
}

/** Holds two pages apart, `at` of the way from the left to the right. */
export function hold(sides: [Side, Side], at: number, landed: Turn['landed']) {
  stop()
  // A morph still travelling to the board being left ends here.
  engine.patch({})
  now = { sides, at, blend: plan(sides), wrote: engine.controls.get(), landed }
  show(now)
  draw(now)
  publish(now)
  // A quick hand can be past the middle by the first frame.
  const near = nearOf(now)
  nearer.set({ e: sides[near].e, from: sides[near === 0 ? 1 : 0].e })
  wake()
}

export const holding = () => now?.sides

/** Moves the page by hand. Either end lands on it. */
export function place(at: number) {
  if (!now) return
  if (at <= 0 || at >= 1) {
    landOn(at <= 0 ? 0 : 1)
    return
  }
  delete now.glide
  moveTo(now, at)
  draw(now)
  publish(now)
  wake()
}

/** Lets the page travel on to one end. */
export function glideTo(to: End, seconds: number) {
  if (!now) return
  now.glide = {
    from: now.at,
    to,
    started: performance.now(),
    ms: Math.max(seconds * 1000 * Math.abs(to - now.at), 1),
  }
  publish(now)
  wake()
}

/** Leaves the page where it is. */
export function rest() {
  if (!now) return
  delete now.glide
  publish(now)
}

/** The board as it sounds this moment, taken out of the turn, to set off
    from somewhere else. */
export function cutShort(): Side | undefined {
  const near = nearSide()
  if (!near) return undefined
  const board = {
    ...engine.controls.get(),
    ...engine.held.get().get(LOOPS),
  }
  stop()
  return { e: near.e, board, loops: new Map(), passing: true }
}

/** Forgets the turn where it stands. */
export function dropTurn() {
  if (!now) return
  stop()
  publish(null)
}

/** A hand on the pad between two pages plays both of their pads at once. */
export function padBoth(at: PadAt) {
  if (!now) return
  for (const { e, loops } of now.sides)
    if (loops.get(e.id)?.state === 'playing') loops.delete(e.id)
  const put = (s: Side): Side => ({
    ...s,
    board: { ...s.board, ...padPatch(s.e, at) },
  })
  now.sides = [put(now.sides[0]), put(now.sides[1])]
  now.blend = plan(now.sides)
  draw(now)
  show(now)
  wake()
}
