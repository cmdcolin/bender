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
import { App } from './App.tsx'
import { BENDS } from './controls/index.ts'
import { setMorph } from './morph.ts'
import './testDom.ts'

// The panel's header, since instruments have `randomize` buttons of their own.
const row = () => within(screen.getByRole('banner'))
const press = (name: string | RegExp) =>
  fireEvent.click(row().getByRole('button', { name }))
const rolls = () => {
  press('board')
  press(/^more ways to randomize/)
}
const boardMenu = () => screen.queryByRole('group', { name: 'board' })
const moved = () => !sameControls(engine.controls.get(), DEFAULT_CONTROLS)

beforeEach(() => {
  setMorph(0)
  engine.stopDrift()
  engine.stopMorph()
  engine.writeBoard({ ...DEFAULT_CONTROLS })
})

test('randomize leaves every bend off a stock board dry', () => {
  render(<App />)
  for (let i = 0; i < 12; i++) {
    press('randomize')
    for (const b of BENDS) expect(engine.controls.get()[b.mix], b.group).toBe(0)
  }
})

test('a roll on a stopped board starts it', () => {
  engine.setSongPlaying(false)
  engine.setDrumsPlaying(false)
  render(<App />)
  press('randomize')
  expect(engine.drumsPlaying.get()).toBe(true)
})

test('a roll from the list leaves the list open', () => {
  render(<App />)
  rolls()
  press('random wreck')
  expect(engine.controls.get().fbAmt).toBeGreaterThan(1)
  expect(row().getByRole('button', { name: 'random wreck' })).toBeTruthy()
})

test('a hunt closes the menu and runs', () => {
  render(<App />)
  rolls()
  press('hunt an edge')
  expect(engine.hunting.get()).toBe(true)
  expect(boardMenu()).toBeNull()
  act(() => engine.stopHunt())
})

test('a drift closes the menu, and randomize becomes the way to stop it', () => {
  render(<App />)
  rolls()
  press('drift')
  expect(boardMenu()).toBeNull()
  expect(row().queryByRole('button', { name: 'randomize' })).toBeNull()
  expect(screen.getByRole('button', { name: 'back 10s' })).toBeTruthy()
  press('stop drifting')
  expect(engine.drifting.get()).toBe(false)
  expect(row().getByRole('button', { name: 'randomize' })).toBeTruthy()
})

test('a morph can be stopped with the menu shut', async () => {
  render(<App />)
  act(() => engine.morphTo({ ...DEFAULT_CONTROLS, chipStarve: 0.8 }, 30))
  await waitFor(() => {
    expect(row().getByRole('button', { name: 'stop here' })).toBeTruthy()
  })
  press('stop here')
  expect(engine.morphProgress.get()).toBeNull()
})

test('undo steps back from a roll', () => {
  render(<App />)
  press('randomize')
  expect(moved()).toBe(true)
  press('undo')
  expect(moved()).toBe(false)
})
