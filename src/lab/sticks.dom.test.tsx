// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { groupKeys } from '../ui/controls/index.ts'
import '../ui/testDom.ts'
import { toggleCarried } from './carried.ts'
import { ENTRIES, padAt, padPatch, padsOf } from './entries.ts'
import { EXPERIMENTS, LAB_BOARD, experimentById, isOn } from './experiments.ts'
import { labApi } from './labApi.ts'
import {
  experimentHash,
  forgetOpened,
  openEntry,
  pageOf,
  pageUp,
  resetPad,
} from './open.ts'
import {
  loopStates,
  movesText,
  playMoves,
  stopAllLoops,
  sweep,
} from './padLoops.ts'
import { PlayView } from './PlayView.tsx'
import { STICKS } from './sticks.ts'
import { hold } from './turn.ts'
import { WILDS } from './wild/index.ts'

const START: Controls = { ...DEFAULT_CONTROLS, ...LAB_BOARD }
const plinky = experimentById('plinky')
const own = STICKS.find(s => s.stage === 'plinky')!

beforeEach(() => {
  engine.patch(START)
  engine.setSongPlaying(false)
  engine.setDrumsPlaying(false)
  forgetOpened()
  location.hash = experimentHash('plinky')
})

afterEach(() => {
  stopAllLoops()
  vi.restoreAllMocks()
})

describe('small pads', () => {
  it('have ids of their own that a link can carry', () => {
    const ids = [...ENTRIES, ...STICKS].map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of STICKS) expect(s.id).toMatch(/^[a-z0-9]+$/)
  })

  it.each(STICKS)("$id moves only its own stage's knobs", s => {
    const stage = EXPERIMENTS.find(e => e.id === s.stage)!
    for (const k of Object.keys(padPatch(s, { x: 0, y: 0 })))
      expect(groupKeys(stage.group)).toContain(k)
  })

  // One pad moving another's knob would drag its puck and stop its move.
  it('share no knob with another pad on the page', () => {
    for (const e of EXPERIMENTS) {
      const keys = padsOf(e).flatMap(p =>
        Object.keys(padPatch(p, { x: 0, y: 0 })),
      )
      expect(new Set(keys).size, e.id).toBe(keys.length)
    }
  })

  it.each(STICKS)('$id reads its puck back where it was put', s => {
    for (const x of [0, 0.3, 1])
      for (const y of [0, 0.7, 1]) {
        const at = padAt(s, { ...START, ...padPatch(s, { x, y }) })
        expect(at.x).toBeCloseTo(x, 5)
        expect(at.y).toBeCloseTo(y, 5)
      }
  })

  it.each(STICKS)('$id has a page where every pad is named', s => {
    const stage = EXPERIMENTS.find(e => e.id === s.stage)!
    for (const p of padsOf(stage)) expect(p.words, p.id).toBeDefined()
  })
})

const padNamed = (name: string) =>
  screen.getByRole('slider', { name: new RegExp(`^${name}:`) })

test('a hand on a pad moves its knobs, starts the tune and leaves the others', () => {
  render(<PlayView />)
  engine.setDrumsPlaying(true)
  expect(engine.songPlaying.get()).toBe(false)
  act(() => {
    fireEvent.keyDown(padNamed(own.words.name), { key: 'ArrowUp' })
  })
  expect(engine.songPlaying.get()).toBe(true)
  const c = engine.controls.get()
  expect(padAt(own, c).y).toBeGreaterThan(padAt(own, START).y)
  expect(c).toMatchObject(own.set ?? {})
  for (const k of plinky.pad) expect(c[k]).toBe(START[k])
})

test('a hand on Growler starts the line that plays it, and no other', () => {
  const [stick] = STICKS.filter(s => s.stage === 'growler')
  location.hash = experimentHash('growler')
  openEntry(experimentById('growler'))
  render(<PlayView />)
  const press = () =>
    act(() => {
      fireEvent.keyDown(padNamed(stick!.words.name), { key: 'ArrowUp' })
    })
  engine.setDrumsPlaying(true)
  press()
  expect(engine.songPlaying.get()).toBe(true)
  expect(isOn(experimentById('growler'), engine.controls.get())).toBe(true)
  engine.setSongPlaying(false)
  engine.patch({ monoSeqOn: 1, monoSeqSync: 1 })
  press()
  expect(engine.songPlaying.get()).toBe(false)
})

test('a pad that works on held notes swaps the stock tune, and no other', () => {
  const tune = own.needs!.chipTune!
  expect(DEFAULT_CONTROLS.chipTune).not.toBe(tune)
  render(<PlayView />)
  const press = () =>
    act(() => {
      fireEvent.keyDown(padNamed(own.words.name), { key: 'ArrowUp' })
    })
  press()
  expect(engine.controls.get().chipTune).toBe(tune)
  expect(screen.getByRole('status').textContent).toBe(own.needsNote)
  const picked = tune + 1
  engine.patch({ chipTune: picked })
  press()
  expect(engine.controls.get().chipTune).toBe(picked)
})

test('one undo takes back a first touch, the tune with it', () => {
  render(<PlayView />)
  const was = engine.controls.get()
  const pad = padNamed(own.words.name)
  pad.setPointerCapture = () => {}
  act(() => {
    fireEvent.pointerDown(pad, { pointerId: 1, clientX: 5, clientY: 5 })
  })
  expect(engine.controls.get().chipTune).toBe(own.needs!.chipTune)
  act(() => engine.undo(0))
  expect(engine.controls.get()).toEqual(was)
})

test('the stock tune taken back after a touch stays, and Reset takes it back too', () => {
  render(<PlayView />)
  const press = () =>
    act(() => {
      fireEvent.keyDown(padNamed(own.words.name), { key: 'ArrowUp' })
    })
  press()
  act(() => resetPad(plinky, own))
  expect(engine.controls.get()).toMatchObject({ ...START })
  press()
  act(() => engine.patch({ chipTune: START.chipTune }))
  press()
  expect(engine.controls.get().chipTune).toBe(START.chipTune)
})

test('an arrow along one axis leaves what the other axis moves alone', () => {
  engine.patch({ chipCrosstalk: 1, chipPump: 1 })
  render(<PlayView />)
  for (const s of STICKS.filter(x => x.stage === 'plinky'))
    act(() => {
      fireEvent.keyDown(padNamed(s.words.name), { key: 'ArrowRight' })
    })
  const c = engine.controls.get()
  expect([c.chipCrosstalk, c.chipPump]).toEqual([1, 1])
  expect(c.chipHardSync).toBeGreaterThan(0)
})

test('one undo takes back a touch from silence, with the kit brought up', () => {
  vi.spyOn(engine, 'start').mockResolvedValue(undefined)
  engine.patch({ drumLevel: 0 })
  render(<PlayView />)
  const was = engine.controls.get()
  act(() => {
    fireEvent.keyDown(padNamed(own.words.name), { key: 'ArrowUp' })
  })
  expect(engine.controls.get().drumLevel).toBeGreaterThan(0)
  act(() => engine.undo(0))
  expect(engine.controls.get()).toEqual(was)
})

test('a move on a small pad marks its stage, and Start over stops it', () => {
  render(<PlayView />)
  act(() =>
    sweep(
      own,
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      1000,
    ),
  )
  expect(screen.getAllByLabelText('move playing')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
  expect(loopStates.get().size).toBe(0)
})

test('Reset works on a stage carried into a combination that uses it', () => {
  const w = WILDS.find(x => x.stages.includes('plinky'))!
  openEntry(w)
  toggleCarried(plinky)
  engine.patch(padPatch(own, { x: 0.8, y: 0.8 }))
  resetPad(plinky, own)
  expect(engine.controls.get().chipPwm).toBe(START.chipPwm)
})

test('between two pages the puck follows the hand', () => {
  const sides = WILDS.slice(0, 1).map(w => pageOf(w))
  const mine = pageUp()
  hold([mine, sides[0]!], 0.3, () => {})
  render(<PlayView />)
  const at = () =>
    Number(
      /jumps (\d+)%/.exec(
        padNamed(own.words.name).getAttribute('aria-valuetext') ?? '',
      )?.[1],
    )
  const was = at()
  for (let i = 0; i < 3; i++)
    act(() => {
      fireEvent.keyDown(padNamed(own.words.name), { key: 'ArrowUp' })
    })
  expect(at()).toBeGreaterThan(was + 4)
})

test('a muted toy is brought back by a hand on its pad', () => {
  engine.patch({ chipMute: 1 })
  render(<PlayView />)
  act(() => {
    fireEvent.keyDown(padNamed(own.words.name), { key: 'ArrowRight' })
  })
  expect(engine.controls.get().chipMute).toBe(0)
})

test('Reset puts back one pad and stops its move, and no other', () => {
  render(<PlayView />)
  act(() => {
    labApi.pad(0.9, 0.9, 0, own.id)
    labApi.pad(0.9, 0.9, 0, 'plinky')
  })
  const round = [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.8 },
  ]
  act(() => {
    sweep(own, round, 1000)
    sweep(plinky, round, 1000)
  })
  fireEvent.click(
    screen.getByRole('button', { name: `Reset ${own.words.name}` }),
  )
  const c = engine.controls.get()
  for (const k of Object.keys(padPatch(own, { x: 0, y: 0 })))
    expect(c[k as keyof Controls]).toBe(START[k as keyof Controls])
  expect(padAt(plinky, c).x).toBeCloseTo(0.9, 1)
  expect([...loopStates.get().keys()]).toEqual(['plinky'])
})

test("a small pad's move rides in a link", () => {
  sweep(
    own,
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    1000,
  )
  const text = movesText()
  stopAllLoops()
  playMoves(text)
  expect([...loopStates.get()]).toEqual([[own.id, 'playing']])
})
