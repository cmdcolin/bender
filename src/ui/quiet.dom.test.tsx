// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { bench, parseBench, setBench } from './bench.ts'
import { followWalk } from './cardStep.ts'
import { Instruments } from './Instruments.tsx'
import { openStage } from './openStage.ts'
import { applyPreset, PRESETS } from './presets/index.ts'
import { layBench, layout, parseLayout } from './quiet.ts'
import { STARTER_BOARD } from './starterControls.ts'

const HOWL = PRESETS.find(p => p.name === 'hard techno howl')!
const starter = { ...DEFAULT_CONTROLS, ...STARTER_BOARD }

const load = () =>
  act(() => {
    const board = applyPreset(HOWL, engine.controls.get())
    engine.morphTo(board, 0)
    layBench(board)
  })
const folded = () =>
  screen
    .queryAllByRole('button')
    .filter(b => b.closest('[aria-label="silent on this board"]'))
    .map(b => b.textContent)
const face = (stage: string) =>
  document.querySelector(`[data-face="${stage}"]`) !== null

beforeEach(() => {
  act(() => {
    engine.writeBoard(starter)
    setBench({ ...parseBench(null), pedals: ['Ricochet', 'Boing'] })
    layout.set(parseLayout(null))
  })
})

const show = () => render(<Instruments seconds={0} onOpen={() => {}} />)

test('the board a new tab opens with folds nothing', () => {
  act(() => layBench(starter))
  show()
  expect(folded()).toEqual([])
  expect(face('Ricochet')).toBe(true)
})

test('a preset folds what it leaves silent and brings up the pedals it plays through', () => {
  show()
  load()
  expect(folded()).toEqual(['Plinky', 'Glint', 'Parlor', 'Ricochet', 'Boing'])
  expect(face('Wraith')).toBe(true)
  expect(face('Ember')).toBe(true)
  expect(face('Ricochet')).toBe(false)
  // The bench you laid out yourself is left as it was.
  expect(bench.get().pedals).toEqual(['Ricochet', 'Boing'])
})

test('pressing a folded name brings its face back and makes it heard', () => {
  show()
  load()
  fireEvent.click(screen.getByRole('button', { name: 'Glint' }))
  expect(folded()).not.toContain('Glint')
  expect(engine.controls.get().fmLevel).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: 'Ricochet' }))
  expect(face('Ricochet')).toBe(true)
  expect(engine.controls.get().echoMute).toBe(0)
})

test('running a level down by hand leaves the face where it is', () => {
  show()
  load()
  act(() => engine.set('monoLevel', 0))
  expect(folded()).not.toContain('Growler')
})

test('undoing back to the opening board unfolds everything', () => {
  const off = followWalk()
  show()
  load()
  act(() => engine.undo(0))
  expect(folded()).toEqual([])
  off()
})

test('the settings panel moves off a stage the board leaves silent', () => {
  openStage.set('Plinky')
  load()
  expect(['Clatter', 'Growler', 'Howler']).toContain(openStage.get())
})

test('a stored layout keeps only the faces there are', () => {
  expect(parseLayout('{"quiet":["Glint","nonesuch",3]}')).toEqual({
    quiet: ['Glint'],
    lent: [],
  })
  expect(parseLayout('not json')).toEqual({ quiet: [], lent: [] })
})
