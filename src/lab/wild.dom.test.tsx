// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { boardFrom, boardFromLocation } from '../ui/share.ts'
import '../ui/testDom.ts'
import { view } from '../ui/view.ts'
import { stagesOf, wildById } from './entries.ts'
import { LAB_BOARD, experimentById, isOn } from './experiments.ts'
import { labApi } from './labApi.ts'
import {
  WITHOUT,
  experimentHash,
  forgetOpened,
  keptIsPlain,
  labHash,
  mirrorBoard,
  movesFromHash,
  note,
  openEntry,
  resumeWild,
  switchStage,
  switchedOn,
  wildStart,
  wildUp,
} from './open.ts'
import { loopStates, movesText, playMoves, stopAllLoops } from './padLoops.ts'
import { PlayView } from './PlayView.tsx'

const eats = wildById('eatsitself')!
const melt = wildById('meltingtoy')!
const crusher = experimentById('crusher')
const board = () => engine.controls.get()
const reader = { ...DEFAULT_CONTROLS, ...LAB_BOARD }

const goTo = (id: string) =>
  act(() => {
    location.hash = experimentHash(id)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

beforeEach(() => {
  view.set('play')
  engine.patch(reader)
  forgetOpened()
  sessionStorage.clear()
  localStorage.clear()
  location.hash = experimentHash('plinky')
})

afterEach(() => stopAllLoops())

test('stepping to a silent stage brings it in as one undo step', () => {
  render(<PlayView />)
  openEntry(experimentById('plinky'))
  act(() => {
    engine.armStep()
    engine.set('drumBpm', 90)
  })
  const steps = engine.history.get().past.length
  expect(isOn(crusher, board())).toBe(false)
  goTo('crusher')
  expect(isOn(crusher, board())).toBe(true)
  expect(engine.history.get().past).toHaveLength(steps + 1)
  act(() => engine.undo(0))
  expect(isOn(crusher, board())).toBe(false)
  expect(board().drumBpm).toBe(90)
})

test('opening a combination puts its board up and sets its move going', () => {
  render(<PlayView />)
  goTo(eats.id)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(eats.name)
  expect(document.title).toContain(eats.name)
  expect(board()).toEqual(wildStart(eats, reader))
  expect(loopStates.get().get(eats.id)).toBe('playing')
})

test("a pad's own move is stopped at the pad, and one off screen under it", () => {
  render(<PlayView />)
  goTo(eats.id)
  expect(screen.getByRole('button', { name: 'Stop the move' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Stop moves' })).toBeNull()
  goTo(eats.stages[1]!)
  fireEvent.click(screen.getByRole('button', { name: 'Stop moves' }))
  expect(loopStates.get().size).toBe(0)
})

test('Put my board back returns the board, the moves and the stage', () => {
  render(<PlayView />)
  goTo('crusher')
  act(() => {
    engine.set('bits', 5)
    labApi.sweep(
      [
        [0, 0],
        [1, 1],
      ],
      2,
      'crusher',
    )
  })
  const before = board()
  const moves = movesText()
  goTo(eats.id)
  expect(screen.getByRole('status').textContent).toMatch(/board is kept/)
  expect(board().bits).not.toBe(5)
  act(() => {
    labApi.pad(0.9, 0.9)
  })
  fireEvent.click(button('Put my board back'))
  expect(board()).toEqual(before)
  expect(movesText()).toBe(moves)
  expect(location.hash).toContain('e=crusher')
  expect(wildUp.get()).toBeNull()
  act(() => {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(board()).toEqual(before)
  expect(screen.queryByRole('button', { name: /board back/ })).toBeNull()
})

test('the calm-to-wild fader stays put from board to board', () => {
  engine.patch({ arcDepth: 0.5, arcShape: 0 })
  openEntry(eats)
  expect(board()).toMatchObject({ arcDepth: 0.5, arcShape: 0 })
  engine.patch({ arcDepth: 0.2 })
  labApi.back()
  expect(board()).toEqual({ ...reader, arcDepth: 0.2, arcShape: 0 })
})

test('Put my board back keeps the volume as it is now', () => {
  engine.patch({ outGain: -6 })
  openEntry(eats)
  engine.patch({ outGain: -30 })
  labApi.back()
  expect(board()).toEqual({ ...reader, outGain: -30 })
})

test('a second combination keeps the first board, not the first combination', () => {
  render(<PlayView />)
  act(() => engine.set('chipCrosstalk', 0.5))
  goTo(eats.id)
  goTo(melt.id)
  expect(board().talkLevel).toBe(melt.board.talkLevel)
  expect(loopStates.get().has(eats.id)).toBe(false)
  fireEvent.click(button('Put my board back'))
  expect(board().chipCrosstalk).toBe(0.5)
})

test('its stages open on its board, and coming back only looks', () => {
  render(<PlayView />)
  goTo(eats.id)
  act(() => {
    labApi.pad(0.8, 0.4)
  })
  const there = board()
  const uses = screen.getByRole('group', { name: 'Stages it runs' })
  expect(within(uses).getAllByRole('link')).toHaveLength(eats.stages.length)
  fireEvent.click(within(uses).getByRole('link', { name: /Comb/ }))
  goTo('comb')
  expect(screen.getByText(/On the board of/).textContent).toContain(eats.name)
  expect(board()).toEqual(there)
  goTo(eats.id)
  expect(board()).toEqual(there)
})

test('opening one of its stages never brings the stage in louder', () => {
  engine.patch(reader)
  openEntry(wildById('dissolve')!)
  const { combMix } = board()
  expect(combMix).toBe(0)
  openEntry(experimentById('comb'))
  expect(board().combMix).toBe(0)
})

test('Start over puts the combination back to its start, move and all', () => {
  render(<PlayView />)
  goTo(eats.id)
  expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull()
  fireEvent.keyDown(screen.getByRole('slider', { name: /fed back across/ }), {
    key: 'ArrowRight',
  })
  expect(loopStates.get().has(eats.id)).toBe(false)
  fireEvent.click(button('Start over'))
  expect(board()).toEqual(wildStart(eats, reader))
  expect(loopStates.get().get(eats.id)).toBe('playing')
  expect(button('Back to the plain board')).toBeTruthy()
})

test("Start over on one of its stages goes back to the combination's setting", () => {
  openEntry(eats)
  openEntry(experimentById('comb'))
  engine.patch({ combDampHz: 900 })
  location.hash = experimentHash('comb')
  labApi.startOver()
  expect(board().combDampHz).toBe(eats.board.combDampHz)
})

test('the letters switch its stages', () => {
  render(<PlayView />)
  goTo(eats.id)
  const comb = experimentById('comb')
  expect(isOn(comb, board())).toBe(true)
  act(() => switchStage(comb, false))
  expect(switchedOn(comb, board())).toBe(false)
})

test('without takes every effect out and leaves the players', () => {
  openEntry(eats)
  location.hash = experimentHash(eats.id)
  labApi.hold('without', 200)
  const live = { ...board(), ...engine.held.get().get(WITHOUT) }
  for (const s of stagesOf(eats))
    expect(isOn(s, live), s.id).toBe(s.shelf === 'Sound sources')
  engine.letGoThrow(WITHOUT)
})

test("a hand on one of its stages takes that stage's knobs back from the move", () => {
  render(<PlayView />)
  goTo(eats.id)
  goTo('shifter')
  expect(loopStates.get().get(eats.id)).toBe('playing')
  fireEvent.keyDown(screen.getByRole('slider', { name: /across/ }), {
    key: 'ArrowRight',
  })
  expect(loopStates.get().has(eats.id)).toBe(false)
})

test('switching out a stage that has no bypass stops the move holding it up', () => {
  openEntry(eats)
  labApi.off('comb')
  expect(loopStates.get().has(eats.id)).toBe(true)
  labApi.off('feedback')
  expect(loopStates.get().has(eats.id)).toBe(false)
  expect(board().fbAmt).toBe(0)
})

test('a fade under way lands before the board is kept', () => {
  engine.running.set(true)
  switchStage(crusher, true)
  switchStage(crusher, false)
  openEntry(eats)
  engine.running.set(false)
  labApi.back()
  expect(board().crushMute).toBe(1)
  expect(board().crushMix).toBe(1)
})

test('a link to a combination carries its board and its move', () => {
  openEntry(eats)
  labApi.pad(0.7, 0.3)
  labApi.sweep([
    [0.7, 0.3],
    [0.2, 0.9],
  ])
  const hash = labHash(eats.id)
  const at = labApi.stage(eats.id).pad
  forgetOpened()
  stopAllLoops()
  sessionStorage.clear()

  // As Lab.tsx does with an address.
  location.hash = hash
  engine.patch(boardFrom(boardFromLocation()!, board()))
  playMoves(movesFromHash(hash))
  resumeWild(hash)
  openEntry(eats)
  expect(labApi.stage(eats.id).pad.x.at).toBeCloseTo(at.x.at, 1)
  expect(labApi.stage(eats.id).pad.y.at).toBeCloseTo(at.y.at, 1)
  expect(loopStates.get().get(eats.id)).toBe('playing')
  expect(keptIsPlain(wildUp.get()!)).toBe(true)
  labApi.back()
  expect(board()).toEqual({ ...reader })
})

test('a reload keeps the board that was kept, and another link does not', () => {
  engine.patch({ chipCrosstalk: 0.5 })
  location.hash = experimentHash(eats.id)
  openEntry(eats)
  const stop = mirrorBoard()
  window.dispatchEvent(new Event('pagehide'))
  stop()
  const hash = location.hash

  wildUp.set(null)
  resumeWild(hash)
  expect(wildUp.get()?.id).toBe(eats.id)
  expect(wildUp.get()?.kept).toContain('e=plinky')
  expect(keptIsPlain(wildUp.get()!)).toBe(false)

  stopAllLoops()
  resumeWild(labHash('crusher'))
  expect(wildUp.get()).toBeNull()
})

test("a bare link opens the combination's own start", () => {
  resumeWild(experimentHash(eats.id))
  openEntry(eats)
  expect(board()).toEqual(wildStart(eats, reader))
  expect(note.get()).toBe('')
})

test('the API opens, describes, plays and leaves one', () => {
  engine.patch({ chipCrosstalk: 0.5 })
  const opened = labApi.open(eats.name)
  expect(opened).toMatchObject({
    id: eats.id,
    kind: 'combination',
    on: true,
    onScreen: true,
    stages: eats.stages,
    move: 'playing',
  })
  expect(opened.pad.x).toMatchObject({ label: eats.across.name, at: 0.1 })
  expect(labApi.pad(0.5, 1)).toMatchObject({ x: { at: 0.5 }, y: { at: 1 } })
  expect(labApi.stages().filter(s => s.on && s.onScreen)).toHaveLength(1)
  expect(labApi.link()).toContain(`e=${eats.id}`)
  expect(labApi.startOver().move).toBe('playing')
  expect(() => labApi.on()).toThrow(/takes one stage: clatter/)
  expect(() => labApi.preset('x')).toThrow(/takes one stage/)
  expect(labApi.back().id).toBe('plinky')
  expect(board().chipCrosstalk).toBe(0.5)
  expect(() => labApi.back()).toThrow(/already yours/)
})
