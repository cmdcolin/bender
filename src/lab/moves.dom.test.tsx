// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { DEFAULT_KEYMAP, keymap, noteKeys } from '../ui/keymap.ts'
import '../ui/testDom.ts'
import { KEYED, LAB_BOARD, experimentById, isOn } from './experiments.ts'
import { experimentHash, forgetOpened, labHash, movesFromHash } from './open.ts'
import {
  loopStates,
  movesText,
  playMoves,
  readMoves,
  stopAllLoops,
  sweep,
} from './padLoops.ts'
import { PlayView } from './PlayView.tsx'

const crusher = experimentById('crusher')
const wraith = experimentById('wraith')

beforeEach(() => {
  engine.patch({ ...DEFAULT_CONTROLS, ...LAB_BOARD })
  forgetOpened()
  keymap.set(DEFAULT_KEYMAP)
  location.hash = experimentHash('plinky')
})

afterEach(() => stopAllLoops())

test('the sixteen letters go to sixteen stages, none of them the bed', () => {
  expect(KEYED).toHaveLength(noteKeys(DEFAULT_KEYMAP).length)
  expect(KEYED.some(e => e.bed)).toBe(false)
})

test("a stage's letter switches it, and shift with the letter opens it", () => {
  render(<PlayView />)
  const letter = noteKeys(keymap.get())[KEYED.indexOf(crusher)]!
  expect(isOn(crusher, engine.controls.get())).toBe(false)
  fireEvent.keyDown(window, { key: letter })
  expect(isOn(crusher, engine.controls.get())).toBe(true)
  fireEvent.keyDown(window, { key: letter })
  expect(isOn(crusher, engine.controls.get())).toBe(false)
  expect(location.hash).toContain('e=plinky')
  act(() => {
    fireEvent.keyDown(window, { key: letter.toUpperCase(), shiftKey: true })
  })
  expect(location.hash).toContain('e=crusher')
})

test('the letter keys follow a remapped keyboard', () => {
  const map = [...DEFAULT_KEYMAP]
  const i = KEYED.indexOf(crusher)
  const was = map[i]!
  const spare = 'q'
  map[map.indexOf(spare)] = was
  map[i] = spare
  keymap.set(map)
  render(<PlayView />)
  fireEvent.keyDown(window, { key: spare })
  expect(isOn(crusher, engine.controls.get())).toBe(true)
})

test('a playing move rides in the address and plays again from it', () => {
  sweep(
    crusher,
    [
      { x: 0, y: 0 },
      { x: 1, y: 0.5 },
      { x: 0.25, y: 1 },
    ],
    2000,
  )
  sweep(
    wraith,
    [
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ],
    1000,
  )
  const hash = labHash('crusher')
  expect(movesFromHash(hash)).toBe(movesText())
  stopAllLoops()
  expect(loopStates.get().size).toBe(0)
  playMoves(movesFromHash(hash))
  expect([...loopStates.get()]).toEqual([
    ['crusher', 'playing'],
    ['wraith', 'playing'],
  ])
  expect(movesText()).toBe(movesFromHash(hash))
})

test('a move read back passes through the places it was written with', () => {
  sweep(
    crusher,
    [
      { x: 0, y: 0 },
      { x: 1, y: 0.5 },
      { x: 0.25, y: 1 },
    ],
    1500,
  )
  const [m] = readMoves(movesText())
  expect(m?.id).toBe('crusher')
  expect(m?.lap).toBe(1500)
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02
  for (const want of [
    { x: 0, y: 0 },
    { x: 1, y: 0.5 },
    { x: 0.25, y: 1 },
  ])
    expect(m?.places.some(p => near(p.x, want.x) && near(p.y, want.y))).toBe(
      true,
    )
})

test('moves that do not read are skipped, and the rest still play', () => {
  expect(readMoves('')).toEqual([])
  expect(readMoves('nonesuch:1000:AAAA')).toEqual([])
  expect(readMoves('crusher:0:AAAA')).toEqual([])
  expect(readMoves('crusher:1000:A*AA')).toEqual([])
  expect(readMoves('crusher:1000:AAA')).toEqual([])
  expect(
    readMoves('nonesuch:1000:AAAA,wraith:1000:AA__').map(m => m.id),
  ).toEqual(['wraith'])
})

test('the pad draws a playing move as a closed path', () => {
  location.hash = experimentHash('crusher')
  const { container } = render(<PlayView />)
  expect(container.querySelector('polyline')).toBeNull()
  act(() =>
    sweep(
      crusher,
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      1000,
    ),
  )
  const points = container.querySelector('polyline')?.getAttribute('points')
  const all = points?.split(' ') ?? []
  expect(all.length).toBeGreaterThan(2)
  expect(all.at(-1)).toBe(all[0])
})
