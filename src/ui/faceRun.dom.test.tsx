// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { engine } from '../engine/engine.ts'
import { lineFor } from '../jacks.ts'
import { DrumKit } from './DrumKit.tsx'
import { Keys } from './Keys.tsx'
import { openStage } from './openStage.ts'
import { PedalFace } from './Pedals.tsx'
import { SheetFace } from './SheetFace.tsx'
import './testDom.ts'

beforeEach(() => openStage.set(null))

const runOf = (stage: string) =>
  screen.getByRole('button', { name: `put away ${stage}` }).parentElement!

const press = (el: Element) => {
  fireEvent.pointerDown(el)
  fireEvent.click(el)
}

test('only the face whose stage is open is picked', () => {
  render(
    <>
      <Keys onClose={() => {}} />
      <DrumKit onClose={() => {}} />
    </>,
  )
  expect(runOf('Plinky').dataset.picked).toBeUndefined()
  act(() => openStage.set('Plinky'))
  expect(runOf('Plinky').dataset.picked).toBe('true')
  expect(runOf('Clatter').dataset.picked).toBeUndefined()
})

test('a click on a case’s own background picks it', () => {
  render(
    <>
      <Keys />
      <DrumKit />
      <SheetFace />
      <PedalFace stage="Ricochet" seconds={0} onOpen={() => {}} />
    </>,
  )
  for (const [name, stage] of [
    ['plinky', 'Plinky'],
    ['clatter', 'Clatter'],
    ['ricochet', 'Ricochet'],
  ] as const) {
    press(screen.getByRole('group', { name }))
    expect(openStage.get()).toBe(stage)
  }
  press(screen.getByText('sheet'))
  expect(openStage.get()).toBe('Sheet')
})

test('a press on a control leaves the pick alone', () => {
  render(<Keys />)
  press(screen.getByRole('button', { name: 'hold' }))
  press(screen.getByRole('button', { name: 'start tune' }))
  expect(openStage.get()).toBeNull()
})

test('a drag from a key that ends on the case picks nothing', () => {
  render(<Keys />)
  fireEvent.pointerDown(screen.getByRole('button', { name: 'key C3' }))
  fireEvent.click(screen.getByRole('group', { name: 'plinky' }))
  expect(openStage.get()).toBeNull()
})

test('a patched insert and an open menu mark their run', () => {
  render(<Keys onClose={() => {}} />)
  const live = () => runOf('Plinky').querySelector('[data-live]')
  expect(live()).toBeNull()
  act(() => engine.set('combLines', lineFor('toyChip')))
  expect(live()?.getAttribute('aria-label')).toBe('patch into Plinky')
  const more = screen.getByRole('button', { name: 'more for Plinky' })
  fireEvent.click(more)
  expect(runOf('Plinky').querySelector('[aria-expanded="true"]')).not.toBeNull()
})
