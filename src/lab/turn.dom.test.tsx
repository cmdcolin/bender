// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import '../ui/testDom.ts'
import { view } from '../ui/view.ts'
import { carried, setCarried } from './carried.ts'
import { padAt, padPatch } from './entries.ts'
import { LAB_BOARD, experimentById } from './experiments.ts'
import {
  experimentHash,
  forgetOpened,
  openEntry,
  putBack,
  wildStart,
  wildUp,
} from './open.ts'
import { LOOPS, loopStates, stopAllLoops } from './padLoops.ts'
import {
  bookAt,
  grab,
  letGo,
  openAt,
  riffleTo,
  roam,
  roaming,
} from './pages.ts'
import { PlayView } from './PlayView.tsx'
import { nearSide, turn } from './turn.ts'
import { WILDS } from './wild/index.ts'

const [first, second, third] = WILDS as [
  (typeof WILDS)[0],
  (typeof WILDS)[0],
  (typeof WILDS)[0],
]
const board = () => engine.controls.get()
const reader = { ...DEFAULT_CONTROLS, ...LAB_BOARD }
const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const running = (on: boolean) =>
  vi.spyOn(engine.running, 'get').mockReturnValue(on)
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  view.set('play')
  engine.patch(reader)
  forgetOpened()
  sessionStorage.clear()
  localStorage.clear()
  location.hash = experimentHash(first.id)
  openEntry(first)
})

afterEach(() => {
  act(() => {
    roam(false)
    forgetOpened()
    stopAllLoops()
  })
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('a page let go halfway stays there, and is the board you hear', () => {
  const move = grab()
  move(0.5)
  letGo()
  expect(turn.get()?.at).toBe(0.5)
  expect(turn.get()?.to).toBeUndefined()
  expect(bookAt()).toBe(0.5)
  const { drumBpm } = board()
  const [lo, hi] = [
    wildStart(first, reader).drumBpm,
    wildStart(second, reader).drumBpm,
  ].toSorted((a, b) => a - b)
  expect(drumBpm).toBeGreaterThan(lo!)
  expect(drumBpm).toBeLessThan(hi!)
})

test('dragged all the way it lands, and on through the next page', () => {
  stopAllLoops()
  const move = grab()
  move(0.6)
  move(1)
  expect(turn.get()).toBeNull()
  expect(wildUp.get()?.id).toBe(second.id)
  expect(board()).toEqual(wildStart(second, reader))
  move(1.4)
  expect(turn.get()?.right.e).toBe(third)
  move(-0.4)
  expect(turn.get()?.left.e).toBe(WILDS.at(-1))
  move(0)
  expect(board()).toEqual(wildStart(first, reader))
})

test('a flick sends the page on, and one let go by an end goes to it', async () => {
  grab()(0.3)
  letGo(1)
  expect(turn.get()?.to).toBe(1)
  await wait(1500)
  expect(wildUp.get()?.id).toBe(second.id)
  grab()(0.05)
  letGo()
  await wait(1500)
  expect(turn.get()).toBeNull()
  expect(wildUp.get()?.id).toBe(second.id)
})

test('with sound running, opening a combination travels there', async () => {
  running(true)
  openEntry(second)
  expect(board()).toEqual(wildStart(first, reader))
  await wait(1000)
  const midway = board()
  expect(midway).not.toEqual(wildStart(first, reader))
  expect(midway).not.toEqual(wildStart(second, reader))
  await wait(4000)
  expect(turn.get()).toBeNull()
  expect(board()).toEqual(wildStart(second, reader))
  putBack()
  await wait(5000)
  expect(board()).toEqual(reader)
  expect(wildUp.get()).toBeNull()
})

test('a page is found as it was left', () => {
  stopAllLoops()
  engine.patch(padPatch(first, { x: 0.8, y: 0.7 }))
  const was = board()
  openEntry(second)
  openEntry(first)
  expect(board()).toEqual(was)
  expect(loopStates.get().size).toBe(0)
})

test("both pages' moves go on between them, held over the board", async () => {
  grab()(0.5)
  letGo()
  const before = board()
  await wait(400)
  const held = engine.held.get().get(LOOPS)
  expect(Object.keys(held ?? {}).length).toBeGreaterThan(0)
  expect(board()).toEqual(before)
})

test('a hand on the pad halfway plays both pads', () => {
  render(<PlayView />)
  act(() => {
    grab()(0.4)
    letGo()
  })
  fireEvent.keyDown(screen.getByRole('slider', { name: /across, / }), {
    key: 'ArrowRight',
  })
  const t = turn.get()!
  const a = padAt(t.left.e, nearSide()!.board)
  const b = padAt(t.right.e, t.right.board)
  expect(loopStates.get().size).toBe(0)
  expect(a.x).toBeGreaterThan(0)
  expect(b.x).toBeCloseTo(padAt(first, wildStart(first, reader)).x + 0.02, 0)
})

test('a knob moved halfway stays put as the page goes on', async () => {
  grab()(0.5)
  letGo()
  engine.set('heatAmt', 0.77)
  await wait(100)
  grab()(0.5)
  expect(turn.get()).toBeNull()
  expect(wildUp.get()?.id).toBe(second.id)
  expect(board().heatAmt).toBe(0.77)
})

test('a carried stage keeps its settings on every page', () => {
  stopAllLoops()
  engine.patch({ drumKick: 0b1010101010101010, drumBpm: 133 })
  setCarried(['clatter'])
  openEntry(second)
  expect(board().drumKick).toBe(0b1010101010101010)
  expect(board().drumBpm).toBe(133)
  openAt(5.5)
  expect(board().drumBpm).toBe(133)
  expect(carried.get().has('clatter')).toBe(true)
})

test('a carried bend takes a slot on the next chain', () => {
  const comb = experimentById('comb')
  engine.patch({ combMix: 0.9, combMute: 0 })
  setCarried([comb.id])
  openEntry(third)
  expect(board().combMix).toBe(0.9)
})

test('the slider runs through the pages to where it is sent', async () => {
  riffleTo(4.5)
  await wait(300)
  expect(bookAt()).toBeGreaterThan(0.5)
  expect(bookAt()).toBeLessThan(4)
  await wait(2000)
  expect(bookAt()).toBeCloseTo(4.5)
})

test('the book turns its own pages until it is told not to', async () => {
  running(true)
  act(() => roam(true))
  expect(turn.get()?.to).toBe(1)
  await wait(12_000)
  expect(turn.get()).toBeNull()
  expect(wildUp.get()?.id).toBe(second.id)
  await wait(14_000)
  expect(turn.get()?.left.e).toBe(second)
  act(() => roam(false))
  expect(roaming.get()).toBe(false)
  const at = turn.get()?.at
  await wait(5000)
  expect(turn.get()?.at).toBe(at)
})

test('the strip names the nearer page, and the address follows a drag', () => {
  render(<PlayView />)
  expect(heading()).toBe(first.name)
  act(() => {
    grab()(0.7)
    letGo()
  })
  expect(heading()).toBe(second.name)
  expect(location.hash).toContain(experimentHash(second.id))
  expect(screen.getByRole('slider', { name: /combinations/ })).toBeTruthy()
})

test('turning away mid-page keeps what was done to it', () => {
  stopAllLoops()
  engine.patch(padPatch(first, { x: 0.9, y: 0.9 }))
  const was = board()
  grab()(0.4)
  letGo()
  openEntry(WILDS[7]!)
  openEntry(first)
  expect(board()).toEqual(was)
})

test('from your own board a combination travels in, and its page is its own', async () => {
  const moving = WILDS.find(w => w !== first && w.move)!
  putBack()
  expect(wildUp.get()).toBeNull()
  running(true)
  openEntry(moving)
  // The address follows the click, and says the same page again.
  openEntry(moving)
  expect(turn.get()?.left.yours).toBe(true)
  await wait(600)
  expect(turn.get()?.to).toBe(1)
  await wait(4000)
  expect(turn.get()).toBeNull()
  expect(board()).toEqual(wildStart(moving, reader))
  expect(loopStates.get().get(moving.id)).toBe('playing')
  // Partway there and back again is your board, with nothing kept from it.
  putBack()
  await wait(5000)
  openEntry(moving)
  await wait(500)
  putBack()
  await wait(5000)
  expect(wildUp.get()).toBeNull()
  expect(board()).toEqual(reader)
  openEntry(moving)
  await wait(5000)
  expect(board()).toEqual(wildStart(moving, reader))
})
