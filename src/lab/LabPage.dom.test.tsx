// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { engine } from '../engine/engine.ts'
import '../ui/testDom.ts'
import { EXPERIMENTS, experimentById } from './experiments.ts'
import { LabPage } from './LabPage.tsx'
import { experimentHash, openExperiment } from './open.ts'

const ids = EXPERIMENTS.map(e => e.id)
const first = EXPERIMENTS[0]!
const last = EXPERIMENTS[EXPERIMENTS.length - 1]!

const goTo = (id: string) =>
  act(() => {
    location.hash = experimentHash(id)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })

const stagesOn = () => document.querySelectorAll('nav [aria-label="on"]').length

beforeEach(() => {
  location.hash = ''
  localStorage.clear()
  vi.restoreAllMocks()
})

test('the experiments this test leans on exist', () => {
  expect(ids).toEqual(expect.arrayContaining(['plinky', 'crusher', 'clipper']))
})

test('the hash picks the experiment and titles the page', () => {
  location.hash = experimentHash('crusher')
  render(<LabPage />)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    'Crusher',
  )
  expect(document.title).toContain('Crusher')
})

test('an unknown id falls back to the first experiment', () => {
  location.hash = '#e=nonesuch'
  render(<LabPage />)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    first.group,
  )
  expect(document.title).toContain(first.group)
})

test('a hash change switches the experiment and brings its stage in', () => {
  location.hash = experimentHash('plinky')
  render(<LabPage />)
  expect(engine.controls.get().crushMix).toBe(0)
  goTo('crusher')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    'Crusher',
  )
  expect(document.title).toContain('Crusher')
  expect(engine.controls.get().crushMix).toBeGreaterThan(0)
})

test('] and [ step through the experiments, wrapping at the ends', () => {
  location.hash = experimentHash(first.id)
  render(<LabPage />)
  fireEvent.keyDown(window, { key: ']' })
  expect(location.hash).toBe(experimentHash(EXPERIMENTS[1]!.id))
  fireEvent.keyDown(window, { key: '[' })
  expect(location.hash).toBe(experimentHash(first.id))
  fireEvent.keyDown(window, { key: '[' })
  expect(location.hash).toBe(experimentHash(last.id))
})

test('space plays, and does nothing while typing in a text input', () => {
  const run = vi.spyOn(engine, 'runAll').mockImplementation(() => {})
  vi.spyOn(engine, 'start').mockResolvedValue(undefined)
  render(<LabPage />)
  const input = document.createElement('input')
  input.type = 'text'
  document.body.append(input)
  fireEvent.keyDown(input, { key: ' ' })
  expect(run).not.toHaveBeenCalled()
  fireEvent.keyDown(window, { key: ' ' })
  expect(run).toHaveBeenCalledTimes(1)
  input.remove()
})

test('space stops what is running', () => {
  const toggle = vi.spyOn(engine, 'toggleRun').mockImplementation(() => {})
  render(<LabPage />)
  act(() => engine.setSongPlaying(true))
  fireEvent.keyDown(window, { key: ' ' })
  expect(toggle).toHaveBeenCalledTimes(1)
})

test('the On/Off switch bypasses the stage and brings it back', () => {
  openExperiment(experimentById('crusher'))
  location.hash = experimentHash('crusher')
  render(<LabPage />)
  const sw = screen.getByTitle(/^Switch /)
  expect(sw.getAttribute('aria-pressed')).toBe('true')
  expect(sw.textContent).toBe('On')
  fireEvent.click(sw)
  expect(engine.controls.get().crushMute).toBe(1)
  expect(sw.getAttribute('aria-pressed')).toBe('false')
  expect(sw.textContent).toBe('Off')
  fireEvent.click(sw)
  expect(engine.controls.get().crushMute).toBe(0)
  expect(sw.textContent).toBe('On')
})

test('All off appears with a stage on and leaves no stage dots', () => {
  location.hash = experimentHash('crusher')
  render(<LabPage />)
  expect(screen.queryByRole('button', { name: 'All off' })).toBeNull()
  goTo('clipper')
  goTo('crusher')
  expect(stagesOn()).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: 'All off' }))
  expect(stagesOn()).toBe(0)
  expect(screen.queryByRole('button', { name: 'All off' })).toBeNull()
})

test('holding a throw holds it on the engine, and letting go releases it', () => {
  location.hash = experimentHash('crusher')
  render(<LabPage />)
  const crush = screen.getByRole('button', { name: /^crush/ })
  fireEvent.pointerDown(crush, { pointerId: 1 })
  expect(engine.held.get().has('crush')).toBe(true)
  expect(crush.getAttribute('aria-pressed')).toBe('true')
  fireEvent.pointerUp(crush, { pointerId: 1 })
  expect(engine.held.get().has('crush')).toBe(false)
})

test('the panel fold remembers being opened', () => {
  location.hash = experimentHash('crusher')
  const opened = render(<LabPage />)
  const fold = () => document.querySelector('details')!
  expect(fold().open).toBe(false)
  act(() => {
    fold().open = true
    fold().dispatchEvent(new Event('toggle'))
  })
  expect(localStorage.getItem('bender.lab.panel')).toBe('open')
  opened.unmount()
  render(<LabPage />)
  expect(fold().open).toBe(true)
})
