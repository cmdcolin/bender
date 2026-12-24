// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { engine } from '../engine/engine.ts'
import { App } from './App.tsx'
import { linkArc } from './arcLink.ts'
import { farBoard } from './farBoard.ts'
import { openStage } from './openStage.ts'
import './testDom.ts'
import * as wild from './wild.ts'

test('arc turns Crazy up, opens Output and reads the arc in the top row', () => {
  const setWild = vi.spyOn(engine, 'setWild')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'board' }))
  fireEvent.click(screen.getByRole('button', { name: /^more ways/ }))
  fireEvent.click(screen.getByRole('button', { name: 'arc' }))
  expect(engine.controls.get().arcDepth).toBe(0.7)
  expect(openStage.get()).toBe('Output')
  const anyInt16: unknown = expect.any(Int16Array)
  expect(setWild).toHaveBeenLastCalledWith(
    expect.objectContaining({ idx: anyInt16 }),
  )
  act(() => engine.meter.set({ ...engine.meter.get(), arc: 0.42 }))
  expect(screen.getByRole('button', { name: 'arc 42%' })).toBeTruthy()
  act(() => engine.set('arcDepth', 0))
  expect(setWild).toHaveBeenLastCalledWith(null)
  act(() => engine.meter.set({ ...engine.meter.get(), arc: 0 }))
  setWild.mockRestore()
})

test('a drag under the arc rerolls the wild board once, not on every write', () => {
  vi.useFakeTimers()
  const roll = vi.spyOn(wild, 'wildBoard')
  const off = linkArc()
  act(() => engine.set('arcDepth', 0.7))
  roll.mockClear()
  act(() => {
    for (const hz of [500, 600, 700, 800]) engine.set('filtHz', hz)
  })
  expect(roll).not.toHaveBeenCalled()
  act(() => {
    vi.advanceTimersByTime(200)
  })
  expect(roll).toHaveBeenCalledTimes(1)
  off()
  act(() => engine.set('arcDepth', 0))
  roll.mockRestore()
  vi.useRealTimers()
})

test('an arc that ends on your board heads there, and back to a twin without it', () => {
  const twin = vi.spyOn(wild, 'wildBoard')
  const far = vi.spyOn(wild, 'farPack')
  const off = linkArc()
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'board' }))
  fireEvent.click(screen.getByRole('button', { name: /^more ways/ }))
  fireEvent.click(screen.getByRole('button', { name: 'arc ends here' }))
  expect(farBoard.get()).toEqual(engine.controls.get())
  act(() => engine.patch({ filtHz: 900, arcDepth: 1 }))
  expect(far).toHaveBeenCalled()
  expect(twin).not.toHaveBeenCalled()
  fireEvent.click(
    screen.getByRole('button', { name: 'forget where the arc ends' }),
  )
  expect(farBoard.get()).toBeNull()
  off()
  act(() => engine.set('arcDepth', 0))
  twin.mockRestore()
  far.mockRestore()
})
