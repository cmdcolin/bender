// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { bench } from './bench.ts'
import { dragging } from './benchStores.ts'
import { Instruments } from './Instruments.tsx'
import { showPatch } from './patchShown.ts'
import { PatchSwitch } from './PatchSwitch.tsx'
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
  dragging.set(null)
  showPatch(true)
  engine.writeBoard(DEFAULT_CONTROLS)
})

const open = () =>
  render(
    <>
      <PatchSwitch />
      <Instruments seconds={0} onOpen={() => {}} />
    </>,
  )

const patch = () => screen.getByRole('button', { name: 'patch' })

const folded = (name: string) =>
  screen.getByRole('button', { name }).hasAttribute('data-folded')

const byName = (a: string, b: string) => a.localeCompare(b)

const shown = () =>
  [...document.querySelectorAll('[data-jack]:not([data-folded])')]
    .map(el => el.getAttribute('aria-label') ?? '')
    .toSorted(byName)

test('the switch starts on, with every jack drawn, and is remembered', () => {
  open()
  expect(patch().getAttribute('aria-pressed')).toBe('true')
  expect(document.querySelectorAll('[data-folded]')).toHaveLength(0)
  fireEvent.click(patch())
  expect(patch().getAttribute('aria-pressed')).toBe('false')
  expect(localStorage.getItem('bender.patchJacks')).toBe('0')
})

test('folded, only the two ends of a cable are drawn', () => {
  open()
  fireEvent.click(patch())
  const before = shown()
  expect(folded('Plinky trig')).toBe(true)
  expect(folded('Clatter kick out')).toBe(true)

  act(() => engine.set('trigToKeys', 1))
  expect(shown()).toEqual(
    [...before, 'Clatter kick out', 'Plinky trig'].toSorted(byName),
  )
  expect(folded('Clatter snare out')).toBe(true)
})

test('a cable in the hand shows every jack until it is put down', () => {
  open()
  fireEvent.click(patch())
  act(() =>
    dragging.set({
      fixed: { line: 'gate', side: 'out', id: 'plinky' },
      carried: null,
      at: { x: 0, y: 0 },
    }),
  )
  expect(document.querySelectorAll('[data-folded]')).toHaveLength(0)
  act(() => dragging.set(null))
  expect(folded('Plinky CV')).toBe(true)
})
