// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { CONTROL_KEYS, DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { farBoard } from './farBoard.ts'
import { shownOn } from './fitted.ts'
import { wildBoard, wildControls } from './wild.ts'
import { WildFader } from './WildFader.tsx'
import { boardAt, HELD } from './wildRide.ts'

const board = () => engine.controls.get()
const steps = () => engine.history.get().past.length
const fader = () => screen.getByRole('slider', { name: 'calm to wild' })
const keep = () => screen.getByRole('button', { name: 'keep' })

beforeEach(() => {
  engine.patch({ ...DEFAULT_CONTROLS, fmLevel: 0.6, arcSeed: 7 })
  render(<WildFader />)
})
afterEach(() => {
  farBoard.set(null)
  vi.useRealTimers()
})

test('the fader holds the board part way to its wild twin and leaves the knobs', () => {
  const before = board()
  const was = steps()
  fireEvent.pointerDown(fader())
  fireEvent.change(fader(), { target: { value: '300' } })
  fireEvent.change(fader(), { target: { value: '500' } })
  expect(board()).toEqual({ ...before, arcDepth: 0.5, arcShape: HELD })
  expect(steps()).toBe(was + 1)
})

test('an arc on the move keeps its shape under the fader', () => {
  act(() => engine.patch({ arcDepth: 0.7, arcShape: 3 }))
  fireEvent.change(fader(), { target: { value: '400' } })
  expect(board()).toMatchObject({ arcDepth: 0.4, arcShape: 3 })
})

test('all the way out reads as the wild twin, and calm as the board', () => {
  const c = board()
  const wild = wildControls(c, wildBoard(c, 7, shownOn(c)))
  const out = boardAt(c, 1)
  expect(Object.keys(out).length).toBeGreaterThan(5)
  for (const k of CONTROL_KEYS)
    if (out[k] !== undefined) expect(out[k]).toBeCloseTo(wild[k], 3)
  const calm = boardAt(c, 0)
  for (const k of CONTROL_KEYS)
    if (calm[k] !== undefined) expect(calm[k]).toBeCloseTo(c[k], 3)
})

test('keep writes what is heard to the knobs in one step and goes back to calm', () => {
  expect(keep()).toHaveProperty('disabled', true)
  act(() => engine.patch({ arcDepth: 1, arcShape: HELD }))
  const heard = boardAt(board(), 1)
  const was = steps()
  fireEvent.click(keep())
  expect(board()).toMatchObject({ ...heard, arcDepth: 0 })
  expect(board().arcSeed).not.toBe(7)
  expect(steps()).toBe(was + 1)
  act(() => engine.undo(0))
  expect(board()).toMatchObject({ arcDepth: 1, arcSeed: 7 })
})

test('with a far board picked, keep at the end is that board, patterns and all', () => {
  const far = { ...board(), filtHz: 900, drumKick: 0x8888, drumBpm: 90 }
  act(() => {
    farBoard.set(far)
    engine.patch({ arcDepth: 1, arcShape: HELD })
  })
  expect(
    screen.getByRole('button', { name: 'another wild twin' }),
  ).toHaveProperty('disabled', true)
  fireEvent.click(keep())
  expect(board().drumKick).toBe(0x8888)
  expect(board().drumBpm).toBe(90)
  expect(board().filtHz).toBeCloseTo(900, 0)
  expect(board().arcDepth).toBe(0)
})

test('another twin keeps the place', () => {
  act(() => engine.patch({ arcDepth: 0.6, arcShape: HELD }))
  fireEvent.click(screen.getByRole('button', { name: 'another wild twin' }))
  expect(board().arcDepth).toBe(0.6)
  expect(board().arcSeed).not.toBe(7)
})

test('holding = rides out, letting go stays, and shift goes all the way', () => {
  vi.useFakeTimers({
    toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
  })
  fireEvent.keyDown(window, { code: 'Equal', key: '=' })
  act(() => {
    vi.advanceTimersByTime(2000)
  })
  fireEvent.keyUp(window, { code: 'Equal', key: '=' })
  const at = board().arcDepth
  expect(at).toBeGreaterThan(0.4)
  expect(at).toBeLessThan(0.6)
  act(() => {
    vi.advanceTimersByTime(1000)
  })
  expect(board().arcDepth).toBe(at)
  fireEvent.keyDown(window, { code: 'Equal', key: '+', shiftKey: true })
  expect(board().arcDepth).toBe(1)
  fireEvent.keyDown(window, { code: 'Minus', key: '_', shiftKey: true })
  expect(board().arcDepth).toBe(0)
  fireEvent.keyDown(window, { code: 'Equal', key: '=', ctrlKey: true })
  act(() => {
    vi.advanceTimersByTime(500)
  })
  expect(board().arcDepth).toBe(0)
})

test('a fader that folds stays under the hand that brings it down to calm', () => {
  cleanup()
  render(<WildFader folds />)
  const shown = () => screen.queryByRole('slider', { name: 'calm to wild' })
  expect(shown()).toBeNull()
  act(() => engine.patch({ arcDepth: 0.5, arcShape: HELD }))
  fireEvent.pointerDown(fader())
  fireEvent.change(fader(), { target: { value: '0' } })
  fireEvent.change(fader(), { target: { value: '200' } })
  expect(board().arcDepth).toBe(0.2)
  fireEvent.change(fader(), { target: { value: '0' } })
  fireEvent.pointerUp(fader())
  expect(shown()).toBeNull()
})
