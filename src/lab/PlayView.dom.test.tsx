// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import '../ui/testDom.ts'
import { boardFromLocation } from '../ui/share.ts'
import { EXPERIMENTS, LAB_BOARD, experimentById } from './experiments.ts'
import { labApi } from './labApi.ts'
import { experimentHash, forgetOpened, openEntry } from './open.ts'
import { PlayView } from './PlayView.tsx'
import { WILDS } from './wild/index.ts'

const ids = EXPERIMENTS.map(e => e.id)
const first = EXPERIMENTS[0]!

const goTo = (id: string) =>
  act(() => {
    location.hash = experimentHash(id)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })

const stagesOn = () => document.querySelectorAll('nav [aria-label="on"]').length

beforeEach(() => {
  engine.patch({ ...DEFAULT_CONTROLS, ...LAB_BOARD })
  forgetOpened()
  location.hash = ''
  localStorage.clear()
  vi.restoreAllMocks()
})

test('the experiments this test leans on exist', () => {
  expect(ids).toEqual(expect.arrayContaining(['plinky', 'crusher', 'clipper']))
})

test('the hash picks the experiment and titles the page', () => {
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    'Crusher',
  )
  expect(document.title).toContain('Crusher')
})

test('an unknown id falls back to the first experiment', () => {
  location.hash = '#e=nonesuch'
  render(<PlayView />)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    first.group,
  )
  expect(document.title).toContain(first.group)
})

test('a hash change switches the experiment and brings its stage in', () => {
  location.hash = experimentHash('plinky')
  render(<PlayView />)
  expect(engine.controls.get().crushMix).toBe(0)
  goTo('crusher')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(
    'Crusher',
  )
  expect(document.title).toContain('Crusher')
  expect(engine.controls.get().crushMix).toBeGreaterThan(0)
})

test('] and [ step through the stages or the combinations, wrapping at the ends', () => {
  location.hash = experimentHash(first.id)
  render(<PlayView />)
  const press = (key: string) => fireEvent.keyDown(window, { key })
  press(']')
  expect(location.hash).toContain(experimentHash(EXPERIMENTS[1]!.id))
  press('[')
  expect(location.hash).toContain(experimentHash(first.id))
  for (const list of [WILDS, EXPERIMENTS]) {
    location.hash = experimentHash(list[0]!.id)
    press('[')
    expect(location.hash).toContain(experimentHash(list.at(-1)!.id))
    press(']')
    expect(location.hash).toContain(experimentHash(list[0]!.id))
  }
})

test('space plays, and does nothing while typing in a text input', () => {
  const run = vi.spyOn(engine, 'runAll').mockImplementation(() => {})
  vi.spyOn(engine, 'start').mockResolvedValue(undefined)
  render(<PlayView />)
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
  render(<PlayView />)
  act(() => engine.setSongPlaying(true))
  fireEvent.keyDown(window, { key: ' ' })
  expect(toggle).toHaveBeenCalledTimes(1)
})

test('the on/off switch bypasses the stage and brings it back', () => {
  openEntry(experimentById('crusher'))
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  const sw = screen.getByRole('group', { name: 'Crusher' })
  const on = within(sw).getByRole('button', { name: 'on' })
  const off = within(sw).getByRole('button', { name: 'off' })
  expect(on.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(off)
  expect(engine.controls.get().crushMute).toBe(1)
  expect(off.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(on)
  expect(engine.controls.get().crushMute).toBe(0)
  expect(on.getAttribute('aria-pressed')).toBe('true')
})

test('All off appears with a stage on and leaves no stage dots', () => {
  location.hash = experimentHash('crusher')
  render(<PlayView />)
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
  render(<PlayView />)
  const crush = screen.getByRole('button', { name: /crush$/ })
  fireEvent.pointerDown(crush, { pointerId: 1 })
  expect(engine.held.get().has('crush')).toBe(true)
  expect(crush.getAttribute('aria-pressed')).toBe('true')
  fireEvent.pointerUp(crush, { pointerId: 1 })
  expect(engine.held.get().has('crush')).toBe(false)
})

test('the panel fold remembers being opened', () => {
  location.hash = experimentHash('crusher')
  const opened = render(<PlayView />)
  const fold = () => document.querySelector('details')!
  expect(fold().open).toBe(false)
  act(() => {
    fold().open = true
    fold().dispatchEvent(new Event('toggle'))
  })
  expect(localStorage.getItem('bender.lab.panel')).toBe('open')
  opened.unmount()
  render(<PlayView />)
  expect(fold().open).toBe(true)
})

test('an unknown stage id is rewritten in the address', () => {
  location.hash = '#e=nonesuch'
  render(<PlayView />)
  act(() => {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(location.hash).toMatch(new RegExp(`^#e=${first.id}`))
})

test('the board rides in the address beside the stage', () => {
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  act(() => {
    engine.set('bits', 4)
    window.dispatchEvent(new Event('pagehide'))
  })
  expect(location.hash).toMatch(/^#e=crusher&/)
  expect(boardFromLocation()?.bits).toBe(4)
})

test('Start over shows only once there is something to undo', () => {
  openEntry(experimentById('crusher'))
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  const startOver = () => screen.queryByRole('button', { name: 'Start over' })
  expect(startOver()).toBeNull()
  act(() => engine.set('bits', 3))
  fireEvent.click(startOver()!)
  expect(engine.controls.get().bits).not.toBe(3)
  expect(startOver()).toBeNull()
})

test('a hold on without outlives a step to the next stage and still lets go', () => {
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  const without = screen.getByRole('button', { name: /without$/ })
  fireEvent.pointerDown(without, { pointerId: 1 })
  expect(engine.held.get().size).toBe(1)
  goTo('clipper')
  fireEvent.pointerUp(screen.getByRole('button', { name: /without$/ }), {
    pointerId: 1,
  })
  expect(engine.held.get().size).toBe(0)
})

test('a move recorded on the pad plays on after its stage leaves the screen', () => {
  let clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  const loop = screen.getByRole('button', { name: 'Record a move' })
  fireEvent.click(loop)
  expect(loop.textContent).toBe('Stop recording')
  const pad = screen.getByRole('slider', { name: /across/ })
  fireEvent.keyDown(pad, { key: 'ArrowRight' })
  clock = 500
  fireEvent.keyDown(pad, { key: 'ArrowUp' })
  fireEvent.click(loop)
  expect(loop.textContent).toBe('Stop the move')
  goTo('clipper')
  expect(screen.getByText('1 move playing')).toBeTruthy()
  expect(
    document.querySelectorAll('nav [aria-label="move playing"]'),
  ).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Stop moves' }))
  expect(screen.queryByText('1 move playing')).toBeNull()
  vi.unstubAllGlobals()
})

test('coming back to a stage that was switched off leaves it off', () => {
  openEntry(experimentById('crusher'))
  location.hash = experimentHash('crusher')
  render(<PlayView />)
  expect(stagesOn()).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: 'off' }))
  goTo('clipper')
  goTo('crusher')
  expect(engine.controls.get().crushMute).toBe(1)
  expect(stagesOn()).toBe(1)
  expect(
    screen.getByRole('button', { name: 'off' }).getAttribute('aria-pressed'),
  ).toBe('true')
})

test('a stage already set up when first opened is left as it sounds', () => {
  engine.patch({ bits: 3 })
  location.hash = experimentHash('plinky')
  render(<PlayView />)
  goTo('crusher')
  expect(engine.controls.get().crushMix).toBe(0)
  expect(stagesOn()).toBe(0)
})

test("a bend that takes a sounding bend's slot says which one it replaced", () => {
  location.hash = experimentHash('plinky')
  render(<PlayView />)
  act(() => {
    for (const id of ['crusher', 'clipper', 'filter', 'comb', 'glitch', 'ring'])
      labApi.on(id)
  })
  expect(screen.getByRole('status').textContent).toBe('')
  act(() => {
    labApi.on('shifter')
  })
  expect(screen.getByRole('status').textContent).toMatch(
    /^The chain holds 6 bends, so Freq shifter replaced \w/,
  )
})
