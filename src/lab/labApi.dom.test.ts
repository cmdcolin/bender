// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { GUIDE_MAX_CHARS, createBenderApi } from '../ui/agentApi.ts'
import '../ui/testDom.ts'
import { ENTRIES } from './entries.ts'
import { EXPERIMENTS, LAB_BOARD } from './experiments.ts'
import { LAB_PREFACE, labApi } from './labApi.ts'
import { WITHOUT, experimentHash, forgetOpened } from './open.ts'
import { LOOPS } from './padLoops.ts'

beforeEach(() => {
  engine.patch({ ...DEFAULT_CONTROLS, ...LAB_BOARD })
  forgetOpened()
  location.hash = experimentHash('plinky')
})

afterEach(() => vi.useRealTimers())

test('help fits in one browser tool result, with the preface on bender.help', () => {
  expect(labApi.help.length).toBeLessThanOrEqual(1000)
  expect(`${LAB_PREFACE} ${createBenderApi().help}`.length).toBeLessThanOrEqual(
    1000,
  )
  expect(GUIDE_MAX_CHARS).toBeLessThanOrEqual(1000)
})

test('stages lists every combination and stage and marks the one on screen', () => {
  const stages = labApi.stages()
  expect(stages.map(s => s.id)).toEqual(ENTRIES.map(e => e.id))
  expect(stages.filter(s => s.onScreen).map(s => s.id)).toEqual(['plinky'])
})

test('open brings a stage in and moves the address to it', () => {
  const stage = labApi.open('Crusher')
  expect(stage.id).toBe('crusher')
  expect(stage.on).toBe(true)
  expect(location.hash).toContain('e=crusher')
  expect(labApi.stage().id).toBe('crusher')
  expect(labApi.link()).toContain('e=crusher')
})

test('on and off switch a stage that is not on screen', () => {
  expect(labApi.on('comb').on).toBe(true)
  expect(labApi.off('comb').on).toBe(false)
  expect(labApi.stage().id).toBe('plinky')
})

test('the bed has no switch, and an unknown stage lists the real ones', () => {
  expect(() => labApi.off('plinky')).toThrow(/has no switch/)
  expect(() => labApi.stage('nonesuch')).toThrow(/stages: plinky, clatter/)
})

test('allOff leaves nothing on but the bed', () => {
  labApi.on('comb')
  labApi.on('wraith')
  expect(labApi.allOff().map(s => s.id)).toEqual(['plinky', 'clatter'])
})

test('pad places both knobs along their travel and clamps to the square', () => {
  labApi.open('filter')
  const at = labApi.pad(0, 2)
  expect(at.x.at).toBe(0)
  expect(at.y.at).toBe(1)
  expect(labApi.stage().pad.x.at).toBe(0)
  expect(() => labApi.pad(Number.NaN, 0)).toThrow(/0 to 1/)
})

test('hold holds a throw and lets it go when its time is up', () => {
  vi.useFakeTimers()
  expect(labApi.hold('spin', 500).held).toBe('spin')
  expect(engine.held.get().has('spin')).toBe(true)
  vi.advanceTimersByTime(500)
  expect(engine.held.get().has('spin')).toBe(false)
  labApi.open('crusher')
  labApi.hold('without', 200)
  expect(engine.held.get().has(WITHOUT)).toBe(true)
  vi.advanceTimersByTime(200)
  expect(engine.held.get().size).toBe(0)
  expect(() => labApi.hold('nope')).toThrow(/throws: /)
})

test('preset takes a name off the stage and refuses one it lacks', () => {
  const stage = EXPERIMENTS.map(e => labApi.stage(e.id)).find(
    s => s.presets.length > 0,
  )!
  expect(labApi.preset(stage.presets[0]!, stage.id).loaded).toBe(
    stage.presets[0],
  )
  expect(() => labApi.preset('nonesuch', stage.id)).toThrow(/presets: /)
})

test('startOver puts a moved stage back', () => {
  labApi.open('filter')
  const before = labApi.stage().pad
  labApi.pad(0.1, 0.1)
  expect(labApi.startOver().pad).toEqual(before)
})

test('sweep leaves a move playing on a stage off screen, and still stops it', () => {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) =>
    frames.push(f),
  )
  const moved = labApi.sweep(
    [
      [0, 0],
      [1, 1],
    ],
    2,
    'wraith',
  )
  expect(moved).toEqual({ stage: 'wraith', places: 2, seconds: 2 })
  expect(labApi.moves()).toEqual([{ stage: 'wraith', state: 'playing' }])
  expect(labApi.stage('wraith').move).toBe('playing')
  const board = { ...engine.controls.get() }
  frames.shift()!(0)
  expect(engine.held.get().has(LOOPS)).toBe(true)
  expect(engine.controls.get()).toEqual(board)
  expect(labApi.still()).toEqual([])
  frames.shift()!(0)
  expect(engine.held.get().has(LOOPS)).toBe(false)
  expect(() => labApi.sweep([[0, 0]])).toThrow(/two or more places/)
  vi.unstubAllGlobals()
})

test('open brings in a stage that was switched off, where a visit would not', () => {
  labApi.open('crusher')
  labApi.off('crusher')
  expect(labApi.open('crusher').on).toBe(true)
})
