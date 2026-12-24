// The combinations as the pages of one book. A place in it is a number: 3 is
// the fourth page and 3.5 the board halfway from there to the fifth. The book
// is round, so the last page turns to the first.

import { nextFrame } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { isWild, wildById } from './entries.ts'
import {
  arrive,
  barSeconds,
  leavePage,
  openWild,
  pageOf,
  pageUp,
  settlePage,
  wildUp,
} from './open.ts'
import {
  glideTo,
  hold,
  holding,
  nearSide,
  place,
  rest,
  turn,
  type Side,
  type TurnView,
} from './turn.ts'
import { WILDS } from './wild/index.ts'

import type { Wild } from './wild/wild.ts'

const N = WILDS.length

/** This close to a page is on it. */
const ON_PAGE = 0.02
/** Let go this close to a page and it goes the rest of the way itself. */
const CATCHES = 0.1
const CATCH_S = 0.8
const RIFFLE_PER_S = 5
const STAYS_BARS = 4
const TURNS_BARS = 4

const pageNo = (s: Side) =>
  s.yours || s.passing || !isWild(s.e) ? -1 : WILDS.indexOf(s.e)

/** Where the book is open, or null between boards that are not neighbours and
    on the reader's own. */
export function placeIn(t: TurnView | null, id: string | undefined) {
  if (!t) {
    const w = wildById(id)
    return w ? WILDS.indexOf(w) : null
  }
  const from = pageNo(t.left)
  return from >= 0 && pageNo(t.right) === (from + 1) % N ? from + t.at : null
}

export const bookAt = () => placeIn(turn.get(), wildUp.get()?.id)

/** Opens the book at any place, 0 to the number of pages. */
export function openAt(to: number) {
  const p = ((to % N) + N) % N
  const near = Math.round(p)
  const at = Math.abs(p - near) < ON_PAGE ? near % N : p
  const i = Math.floor(at)
  const t = at - i
  const left = WILDS[i]!
  const right = WILDS[(i + 1) % N]!
  const sides = holding()
  if (sides && pageNo(sides[0]) === i && pageNo(sides[1]) === (i + 1) % N) {
    place(t)
    return
  }
  if (sides && t === 0) {
    const end = sides.findIndex(s => pageNo(s) === i)
    if (end >= 0) {
      place(end)
      return
    }
  }
  if (!sides && t === 0 && wildUp.get()?.id === left.id) return
  const known = sides ?? [pageUp()]
  const page = (w: Wild) =>
    known.find(s => pageNo(s) >= 0 && s.e === w) ?? pageOf(w)
  const pair: [Side, Side] = [page(left), page(right)]
  for (const s of known) if (!pair.includes(s)) leavePage(s)
  hold(pair, t, arrive)
  if (t === 0) place(0)
}

/** Takes hold of the page to turn it by hand. What comes back moves it so many
    pages on from where it was taken, or back when negative. */
export function grab(): (pages: number) => void {
  stopRiffle()
  clearTimeout(waiting)
  rest()
  const from = bookAt()
  const at = turn.get()?.at ?? 0
  return pages => {
    if (from === null) place(at + pages)
    else openAt(from + pages)
  }
}

/** Lets go of the page. A flick sends it on that way, and one let go near an
    end goes to it. Anywhere else it stays. */
export function letGo(flick: -1 | 0 | 1 = 0) {
  const t = turn.get()
  if (t) {
    const to = flick > 0 || t.at > 1 - CATCHES ? 1 : 0
    if (flick !== 0 || Math.abs(t.at - to) < CATCHES) glideTo(to, CATCH_S)
    else rest()
    const near = nearSide()
    if (near) settlePage(near)
  }
  waitToTurn()
}

// The slider can be sent across the whole book at once. The pages go by one
// after another, so the sound runs through all of them on the way.
let riffling: (() => void) | undefined

function stopRiffle() {
  riffling?.()
  riffling = undefined
}

/** Runs through the pages to a place in the book, over `seconds` or as fast as
    the pages go. From the reader's own board it turns to the nearest page. */
export function riffleTo(to: number, seconds = 0) {
  stopRiffle()
  clearTimeout(waiting)
  rest()
  let last = performance.now()
  let at = bookAt()
  let seen = at
  if (at === null) {
    openWild(WILDS[Math.round(to)]!)
    return
  }
  const rate = seconds > 0 ? Math.abs(to - at) / seconds : RIFFLE_PER_S
  const step = () => {
    riffling = undefined
    // Something else has turned the page.
    if (at === null || bookAt() !== seen) return
    const now = performance.now()
    const most = (rate * (now - last)) / 1000
    last = now
    const there = Math.abs(to - at) <= most
    at = there ? to : at + Math.sign(to - at) * most
    openAt(at)
    seen = bookAt()
    if (there) letGo()
    else riffling = nextFrame(step)
  }
  step()
}

/** The book turning its own pages: some bars on each, then some bars on the
    way to the next. */
export const roaming = createStore(false)

let waiting: ReturnType<typeof setTimeout> | undefined

function waitToTurn() {
  clearTimeout(waiting)
  if (!roaming.get()) return
  waiting = setTimeout(turnOver, barSeconds(STAYS_BARS) * 1000)
}

function turnOver() {
  const up = wildById(wildUp.get()?.id)
  if (!up) {
    roam(false)
    return
  }
  const seconds = barSeconds(TURNS_BARS)
  if (holding()) glideTo(1, seconds)
  else openWild(WILDS[(WILDS.indexOf(up) + 1) % N]!, seconds)
}

turn.subscribe(() => {
  if (turn.get() === null) waitToTurn()
})

export function roam(on: boolean) {
  roaming.set(on)
  if (on) turnOver()
  else {
    clearTimeout(waiting)
    // Where it had got to is a board like any other.
    letGo()
  }
}
