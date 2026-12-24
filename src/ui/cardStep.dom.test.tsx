// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { bench, setBench } from './bench.ts'
import { followWalk } from './cardStep.ts'
import { clearAdded } from './fitted.ts'
import { Instruments } from './Instruments.tsx'
import { STARTER_BOARD } from './starterControls.ts'

let off = () => {}

beforeEach(() => {
  setBench({ ...bench.get(), instruments: [], closed: [], pedals: [] })
  clearAdded()
  engine.patch({ ...DEFAULT_CONTROLS, ...STARTER_BOARD })
  off = followWalk()
  render(<Instruments seconds={1} onOpen={() => {}} />)
})
afterEach(() => off())

const add = (name: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: /^add/ }))
  fireEvent.click(screen.getByRole('menuitem', { name }))
}
const out = (stage: string) =>
  screen.queryByRole('button', { name: `put away ${stage}` }) !== null
const undo = () => act(() => engine.undo(1))
const redo = () => act(() => engine.redo(1))

test('picking a machine closes the menu', () => {
  add(/^Howler/)
  expect(screen.queryByRole('menu')).toBeNull()
})

test('one undo takes an added machine and its level away, and redo brings both back', () => {
  add(/^Howler/)
  expect(out('Howler')).toBe(true)
  undo()
  expect(out('Howler')).toBe(false)
  expect(engine.controls.get().leadLevel).toBe(0)
  redo()
  expect(out('Howler')).toBe(true)
  expect(engine.controls.get().leadLevel).toBe(0.6)
})

test('undo brings back a machine put away, before the step ahead of it', () => {
  act(() => {
    engine.armStep()
    engine.set('drumBpm', 90)
  })
  fireEvent.click(screen.getByRole('button', { name: 'put away Glint' }))
  expect(out('Glint')).toBe(false)
  undo()
  expect(out('Glint')).toBe(true)
  expect(engine.controls.get().drumBpm).toBe(90)
})

test('undoing a slider moved after a machine was put away leaves it away', () => {
  fireEvent.click(screen.getByRole('button', { name: 'put away Glint' }))
  act(() => {
    engine.armStep()
    engine.set('drumBpm', 90)
  })
  undo()
  expect(out('Glint')).toBe(false)
  undo()
  expect(out('Glint')).toBe(true)
})

test('an added pedal leaves with undo', () => {
  add(/^Gnash/)
  expect(out('Gnash')).toBe(true)
  undo()
  expect(out('Gnash')).toBe(false)
})
