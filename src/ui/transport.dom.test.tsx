// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { Transport } from './Transport.tsx'

afterEach(() => {
  engine.setMuted(false)
  engine.recording.set(false)
  vi.restoreAllMocks()
})

test('the run key says stop while anything runs', () => {
  const run = vi.fn()
  render(<Transport onRun={run} />)
  fireEvent.click(screen.getByRole('button', { name: 'play' }))
  expect(run).toHaveBeenCalledTimes(1)
  act(() => engine.setDrumsPlaying(true))
  expect(screen.getByRole('button', { name: 'stop' })).toBeTruthy()
  act(() => engine.setDrumsPlaying(false))
})

test('the speaker mutes everything and leaves the board alone', () => {
  render(<Transport onRun={() => {}} />)
  const board = engine.controls.get()
  fireEvent.click(screen.getByRole('button', { name: 'mute everything' }))
  expect(engine.muted.get()).toBe(true)
  expect(engine.controls.get()).toBe(board)
})

test('the volume moves the master gain in one undo step, and a double-click puts it back', () => {
  render(<Transport onRun={() => {}} />)
  const volume = screen.getByRole('slider', { name: 'volume' })
  const steps = engine.history.get().past.length
  fireEvent.pointerDown(volume)
  fireEvent.change(volume, { target: { value: '300' } })
  fireEvent.change(volume, { target: { value: '200' } })
  expect(engine.controls.get().outGain).toBeLessThan(0)
  expect(engine.history.get().past.length).toBe(steps + 1)
  fireEvent.doubleClick(volume)
  expect(engine.controls.get().outGain).toBe(0)
})

test('rec shows the take time while a take runs', () => {
  const start = vi.spyOn(engine, 'startRecording').mockImplementation(() => {})
  render(<Transport onRun={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'record wav' }))
  expect(start).toHaveBeenCalled()
  act(() => {
    engine.recSeconds.set(65)
    engine.recording.set(true)
  })
  expect(screen.getByRole('timer').textContent).toBe('1:05')
})
