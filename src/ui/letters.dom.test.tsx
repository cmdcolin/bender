// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { bench, setBench } from './bench.ts'
import { Instruments } from './Instruments.tsx'
import { letterKeys } from './letters.ts'
import { layBench } from './quiet.ts'
import { STARTER_BOARD } from './starterControls.ts'

beforeEach(() => {
  setBench({ ...bench.get(), instruments: [], closed: [] })
  engine.patch({ ...DEFAULT_CONTROLS, ...STARTER_BOARD })
  layBench(engine.controls.get())
  letterKeys.set('toy')
  render(<Instruments seconds={0} onOpen={() => {}} />)
})

const playKey = (bed: string) => {
  const key = within(screen.getByRole('group', { name: bed })).getAllByRole(
    'button',
    { name: /^key / },
  )[0]!
  fireEvent.pointerDown(key)
  fireEvent.pointerUp(key)
}

test('the letters follow the keyboard a pointer played', () => {
  playKey('growler')
  expect(letterKeys.get()).toBe('mono')
})

test('the bend keys keep the letters', () => {
  act(() => letterKeys.set('bends'))
  playKey('growler')
  expect(letterKeys.get()).toBe('bends')
})

test('a board that folds the keyboard with the letters hands them to one that is out', () => {
  act(() => {
    engine.patch({ chipLevel: 0 })
    layBench(engine.controls.get())
  })
  expect(letterKeys.get()).toBe('fm')
})
