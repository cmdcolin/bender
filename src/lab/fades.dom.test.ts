// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import '../ui/testDom.ts'
import { LAB_BOARD, experimentById } from './experiments.ts'
import { labApi } from './labApi.ts'
import {
  allOff,
  experimentHash,
  forgetOpened,
  leaving,
  switchStage,
  switchedOn,
} from './open.ts'

const crusher = experimentById('crusher')
const comb = experimentById('comb')
const feedback = experimentById('feedback')
const board = () => engine.controls.get()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  engine.patch({ ...DEFAULT_CONTROLS, ...LAB_BOARD })
  forgetOpened()
  location.hash = experimentHash('plinky')
  engine.running.set(true)
})

afterEach(() => {
  forgetOpened()
  engine.running.set(false)
  vi.useRealTimers()
})

const bringInCrusher = () => {
  switchStage(crusher, true)
  vi.advanceTimersByTime(500)
}

test('a stage switched in rises to its level', () => {
  switchStage(comb, true)
  expect(board().combMix).toBe(0)
  vi.advanceTimersByTime(175)
  expect(board().combMix).toBeGreaterThan(0.2)
  expect(board().combMix).toBeLessThan(0.6)
  vi.advanceTimersByTime(400)
  expect(board().combMix).toBe(0.8)
})

test('a stage switched out reads off at once, falls silent, then bypasses at the level it played at', () => {
  bringInCrusher()
  expect(labApi.off('crusher').on).toBe(false)
  expect(board().crushMute).toBe(0)
  vi.advanceTimersByTime(175)
  expect(board().crushMix).toBeGreaterThan(0.3)
  expect(board().crushMix).toBeLessThan(0.7)
  vi.advanceTimersByTime(400)
  expect(board().crushMute).toBe(1)
  expect(board().crushMix).toBe(1)
  expect(leaving.get().size).toBe(0)
})

test('a stage with no bypass goes out at zero', () => {
  switchStage(feedback, true)
  vi.advanceTimersByTime(500)
  expect(board().fbAmt).toBe(0.5)
  switchStage(feedback, false)
  vi.advanceTimersByTime(500)
  expect(board().fbAmt).toBe(0)
})

test('switched back in on its way out, a stage rises from where the fall got to', () => {
  bringInCrusher()
  switchStage(crusher, false)
  vi.advanceTimersByTime(175)
  const low = board().crushMix
  switchStage(crusher, true)
  expect(switchedOn(crusher, board())).toBe(true)
  expect(board().crushMix).toBe(low)
  vi.advanceTimersByTime(500)
  expect(board().crushMix).toBe(1)
  expect(board().crushMute).toBe(0)
})

test('a hand on the level stops a fall where the hand put it', () => {
  bringInCrusher()
  switchStage(crusher, false)
  vi.advanceTimersByTime(100)
  engine.set('crushMix', 0.7)
  vi.advanceTimersByTime(500)
  expect(board().crushMix).toBe(0.7)
  expect(board().crushMute).toBe(0)
  expect(switchedOn(crusher, board())).toBe(true)
})

test('All off takes every stage out together', () => {
  switchStage(comb, true)
  bringInCrusher()
  allOff()
  expect([...leaving.get()].toSorted()).toEqual(['comb', 'crusher'])
  vi.advanceTimersByTime(500)
  expect(switchedOn(comb, board())).toBe(false)
  expect(switchedOn(crusher, board())).toBe(false)
  expect(board().combMix).toBe(0.8)
})
