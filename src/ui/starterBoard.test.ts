// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest'

import { engine } from '../engine/engine.ts'
import './testDom.ts'
import { bench, setBench } from './bench.ts'
import { onBoard } from './chain-map.ts'
import { shownOn } from './fitted.ts'
import { openStage } from './openStage.ts'
import { resetBoard, startFresh, STARTER_BOARD } from './starterBoard.ts'

beforeEach(() => {
  openStage.set(null)
  setBench({ ...bench.get(), pedals: [] })
  localStorage.clear()
  engine.patch({
    fmLevel: 0,
    pcmLevel: 0,
    monoLevel: 0,
    echoLevel: 0,
    echoMute: 0,
    revMix: 0,
    revMute: 0,
  })
})

test('a fresh tab has every synth up and the delay and reverb bypassed', () => {
  startFresh()
  const c = engine.controls.get()
  const on = onBoard(c)
  for (const synth of ['Plinky', 'Glint', 'Parlor', 'Growler'])
    expect(on.has(synth)).toBe(true)
  expect(bench.get().pedals).toEqual(['Ricochet', 'Boing'])
  expect(shownOn(c).has('Boing')).toBe(true)
  expect(c.echoMute).toBe(1)
  expect(c.revMute).toBe(1)
})

test('a fresh tab has a beat to play, and reset clears the grid', () => {
  startFresh()
  expect(engine.controls.get().drumKick).not.toBe(0)
  resetBoard(0)
  expect(engine.controls.get().drumKick).toBe(0)
})

test('a tab with a bench of its own keeps it', () => {
  setBench({ ...bench.get(), pedals: ['Gnash'] })
  startFresh()
  expect(bench.get().pedals).toEqual(['Gnash'])
})

test('a fresh tab opens the toy keyboard in the panel', () => {
  startFresh()
  expect(openStage.get()).toBe('Plinky')
})

test('reset bypasses the delay and reverb again, and leaves the volume', () => {
  startFresh()
  engine.patch({ echoMute: 0, revMute: 0, crushMix: 0.4, outGain: -20 })
  resetBoard(0)
  expect(engine.controls.get()).toMatchObject({
    ...STARTER_BOARD,
    crushMix: 0,
    outGain: -20,
  })
})
