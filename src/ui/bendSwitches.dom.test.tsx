// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS, sameControls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { bench } from './bench.ts'
import { BEND_SWITCHES, flip, pressSwitches } from './bendSwitches.ts'
import { Instruments } from './Instruments.tsx'
import './testDom.ts'

beforeEach(() => {
  localStorage.clear()
  bench.set({
    instruments: [],
    closed: [],
    pedals: [],
    bends: [],
    roll: false,
    grid: false,
  })
  render(<Instruments seconds={4} onOpen={() => {}} />)
})

const bends = (name: string) =>
  within(screen.getByRole('group', { name: `${name} bends` }))

test('one press puts a bend on and the next takes it off', () => {
  const key = () => bends('plinky').getByRole('button', { name: 'notes sink' })
  fireEvent.click(key())
  expect(engine.controls.get().chipDivLeak).toBe(1)
  expect(key().getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(key())
  expect(sameControls(engine.controls.get(), DEFAULT_CONTROLS)).toBe(true)
  expect(key().getAttribute('aria-pressed')).toBe('false')
})

test('each press is one step of undo', () => {
  fireEvent.click(bends('plinky').getByRole('button', { name: 'notes sink' }))
  fireEvent.click(
    bends('whole mix').getByRole('button', { name: 'endless climb' }),
  )
  expect(engine.controls.get().codecMix).toBeGreaterThan(0)
  engine.undo(0)
  expect(engine.controls.get().codecMix).toBe(0)
  expect(engine.controls.get().chipDivLeak).toBe(1)
})

test('more shows every bend, and a lit one stays out when they fold', () => {
  const row = bends('clatter')
  expect(row.queryByRole('button', { name: 'machine-gun' })).toBeNull()
  fireEvent.click(row.getByRole('button', { name: /more$/ }))
  fireEvent.click(row.getByRole('button', { name: 'machine-gun' }))
  fireEvent.click(row.getByRole('button', { name: 'fewer' }))
  expect(row.queryByRole('button', { name: 'machine-gun' })).not.toBeNull()
})

test('throw three lights three, and all off puts the board back', () => {
  const lit = screen.getAllByRole('button', { pressed: true }).length
  fireEvent.click(
    bends('whole mix').getByRole('button', { name: 'throw three' }),
  )
  const off = bends('whole mix').getByRole<HTMLButtonElement>('button', {
    name: 'all off',
  })
  expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(lit + 3)
  fireEvent.click(off)
  expect(sameControls(engine.controls.get(), DEFAULT_CONTROLS)).toBe(true)
  expect(off.disabled).toBe(true)
})

test('a switch you turned off stays under the pointer until the row folds', () => {
  const row = bends('clatter')
  fireEvent.click(row.getByRole('button', { name: /more$/ }))
  fireEvent.click(row.getByRole('button', { name: 'machine-gun' }))
  fireEvent.click(row.getByRole('button', { name: 'fewer' }))
  fireEvent.click(row.getByRole('button', { name: 'machine-gun' }))
  expect(
    row.getByRole('button', { name: 'machine-gun', pressed: false }),
  ).toBeTruthy()
})

test('a switch pressed during a morph leaves it travelling, and off is as it lands', async () => {
  const key = () => bends('plinky').getByRole('button', { name: 'notes sink' })
  const target = { ...DEFAULT_CONTROLS, chipLfsr: 1, chipDrift: 0.5 }
  engine.morphTo(target, 1)
  await waitFor(() => expect(engine.morphProgress.get()).not.toBeNull())
  fireEvent.click(key())
  await waitFor(() => expect(engine.morphProgress.get()).toBeNull(), {
    timeout: 4000,
  })
  expect(engine.controls.get()).toEqual({ ...target, chipDivLeak: 1 })
  fireEvent.click(key())
  expect(engine.controls.get()).toEqual(target)
})

test('undo and redo carry what a switch remembers along with the board', () => {
  const press = (id: string) =>
    pressSwitches(c =>
      flip(
        c,
        BEND_SWITCHES.find(s => s.id === id)!,
      ),
    )
  const sinks = 'Plinky: tune in static'
  engine.writeBoard({ ...DEFAULT_CONTROLS, chipLfsr: 0.2, chipMute: 1 })
  press(sinks)
  press(sinks)
  engine.writeBoard({ ...engine.controls.get(), chipLfsr: 0.5 })
  press(sinks)
  expect(engine.controls.get().chipMute).toBe(0)
  engine.undo(0)
  expect(engine.controls.get()).toMatchObject({ chipLfsr: 0.5, chipMute: 1 })
  engine.undo(0)
  expect(engine.controls.get().chipLfsr).toBe(1)
  press(sinks)
  expect(engine.controls.get()).toMatchObject({ chipLfsr: 0.2, chipMute: 1 })
})

test('a switch that is on stays in reach when what it bends goes quiet', () => {
  act(() => engine.patch({ leadSeqOn: 1, leadLevel: 0.6 }))
  const name = 'writes Howler’s tune'
  fireEvent.click(bends('whole mix').getByRole('button', { name }))
  act(() => engine.patch({ leadSeqOn: 0 }))
  fireEvent.click(bends('whole mix').getByRole('button', { name }))
  expect(engine.controls.get().rackTune).toBe(0)
})
