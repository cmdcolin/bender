// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import '../ui/testDom.ts'
import { LAB_OPENS_ON } from '../site/paths.ts'
import { App } from '../ui/App.tsx'
import { openStage } from '../ui/openStage.ts'
import { boardFromLocation, boardFromUrl } from '../ui/share.ts'
import { STARTER_BOARD, startFresh } from '../ui/starterBoard.ts'
import { view } from '../ui/view.ts'
import { wildById } from './entries.ts'
import { LAB_BOARD } from './experiments.ts'
import { labApi } from './labApi.ts'
import { experimentHash, forgetOpened, wildUp } from './open.ts'
import { loopStates, stopAllLoops } from './padLoops.ts'
import { landOnPad, toBench, toPlay } from './visit.ts'

const eats = wildById('eatsitself')!
const board = () => engine.controls.get()
const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))
const follow = (hash: string) =>
  act(() => {
    history.replaceState(null, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })

beforeEach(() => {
  act(() => {
    stopAllLoops()
    forgetOpened()
    engine.patch({ ...DEFAULT_CONTROLS, bits: 5 })
    history.replaceState(null, '', '#')
    view.set('bench')
  })
  sessionStorage.clear()
  localStorage.clear()
})

afterEach(() => {
  act(() => stopAllLoops())
  vi.restoreAllMocks()
})

test('going to the pad and back changes neither the board nor what runs', () => {
  render(<App />)
  const before = board()
  act(() => engine.setDrumsPlaying(true))
  press('play')
  expect(
    screen.getAllByRole('slider', { name: /across/ }).length,
  ).toBeGreaterThan(0)
  expect(location.hash).toMatch(/^#e=/)
  expect(board()).toEqual(before)
  press('bench')
  expect(screen.queryByRole('slider', { name: /across/ })).toBeNull()
  expect(location.hash).not.toContain('e=')
  expect(board()).toEqual(before)
  expect(engine.drumsPlaying.get()).toBe(true)
  act(() => engine.setDrumsPlaying(false))
})

test('a combination opened from the bench keeps your board, and the bench gives it back', () => {
  render(<App />)
  act(() => toPlay())
  act(() => {
    location.hash = experimentHash(eats.id)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(heading()).toBe(eats.name)
  expect(board().bits).not.toBe(5)
  act(() => toBench())
  expect(screen.getByText(`The board is ${eats.name}`)).toBeTruthy()
  expect(loopStates.get().get(eats.id)).toBe('playing')
  press('Put my board back')
  expect(board().bits).toBe(5)
  expect(view.get()).toBe('bench')
  expect(wildUp.get()).toBeNull()
  expect(loopStates.get().size).toBe(0)
})

test('an address with a pad in it opens the pad over your board', () => {
  render(<App />)
  follow(experimentHash(eats.id))
  expect(heading()).toBe(eats.name)
  press('Put my board back')
  expect(board().bits).toBe(5)
})

test("an address with a board and no pad leaves the pad for that board's bench", () => {
  render(<App />)
  act(() => toPlay())
  follow('#set=bits:3')
  expect(view.get()).toBe('bench')
  expect(board().bits).toBe(3)
})

test('a page that loads on a bare pad address starts on the stock board with a beat', () => {
  history.replaceState(null, '', experimentHash('plinky'))
  landOnPad(location.hash)
  expect(board()).toMatchObject(LAB_BOARD)
  history.replaceState(null, '', '#e=crusher&set=bits:4,crushMix:0.7')
  landOnPad(location.hash)
  expect(board().bits).toBe(4)
  expect(boardFromLocation()?.bits).toBe(4)
})

test('pressing a silent pad starts the sound', () => {
  const run = vi.spyOn(engine, 'runAll').mockImplementation(() => {})
  vi.spyOn(engine, 'start').mockResolvedValue(undefined)
  render(<App />)
  act(() => toPlay())
  const [pad] = screen.getAllByRole('slider', { name: /across/ })
  if (!pad) throw new Error('no pad')
  pad.setPointerCapture = () => {}
  fireEvent.pointerDown(pad, { pointerId: 1, clientX: 5, clientY: 5 })
  expect(run).toHaveBeenCalledTimes(1)
})

test('space on the pad runs the board once, not once for each view', () => {
  const run = vi.spyOn(engine, 'runAll').mockImplementation(() => {})
  const toggle = vi.spyOn(engine, 'toggleRun').mockImplementation(() => {})
  vi.spyOn(engine, 'start').mockResolvedValue(undefined)
  render(<App />)
  act(() => toPlay())
  fireEvent.keyDown(window, { key: ' ', code: 'Space' })
  expect(run).toHaveBeenCalledTimes(1)
  expect(toggle).not.toHaveBeenCalled()
})

test('the pad opens on a stage the board is playing, and leaves the sound alone', () => {
  render(<App />)
  act(() => {
    engine.patch({ chipLevel: 0, drumLevel: 0, monoLevel: 0.8 })
    openStage.set('Plinky')
  })
  const before = board()
  act(() => toPlay())
  expect(heading()).toContain('Growler')
  expect(board()).toEqual(before)
  act(() => {
    toBench()
    engine.patch({ fmLevel: 0.5 })
    openStage.set('Glint')
  })
  act(() => toPlay())
  expect(heading()).toContain('Glint')
})

test('a new tab goes to a combination, and back to the board it had', () => {
  act(() => {
    engine.patch({ ...DEFAULT_CONTROLS })
    startFresh()
  })
  const before = board()
  render(<App />)
  act(() => toPlay())
  expect(heading()).toBe(wildById(LAB_OPENS_ON)!.name)
  expect(location.hash).toContain(experimentHash(LAB_OPENS_ON))
  press('Back to the plain board')
  expect(board()).toEqual(before)
  act(() => toBench())
  act(() => toPlay())
  expect(heading()).toContain('Plinky')
})

test('a new tab that is playing, or has changed a knob, keeps its board', () => {
  act(() => {
    engine.patch({ ...DEFAULT_CONTROLS, ...STARTER_BOARD, bits: 5 })
  })
  const before = board()
  render(<App />)
  act(() => toPlay())
  expect(board()).toEqual(before)
  act(() => {
    toBench()
    forgetOpened()
    engine.patch({ ...DEFAULT_CONTROLS, ...STARTER_BOARD })
    engine.setDrumsPlaying(true)
  })
  act(() => toPlay())
  expect(wildUp.get()).toBeNull()
  act(() => engine.setDrumsPlaying(false))
})

test('a script that opens a combination from a running bench keeps your board', () => {
  vi.spyOn(engine.running, 'get').mockReturnValue(true)
  render(<App />)
  act(() => {
    labApi.open(eats.id)
    // The turn moves the board before the address change is heard.
    engine.patch({ drumBpm: 101 })
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(view.get()).toBe('play')
  expect(boardFromUrl('', wildUp.get()!.kept)?.bits).toBe(5)
})
