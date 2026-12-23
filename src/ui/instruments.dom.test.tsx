// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'

import { DEFAULT_CONTROLS, sameControls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { bench, INSTRUMENTS, parseBench } from './bench.ts'
import { BENDS, GROUPS, sliderFor } from './controls/index.ts'
import { shownOn } from './fitted.ts'
import { Instruments } from './Instruments.tsx'
import { OpenGroup } from './Section.tsx'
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
})

const machine = (name: string) => screen.getByRole('group', { name })
const group = (name: string) => screen.queryByRole('group', { name })
const addButton = () => screen.getByRole('button', { name: 'add ▾' })
// The menu lists instruments and pedals; these are the instruments in it.
const instrumentItems = () =>
  screen
    .queryAllByRole('menuitem')
    .filter(item =>
      (INSTRUMENTS as readonly string[]).includes(
        item.textContent.replace(/ \(.*\)$/, ''),
      ),
    )
const addAll = () => {
  fireEvent.click(addButton())
  for (let item; (item = instrumentItems()[0]);) fireEvent.click(item)
  // The pedals are still on offer, so the menu stays up until dismissed.
  fireEvent.keyDown(window, { key: 'Escape' })
}
const putAway = (stage: string) =>
  fireEvent.click(screen.getByRole('button', { name: `put away ${stage}` }))

test('the toy and the kit show alone while the other three have no level', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(group('plinky')).not.toBeNull()
  expect(group('clatter')).not.toBeNull()
  expect(group('glint')).toBeNull()
  expect(group('parlor')).toBeNull()
  expect(group('growler')).toBeNull()
  expect(screen.getAllByRole('button', { name: /^put away / })).toHaveLength(2)
})

test('putting away the toy keyboard hides it and add brings it back', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  putAway('Plinky')
  expect(group('plinky')).toBeNull()
  fireEvent.click(addButton())
  fireEvent.click(screen.getByRole('menuitem', { name: /^Plinky/ }))
  expect(group('plinky')).not.toBeNull()
})

test('every machine added has a ⋯ menu', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  for (const name of ['plinky', 'clatter', 'glint', 'parlor', 'growler'])
    expect(group(name)).not.toBeNull()
  expect(screen.getByRole('region', { name: 'spool' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'layercake' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'sheet' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'bottle' })).toBeTruthy()
  expect(screen.getAllByRole('button', { name: /^more for / })).toHaveLength(
    INSTRUMENTS.length,
  )
})

test('add names each machine with what it is and lays out the pick', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  fireEvent.click(addButton())
  expect(instrumentItems().map(item => item.textContent)).toEqual([
    'Glint (FM synth)',
    'Parlor (home keyboard)',
    'Growler (mono synth)',
    'Howler (lead synth)',
    'Prattle (speech chip)',
    'Spool (tape loop)',
    'Layercake (four-track)',
    'Sheet (struck metal)',
    'Bottle (glass bottle)',
  ])
  fireEvent.click(screen.getByRole('menuitem', { name: /^Glint/ }))
  expect(group('glint')).not.toBeNull()
  expect(bench.get().instruments).toEqual(['Glint'])
  expect(screen.queryByRole('menuitem', { name: /^Glint/ })).toBeNull()
})

test('adding a machine with its level down brings the level up to sound', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(engine.controls.get().monoLevel).toBe(0)
  fireEvent.click(addButton())
  fireEvent.click(screen.getByRole('menuitem', { name: /^Growler/ }))
  expect(engine.controls.get().monoLevel).toBe(0.6)
  expect(
    screen
      .getByRole('button', { name: 'volume Growler' })
      .getAttribute('aria-expanded'),
  ).toBe('false')
})

test('closing a machine hides it and the menu offers it again', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  putAway('Glint')
  expect(group('glint')).toBeNull()
  fireEvent.click(addButton())
  expect(instrumentItems().map(item => item.textContent)).toEqual([
    'Glint (FM synth)',
  ])
})

test('randomize rolls that machine and leaves the others where they were', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  const roll = screen.getAllByRole('button', { name: 'randomize' })
  expect(roll).toHaveLength(INSTRUMENTS.length)
  const before = engine.controls.get()
  fireEvent.click(roll[0]!)
  const now = engine.controls.get()
  expect(sameControls(now, before)).toBe(false)
  expect(now.drumLevel).toBe(before.drumLevel)
  expect(now.fmLevel).toBe(before.fmLevel)
})

test('the ⋯ menu picks a kind of roll, rolls it and keeps it on the face', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  fireEvent.click(screen.getByRole('button', { name: 'more for Clatter' }))
  const names = screen.getAllByRole('menuitem').map(item => item.textContent)
  expect(names).toEqual([
    'sound',
    'nudge',
    'faults',
    'play',
    'pattern',
    'everything',
    'undo',
  ])
  fireEvent.click(screen.getByRole('menuitem', { name: 'pattern' }))
  expect(
    screen.getAllByRole('button', { name: 'pattern' }).length,
  ).toBeGreaterThan(0)
  expect(screen.queryByRole('menuitem')).toBeNull()
  expect(engine.controls.get().drumLevel).toBe(DEFAULT_CONTROLS.drumLevel)
})

test('undo in the roll menu puts the stage back', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  const before = engine.controls.get()
  fireEvent.click(
    within(machine('glint')).getByRole('button', { name: 'randomize' }),
  )
  expect(sameControls(engine.controls.get(), before)).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'more for Glint' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'undo' }))
  expect(sameControls(engine.controls.get(), before)).toBe(true)
})

test('the speaker opens a volume popover whose mute keeps the level, and a roll leaves it muted', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  const speaker = screen.getByRole('button', { name: 'volume Clatter' })
  expect(speaker.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(speaker)
  expect(speaker.getAttribute('aria-expanded')).toBe('true')
  const mute = screen.getByRole('checkbox', { name: 'mute' })
  expect(mute).toHaveProperty('checked', false)
  fireEvent.click(mute)
  expect(engine.controls.get().drumMute).toBe(1)
  expect(engine.controls.get().drumLevel).toBe(DEFAULT_CONTROLS.drumLevel)
  expect(mute).toHaveProperty('checked', true)
  fireEvent.click(
    within(machine('clatter')).getByRole('button', { name: 'randomize' }),
  )
  expect(engine.controls.get().drumMute).toBe(1)
  fireEvent.click(mute)
  expect(engine.controls.get().drumMute).toBe(0)
})

test('the popover slider moves the Level, and zero lights the speaker and the mute box', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  fireEvent.click(screen.getByRole('button', { name: 'volume Clatter' }))
  const popover = screen.getByRole('group', { name: 'Clatter volume' })
  const level = within(popover).getByRole('slider', { name: 'Level' })
  fireEvent.change(level, { target: { value: '400' } })
  const up = engine.controls.get().drumLevel
  expect(up).not.toBe(DEFAULT_CONTROLS.drumLevel)
  fireEvent.change(level, { target: { value: '0' } })
  expect(engine.controls.get().drumLevel).toBe(0)
  expect(engine.controls.get().drumMute).toBe(0)
  const mute = within(popover).getByRole('checkbox', { name: 'mute' })
  expect(mute).toHaveProperty('checked', true)
  fireEvent.click(mute)
  expect(engine.controls.get().drumLevel).toBe(up)
  expect(mute).toHaveProperty('checked', false)
})

test('only the machines with no speaker cap keep a Level slider on the face', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  expect(screen.getAllByRole('slider', { name: 'Level' })).toHaveLength(4)
  expect(
    within(machine('clatter')).queryByRole('slider', { name: 'Level' }),
  ).toBeNull()
})

test('every machine on the shared rail shows the rail lamp', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addAll()
  for (const name of ['plinky', 'clatter', 'glint', 'parlor', 'growler'])
    expect(within(group(name)!).getByText('4.50 V')).toBeTruthy()
})

test('a machine pulled down to no level stays on the bench', () => {
  engine.set('fmLevel', 0.5)
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(group('glint')).not.toBeNull()
  act(() => engine.set('fmLevel', 0))
  expect(group('glint')).not.toBeNull()
})

test('no pedal sits on the bench until it is added from the menu', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(group('gnash')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'add ▾' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /^Gnash/ }))
  expect(group('gnash')).not.toBeNull()
  expect(group('ember')).toBeNull()
})

test('adding a bypassed pedal from the menu switches it back on', () => {
  engine.controls.set({ ...DEFAULT_CONTROLS, echoMute: 1, echoLevel: 0.4 })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'add ▾' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /^Ricochet/ }))
  expect(engine.controls.get().echoMute).toBe(0)
  expect(engine.controls.get().echoLevel).toBeCloseTo(0.4)
})

test('add groups every pedal by sound, names it with what it is, benches the pick and brings its mix up', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'add ▾' }))
  const rows = [...screen.getByRole('menu').children].map(el => el.textContent)
  expect(rows[0]).toBe('instruments')
  expect(rows.slice(rows.indexOf('pedals'))).toEqual([
    'pedals',
    'Gnash (stompbox)',
    'Clipper (distortion)',
    'Crusher (bit crusher)',
    'Codec (lossy codec)',
    'Radio (FM broadcast)',
    'Ember (tube amp)',
    'Wraith (tape delay)',
    'Ricochet (delay pedal)',
    'Boing (spring reverb)',
    'Rack verb (digital reverb)',
    'Chorale (ensemble)',
    'Octave (octave sub and up)',
    'Freq shifter (frequency shifter)',
    'Ring mod (ring modulator)',
    'Comb (comb filter)',
    'Screech filter (resonant filter)',
    'Glitch buffer (stutter)',
  ])
  fireEvent.click(screen.getByRole('menuitem', { name: /^Ember/ }))
  expect(bench.get().pedals).toEqual(['Ember'])
  expect(group('ember')).not.toBeNull()
  expect(shownOn(engine.controls.get()).has('Ember')).toBe(true)
  expect(engine.controls.get().ampMix).toBe(0.5)
  expect(screen.queryByRole('menuitem', { name: /^Ember/ })).toBeNull()
})

const chainOf = (...ids: number[]) => {
  for (const k of [0, 1, 2, 3, 4, 5] as const)
    engine.set(`bendSlot${k}`, ids[k] ?? 0)
}

const addSocketed = (name: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: 'add ▾' }))
  fireEvent.click(screen.getByRole('menuitem', { name }))
}

test('add slots a socketed pick into the first empty socket, brings its mix up and puts its face on the bench', () => {
  chainOf(1)
  engine.set('octMix', 0)
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addSocketed(/^Octave/)
  const after = engine.controls.get()
  expect(after.bendSlot0).toBe(1)
  expect(after.bendSlot1).toBe(8)
  expect(after.octMix).toBe(0.5)
  expect(bench.get().bends).toEqual(['Octave'])
  expect(shownOn(after).has('Octave')).toBe(true)
  expect(group('octave')).not.toBeNull()
  expect(screen.getByRole('img', { name: 'position 2' })).toBeTruthy()
  expect(screen.queryByRole('menuitem', { name: /^Octave/ })).toBeNull()
})

test('add with all six sockets full trades out the last one', () => {
  chainOf(1, 2, 3, 4, 5, 6)
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addSocketed(/^Octave/)
  expect(engine.controls.get().bendSlot5).toBe(8)
})

test('add lists a socketed pedal at mix 0 and brings it up where it sits', () => {
  chainOf(0, 8)
  engine.set('octMix', 0)
  render(<Instruments seconds={0} onOpen={() => {}} />)
  addSocketed(/^Octave/)
  const after = engine.controls.get()
  expect(after.bendSlot0).toBe(0)
  expect(after.bendSlot1).toBe(8)
  expect(after.octMix).toBe(0.5)
  expect(group('octave')).not.toBeNull()
})

test('every socketed pedal has a face', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'add ▾' }))
  for (const { group: name } of BENDS)
    fireEvent.click(
      screen.getByRole('menuitem', {
        name: new RegExp(`^${name} \\(`),
      }),
    )
  expect(bench.get().bends.toSorted()).toEqual(
    BENDS.map(b => b.group).toSorted(),
  )
  for (const { group: name } of BENDS)
    expect(group(name.toLowerCase())).not.toBeNull()
})

test('a bend face bypasses its bend and back with the mix left where it was, opens its panel and puts itself away', () => {
  const opened: string[] = []
  chainOf(0, 0, 4)
  engine.set('combMix', 0.7)
  bench.set({ ...bench.get(), bends: ['Comb'] })
  render(<Instruments seconds={0} onOpen={s => opened.push(s)} />)
  const bypass = screen.getByRole('button', { name: 'bypass Comb' })
  expect(bypass.getAttribute('aria-pressed')).toBe('false')
  expect(screen.getByRole('img', { name: 'position 3' })).toBeTruthy()
  fireEvent.click(bypass)
  expect(engine.controls.get().combMute).toBe(1)
  expect(engine.controls.get().combMix).toBe(0.7)
  expect(engine.controls.get().bendSlot2).toBe(4)
  expect(bypass.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(bypass)
  expect(engine.controls.get().combMute).toBe(0)
  expect(engine.controls.get().combMix).toBe(0.7)
  fireEvent.click(screen.getByRole('button', { name: 'all controls' }))
  expect(opened).toEqual(['Comb'])
  putAway('Comb')
  expect(group('comb')).toBeNull()
  expect(bench.get().bends).toEqual([])
  expect(engine.controls.get().combMix).toBe(0.7)
})

test('a bend face in no position says so and its footswitch slots it in', () => {
  chainOf(1)
  engine.set('combMix', 0.7)
  bench.set({ ...bench.get(), bends: ['Comb'] })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(screen.getByRole('img', { name: 'in no position' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'bypass Comb' }))
  expect(engine.controls.get().bendSlot1).toBe(4)
  expect(engine.controls.get().combMix).toBe(0.7)
})

test('a bend face badge follows the relay and an open joint', () => {
  const walkOf = (walk: number[], dropped = 0) =>
    act(() =>
      engine.meter.set({
        ...engine.meter.get(),
        walk: Uint8Array.from(walk),
        dropped,
      }),
    )
  chainOf(1, 4)
  bench.set({ ...bench.get(), bends: ['Comb'] })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(screen.getByRole('img', { name: 'position 2' })).toBeTruthy()
  walkOf([1, 0, 2, 3, 4, 5])
  expect(
    screen.getByRole('img', { name: 'position 2, running at 1' }).textContent,
  ).toBe('now 1')
  walkOf([1, 0, 2, 3, 4, 5], 0b1)
  expect(screen.getByRole('img', { name: 'position 2, dropped' })).toBeTruthy()
  walkOf([0, 1, 2, 3, 4, 5])
  expect(screen.getByRole('img', { name: 'position 2' })).toBeTruthy()
})

test('bend faces sit in chain order', () => {
  chainOf(8, 4)
  engine.set('octMix', 0.5)
  engine.set('combMix', 0.5)
  bench.set({ ...bench.get(), bends: ['Comb', 'Octave'] })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  const names = screen
    .getAllByRole('group')
    .map(g => g.getAttribute('aria-label'))
    .filter(n => n === 'comb' || n === 'octave')
  expect(names).toEqual(['octave', 'comb'])
})

test('a pedal face brings a dry pedal up, bypasses it, opens its panel and puts itself away', () => {
  const opened: string[] = []
  bench.set({
    instruments: [],
    closed: [],
    pedals: ['Boing'],
    bends: [],
    roll: false,
    grid: false,
  })
  engine.set('revMix', 0)
  render(<Instruments seconds={0} onOpen={s => opened.push(s)} />)
  expect(screen.getAllByRole('slider').length).toBeGreaterThan(2)
  const bypass = screen.getByRole('button', { name: 'bypass Boing' })
  expect(bypass.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(bypass)
  expect(engine.controls.get().revMix).toBe(0.5)
  expect(bypass.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(bypass)
  expect(engine.controls.get().revMute).toBe(1)
  expect(bypass.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(bypass)
  expect(engine.controls.get().revMute).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: 'all controls' }))
  expect(opened).toEqual(['Boing'])
  putAway('Boing')
  expect(group('boing')).toBeNull()
  expect(bench.get().pedals).toEqual([])
})

test('a pedal slider moves its own control and goes back to stock on a double press', () => {
  bench.set({
    instruments: [],
    closed: [],
    pedals: ['Boing'],
    bends: [],
    roll: false,
    grid: false,
  })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  const mix = screen.getByRole('slider', { name: 'Reverb level' })
  fireEvent.change(mix, { target: { value: '1000' } })
  expect(engine.controls.get().revMix).toBe(1)
  expect(engine.controls.get().revDecayS).toBe(DEFAULT_CONTROLS.revDecayS)
  fireEvent.doubleClick(screen.getByText('Reverb level'))
  expect(engine.controls.get().revMix).toBe(DEFAULT_CONTROLS.revMix)
})

test('a pedal selector switch goes to the next position on each press', () => {
  bench.set({
    instruments: [],
    closed: [],
    pedals: ['Gnash'],
    bends: [],
    roll: false,
    grid: false,
  })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  const before = engine.controls.get().stompCircuit
  fireEvent.change(screen.getByRole('combobox', { name: /^Circuit/ }), {
    target: { value: String(before + 1) },
  })
  expect(engine.controls.get().stompCircuit).toBe(before + 1)
})

test('Wraith’s face trades its Time slider for the sync dropdown', () => {
  bench.set({
    instruments: [],
    closed: [],
    pedals: ['Wraith'],
    bends: [],
    roll: false,
    grid: false,
  })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  const time = sliderFor('delayMs').label
  expect(screen.getByRole('slider', { name: time })).not.toBeNull()
  const sync = screen.getByRole('combobox', { name: 'Time sync' })
  expect((sync as HTMLSelectElement).value).toBe('0')
  fireEvent.change(sync, { target: { value: '1' } })
  expect(engine.controls.get().dlySync).toBe(1)
  expect(screen.queryByRole('slider', { name: time })).toBeNull()
  act(() => engine.set('dlySync', 0))
})

test('the stage panel of a pedal puts it on the bench and takes it off', () => {
  const verb = GROUPS.find(g => g.name === 'Boing')!
  render(<OpenGroup group={verb} onClose={() => {}} seconds={0} />)
  const row = () => {
    fireEvent.click(screen.getByRole('button', { name: 'more for Boing' }))
    return screen.getByRole('menuitemcheckbox', { name: 'on the bench' })
  }
  fireEvent.click(row())
  expect(bench.get().pedals).toEqual(['Boing'])
  const on = row()
  expect(on.getAttribute('aria-checked')).toBe('true')
  fireEvent.click(on)
  expect(bench.get().pedals).toEqual([])
})

test('the mic stage panel offers to open the mic, and says when it is open', () => {
  const mic = GROUPS.find(g => g.name === 'Mic')!
  render(<OpenGroup group={mic} onClose={() => {}} seconds={0} />)
  fireEvent.click(screen.getByRole('button', { name: 'more for Mic' }))
  const row = screen.getByRole('menuitemcheckbox', { name: 'open mic' })
  expect(row.getAttribute('aria-checked')).toBe('false')
  act(() => engine.micOn.set(true))
  expect(row.getAttribute('aria-checked')).toBe('true')
  expect(screen.getByText('mic open')).toBeTruthy()
  act(() => engine.micOn.set(false))
})

test('the tape loop face comes up while the mic is open', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  const tape = () => screen.queryByRole('region', { name: 'spool' })
  expect(tape()).toBeNull()
  act(() => engine.micOn.set(true))
  expect(tape()).not.toBeNull()
  act(() => engine.micOn.set(false))
  expect(tape()).toBeNull()
})

test('an instrument stage panel has no bench toggle', () => {
  const toy = GROUPS.find(g => g.name === 'Plinky')!
  render(<OpenGroup group={toy} onClose={() => {}} seconds={0} />)
  expect(screen.queryByRole('button', { name: 'bench' })).toBeNull()
})

test('the instruments brought up are stored for the next load', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  fireEvent.click(addButton())
  fireEvent.click(screen.getByRole('menuitem', { name: /^Glint/ }))
  expect(parseBench(localStorage.getItem('bender.bench'))).toEqual({
    instruments: ['Glint'],
    closed: [],
    pedals: [],
    bends: [],
    roll: false,
    grid: false,
  })
})

test('a stored bench that is not one reads as the default', () => {
  const stock = {
    instruments: [],
    closed: [],
    pedals: [],
    bends: [],
    roll: false,
    grid: false,
  }
  expect(parseBench('{')).toEqual(stock)
  expect(parseBench('7')).toEqual(stock)
  expect(
    parseBench('{"instruments":["Glint",3],"pedals":["Ember",1]}'),
  ).toEqual({
    instruments: ['Glint'],
    closed: [],
    pedals: ['Ember'],
    bends: [],
    roll: false,
    grid: false,
  })
  expect(parseBench('{"instruments":[]}').pedals).toEqual([])
})

test('a machine added from the menu has its box on the map', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(shownOn(engine.controls.get()).has('Growler')).toBe(false)
  addAll()
  expect(shownOn(engine.controls.get()).has('Growler')).toBe(true)
})

test('the piano roll stays out of the listed toy keyboard panel until it is shown', () => {
  const toy = GROUPS.find(g => g.name === 'Plinky')!
  render(<OpenGroup group={toy} onClose={() => {}} seconds={0} />)
  fireEvent.click(screen.getByRole('button', { name: 'all settings' }))
  expect(screen.queryByRole('application', { name: /roll/i })).toBeNull()
  const before = document.body.innerHTML
  const toggle = () => {
    fireEvent.click(screen.getByRole('button', { name: 'more for Plinky' }))
    fireEvent.click(
      screen.getByRole('menuitemcheckbox', { name: 'show piano roll' }),
    )
  }
  toggle()
  expect(bench.get().roll).toBe(true)
  expect(bench.get().grid).toBe(false)
  expect(document.body.innerHTML).not.toBe(before)
  toggle()
  expect(bench.get().roll).toBe(false)
  expect(document.body.innerHTML).toBe(before)
})

test('show drum pattern stages a closed kit and leaves the panel without a grid', () => {
  bench.set({ ...bench.get(), grid: false, closed: ['Clatter'] })
  const kit = GROUPS.find(g => g.name === 'Clatter')!
  render(<OpenGroup group={kit} onClose={() => {}} seconds={0} />)
  fireEvent.click(screen.getByRole('button', { name: 'more for Clatter' }))
  fireEvent.click(
    screen.getByRole('menuitemcheckbox', { name: 'show drum pattern' }),
  )
  expect(bench.get().grid).toBe(true)
  expect(bench.get().roll).toBe(false)
  expect(bench.get().closed).toEqual([])
  expect(screen.queryByRole('button', { name: 'kick step 1' })).toBeNull()
})

test('the kit’s miniature pattern shows the grid it opens', () => {
  render(<Instruments seconds={0} onOpen={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'edit the drum pattern' }))
  expect(bench.get().grid).toBe(true)
})

test('the effect faces sit in signal order with a jack at each end, and loose bends come after', () => {
  chainOf(0, 4, 0, 2)
  engine.set('pedalOrder', 0)
  bench.set({
    ...bench.get(),
    bends: ['Ring mod', 'Crusher', 'Comb'],
    pedals: ['Ember', 'Gnash'],
  })
  render(<Instruments seconds={0} onOpen={() => {}} />)
  expect(
    [...document.querySelectorAll('[data-face]')].map(e =>
      e.getAttribute('data-face'),
    ),
  ).toEqual(['Comb', 'Crusher', 'Gnash', 'Ember', 'Ring mod'])
  expect(
    screen.getByRole('button', { name: /^Gnash in\. In from Crusher\.$/ }),
  ).toBeTruthy()
  expect(
    screen.getByRole('button', {
      name: /^Gnash out\. Out to Ember, through Wraith, Ricochet, Boing, Chorale\.$/,
    }),
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Ring mod in/ })).toBeNull()
})

test('a listed panel shows each part once, with all its rows', () => {
  const growler = GROUPS.find(g => g.name === 'Growler')!
  render(<OpenGroup group={growler} onClose={() => {}} seconds={0} />)
  fireEvent.click(screen.getByRole('button', { name: 'all settings' }))
  const folds = [...document.querySelectorAll('details > summary')].map(
    s => s.firstChild?.textContent,
  )
  expect(folds).toEqual([...new Set(folds)])
  const melody = [...document.querySelectorAll('details')].find(
    d => d.querySelector('summary')?.firstChild?.textContent === 'melody',
  )!
  expect(within(melody).queryByText('Accent')).not.toBeNull()
})
