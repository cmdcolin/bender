import { expect, test } from 'vitest'

import { DEFAULT_CONTROLS, type ControlKey } from '../controls.ts'
import { render, rms } from '../dsp/testRender.ts'
import { bendId } from './bendSlots.ts'
import {
  allOff,
  BEND_SWITCHES,
  flip,
  flipOff,
  flipOn,
  isOn,
  MIX_STAGES,
  switchedOn,
  switchesFor,
  throwThree,
} from './bendSwitches.ts'
import {
  BEND_SLOT_KEYS,
  BENDS,
  sliderFor,
  snapToStep,
} from './controls/index.ts'
import { CUTS } from './presets/cuts.ts'
import { STARTER_BOARD } from './starterControls.ts'

import type { Controls } from '../controls.ts'

const starter = (): Controls => ({ ...DEFAULT_CONTROLS, ...STARTER_BOARD })
const named = (id: string) => BEND_SWITCHES.find(s => s.id === id)!
const moved = (a: Controls, b: Controls) =>
  (Object.keys(a) as ControlKey[]).filter(k => a[k] !== b[k])
const dice = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

test('no two switches share a name on one machine', () => {
  expect(new Set(BEND_SWITCHES.map(s => s.id)).size).toBe(BEND_SWITCHES.length)
})

test('every switch lights itself alone, and coming off leaves the board as it was', () => {
  const c = starter()
  expect(switchedOn(c)).toEqual([])
  for (const s of BEND_SWITCHES) {
    const on = flip(c, s)
    expect(
      switchedOn(on).map(o => o.id),
      s.id,
    ).toEqual([s.id])
    expect(moved(flip(on, s), c), s.id).toEqual([])
  }
})

test('every switch sits on a step of its sliders', () => {
  for (const s of BEND_SWITCHES)
    for (const key of Object.keys(s.patch) as ControlKey[])
      expect(snapToStep(sliderFor(key), s.patch[key]!), `${s.id} ${key}`).toBe(
        s.patch[key],
      )
})

test('a switch puts back the knob you had set, and leaves one you moved since', () => {
  const s = named('Plinky: tune in static')
  const c = { ...starter(), chipLfsr: 0.2 }
  expect(flipOff(flipOn(c, s), s).chipLfsr).toBe(0.2)
  const on = { ...flipOn(starter(), named('Codec: endless climb')) }
  on.codecMix = 0.3
  expect(flipOff(on, named('Codec: endless climb')).codecMix).toBe(0.3)
})

test('switches on one machine stack, and come off in either order', () => {
  const c = starter()
  const a = named('Plinky: tune in static')
  const b = named('Plinky: leaps on the way down')
  const both = flipOn(flipOn(c, a), b)
  expect(isOn(a, both) && isOn(b, both)).toBe(true)
  expect(moved(flipOff(flipOff(both, a), b), c)).toEqual([])
  const again = flipOn(flipOn(c, a), b)
  expect(moved(flipOff(flipOff(again, b), a), c)).toEqual([])
})

test('two bends on the same wire swap rather than mix', () => {
  const c = starter()
  const a = named('Plinky: leaps on the way down')
  const b = named('Plinky: rests fill in')
  const on = flipOn(flipOn(c, a), b)
  expect(switchedOn(on).map(s => s.id)).toEqual([b.id])
  expect(moved(flipOff(on, b), c)).toEqual([])
})

test('a bend that is part of a bigger one goes dark under it', () => {
  const c = starter()
  const big = named('Codec: ambient cloud')
  const on = flipOn(flipOn(c, named('Codec: endless climb')), big)
  expect(switchedOn(on).map(s => s.id)).toEqual([big.id])
  expect(moved(flipOff(on, big), c)).toEqual([])
})

test('a stage a switch brought up stays up until its last switch is off', () => {
  const c = starter()
  const a = named('Codec: endless climb')
  const b = BEND_SWITCHES.find(
    s => s.stage === 'Glitch buffer' && s.name === 'slivers in the wrong order',
  )!
  const shredded = named('Glitch buffer: shredded')
  const on = [a, b, shredded].reduce(flipOn, c)
  expect(on.glitchMix).toBeGreaterThan(0)
  const less = flipOff(on, b)
  expect(isOn(shredded, less)).toBe(true)
  expect(less.glitchMix).toBeGreaterThan(0)
  expect(moved([a, shredded].reduce(flipOff, less), c)).toEqual([])
})

test('a wire you set to the bend’s own value yourself is yours', () => {
  const c = starter()
  const s = named('Clatter: folded blat')
  const mine = { ...flipOff(flipOn(c, s), s), drumRom: 1 }
  expect(moved(flipOff(flipOn(mine, s), s), mine)).toEqual([])
})

test('a stage you brought up yourself is not a switch’s to take down', () => {
  const climb = named('Codec: endless climb')
  const shreds = named('Glint: a sine in shreds')
  flipOn({ ...DEFAULT_CONTROLS }, climb)
  flipOn({ ...DEFAULT_CONTROLS }, shreds)
  // The slot and the level the switches would have used, off another board.
  const seat = flipOn({ ...DEFAULT_CONTROLS }, climb)
  const mine: Controls = {
    ...seat,
    ...Object.fromEntries(
      Object.keys(climb.patch).map(k => [k, DEFAULT_CONTROLS[k as ControlKey]]),
    ),
    fmLevel: 0.8,
  }
  expect(moved(flipOff(flipOn(mine, climb), climb), mine)).toEqual([])
  expect(moved(flipOff(flipOn(mine, shreds), shreds), mine)).toEqual([])
})

test('a knob turned on a lit bend leaves nothing behind once it is pressed on and off', () => {
  const c = starter()
  const s = named('Clatter: folded blat')
  const nudged = { ...flipOn(c, s), drumRomDataFault: 0 }
  expect(isOn(s, nudged)).toBe(false)
  const left = moved(flipOff(flipOn(nudged, s), s), c)
  expect(left.filter(k => k !== 'drumRomDataFault')).toEqual([])
})

test('with every slot busy a second effect bend takes over from the first', () => {
  const full: Controls = { ...starter() }
  const users = BENDS.filter(b => !['Codec', 'Radio'].includes(b.group))
  BEND_SLOT_KEYS.forEach((key, i) => {
    full[key] = bendId(users[i]!.group)
    full[users[i]!.mix] = 0.5
  })
  const climb = named('Codec: endless climb')
  const radio = named('Radio: whistling drums')
  const both = flipOn(flipOn(full, climb), radio)
  expect(switchedOn(both).map(s => s.id)).toEqual([radio.id])
  expect(moved(flipOff(both, radio), full)).toEqual([])
})

test('a bend on a muted machine is heard, and mutes it again on the way out', () => {
  const c = { ...starter(), chipMute: 1 }
  const s = named('Plinky: notes sink')
  expect(flipOn(c, s).chipMute).toBe(0)
  expect(moved(flipOff(flipOn(c, s), s), c)).toEqual([])
})

test('a bend a link brought in comes off to stock', () => {
  const s = named('Plinky: notes sink')
  const linked = { ...starter(), chipDivLeak: 1 }
  expect(flip(linked, s).chipDivLeak).toBe(0)
})

test('memory faults show on a mono synth only while its memory plays', () => {
  const rot = named('Growler: rot')
  expect(rot.reaches!(starter())).toBe(false)
  expect(rot.reaches!({ ...starter(), monoSeqOn: 1 })).toBe(true)
  expect(named('Growler: folds up').reaches).toBeUndefined()
})

test('a machine hunted by the oscillator brings it up, and sends it away', () => {
  const c = starter()
  const a = named('Plinky: hunted')
  const b = named('Glint: hunted')
  const on = flipOn(c, a)
  expect(on.oscLevel).toBeGreaterThan(0)
  const over = flipOn(on, b)
  expect(switchedOn(over).map(s => s.id)).toEqual([b.id])
  expect(moved(flipOff(over, b), c)).toEqual([])
  expect(named('Howler: hunted').reaches!(c)).toBe(false)
})

test('a hunt that came in on a link leaves no oscillator droning', () => {
  const s = named('Plinky: hunted')
  const linked = { ...starter(), ...s.patch, oscLevel: 0.35 }
  expect(flipOff(linked, s).oscLevel).toBe(0)
  const mine = { ...starter(), oscLevel: 0.35 }
  expect(moved(flipOff(flipOn(mine, s), s), mine)).toEqual([])
})

test('the reverb writes a tune only where one is heard', () => {
  const s = named('Rack verb: writes Howler’s tune')
  expect(s.reaches!(starter())).toBe(false)
  const lead = { ...starter(), leadSeqOn: 1, leadLevel: 0.6 }
  expect(s.reaches!(lead)).toBe(true)
  expect(s.reaches!({ ...lead, leadMute: 1 })).toBe(false)
  const bass = named('Rack verb: writes Growler’s bass line').reaches!
  expect(bass(lead)).toBe(false)
  const onGlint = { ...starter(), monoSeqOn: 1, monoSeqTo: 1, monoLevel: 0 }
  expect(bass(onGlint)).toBe(true)
  expect(bass({ ...onGlint, fmLevel: 0 })).toBe(false)
})

test('the drums in Glint’s wave table need the drums', () => {
  const wave = named('Glint: every hit becomes the wave')
  expect(wave.reaches!(starter())).toBe(true)
  expect(wave.reaches!({ ...starter(), drumLevel: 0 })).toBe(false)
  expect(wave.reaches!({ ...starter(), drumMute: 1 })).toBe(false)
})

test('the switches up front all exist, and the rest follow', () => {
  for (const stage of new Set(BEND_SWITCHES.map(s => s.stage))) {
    const { all, front } = switchesFor([stage])
    expect(front, stage).toBeLessThanOrEqual(4)
    expect(new Set(all).size, stage).toBe(
      BEND_SWITCHES.filter(s => s.stage === stage).length,
    )
  }
  expect(switchesFor(MIX_STAGES).front).toBe(11)
})

test('throw three puts on three bends that can be heard, and all off clears them', () => {
  const c = starter()
  let board = c
  for (let seed = 1; seed < 200; seed++) {
    board = throwThree(board, ['Plinky', 'Clatter'], dice(seed))
    const on = switchedOn(board)
    expect(on.length).toBe(3)
    expect(new Set(on.map(s => s.stage)).size).toBe(3)
    for (const s of on) {
      expect(s.reaches?.(board) ?? true, s.id).toBe(true)
      expect(['Plinky', 'Clatter', ...MIX_STAGES]).toContain(s.stage)
    }
  }
  expect(moved(allOff(board), c)).toEqual([])
})

test('throw three finds three that fit when every slot is busy', () => {
  const full: Controls = { ...starter() }
  const users = BENDS.filter(b => !['Codec', 'Radio'].includes(b.group))
  BEND_SLOT_KEYS.forEach((key, i) => {
    full[key] = bendId(users[i]!.group)
    full[users[i]!.mix] = 0.5
  })
  const lit = Array.from({ length: 60 }, (_, seed) => {
    const on = throwThree(full, ['Plinky', 'Clatter'], dice(seed + 1))
    expect(moved(allOff(on), full)).toEqual([])
    return switchedOn(on).length
  })
  expect(Math.min(...lit)).toBe(3)
})

// The cuts have the same test beside them.
const PINS = BEND_SWITCHES.filter(s => !CUTS.some(cut => cut.patch === s.patch))
test.each(PINS.map(s => [s.id, s] as const))('you can hear %s', (_id, s) => {
  const quiet = { chipLevel: 0, drumLevel: 0, fmLevel: 0, pcmLevel: 0 }
  const solo: Partial<Controls> =
    s.stage === 'Plinky'
      ? { chipLevel: 0.6, chipClockX: 2.5 }
      : s.stage === 'Growler'
        ? { chipLevel: 0.05, monoLevel: 0.7 }
        : { chipLevel: 0.05, leadLevel: 0.7 }
  const bare = { ...DEFAULT_CONTROLS, ...quiet, ...solo }
  const a = render(bare, 2)
  const b = render(flipOn(bare, s), 2)
  expect(rms(a.map((v, i) => v - b[i]!))).toBeGreaterThan(0.5 * rms(a))
})
