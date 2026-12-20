import { describe, expect, it } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import {
  BEND_SLOT_KEYS,
  BENDS,
  bendAt,
  groupKeys,
} from '../ui/controls/index.ts'
import { THROWS } from '../ui/throws.ts'
import {
  EXPERIMENTS,
  LAB_BOARD,
  bumps,
  groupOf,
  isOn,
  levelOn,
  missingNeeds,
  presetsFor,
  startOverPatch,
  switchPatch,
} from './experiments.ts'

const START = { ...DEFAULT_CONTROLS, ...LAB_BOARD }

const LAB_BENDS = EXPERIMENTS.filter(e => BENDS.some(b => b.group === e.group))

/** The board with each stage switched in, in turn. */
const switchedIn = (stages: typeof EXPERIMENTS, from = START) =>
  stages.reduce((c, e) => ({ ...c, ...switchPatch(e, c, true) }), from)

describe('lab experiments', () => {
  it('have unique ids', () => {
    const ids = EXPERIMENTS.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(EXPERIMENTS)('$id sweeps and needs its own knobs', e => {
    groupOf(e)
    const own = groupKeys(e.group)
    for (const k of e.pad) expect(own).toContain(k)
    for (const k of Object.keys(e.needs ?? {})) expect(own).toContain(k)
  })

  it.each(EXPERIMENTS)('$id holds throws that exist', e => {
    for (const name of e.throws) expect(THROWS.map(t => t.name)).toContain(name)
  })

  it.each(LAB_BENDS)('$id puts its bend on the chain', e => {
    const board = { ...START, ...missingNeeds(e, START) }
    expect(BEND_SLOT_KEYS.map(k => bendAt(board[k])?.group)).toContain(e.group)
  })

  it('leaves a knob the reader moved where it is', () => {
    const crusher = EXPERIMENTS.find(e => e.id === 'crusher')!
    expect(
      missingNeeds(crusher, { ...START, crushMix: 0.3 }),
    ).not.toHaveProperty('crushMix')
  })

  it('starts the kit over on the lab beat, not an empty pattern', () => {
    const clatter = EXPERIMENTS.find(e => e.id === 'clatter')!
    expect(startOverPatch(clatter).drumKick).toBe(LAB_BOARD.drumKick)
  })

  it.each(EXPERIMENTS)('$id is on once opened, and switches off and on', e => {
    expect(groupKeys(e.group)).toContain(e.level)
    expect(levelOn(e)).toBeGreaterThan(0)
    const opened = { ...START, ...missingNeeds(e, START) }
    expect(isOn(e, opened)).toBe(true)
    const off = { ...opened, ...switchPatch(e, opened, false) }
    expect(isOn(e, off)).toBe(false)
    const back = { ...off, ...switchPatch(e, off, true) }
    expect(isOn(e, back)).toBe(true)
  })

  it("gives a bypassed bend's slot to the next bend before a sounding one", () => {
    const six = LAB_BENDS.slice(0, BEND_SLOT_KEYS.length)
    const seventh = LAB_BENDS[BEND_SLOT_KEYS.length]!
    const full = switchedIn(six)
    const off = { ...full, ...switchPatch(six[2]!, full, false) }
    expect(bumps(seventh, off)).toBeUndefined()
    const after = { ...off, ...switchPatch(seventh, off, true) }
    expect(isOn(seventh, after)).toBe(true)
    for (const e of six.filter(x => x !== six[2]))
      expect(isOn(e, after), e.id).toBe(true)
  })

  it('names the sounding bend a seventh takes off the chain', () => {
    const six = LAB_BENDS.slice(0, BEND_SLOT_KEYS.length)
    const seventh = LAB_BENDS[BEND_SLOT_KEYS.length]!
    const full = switchedIn(six)
    const out = bumps(seventh, full)
    expect(six.map(e => e.group)).toContain(out)
    const after = { ...full, ...switchPatch(seventh, full, true) }
    expect(isOn(seventh, after)).toBe(true)
    expect(
      isOn(
        six.find(e => e.group === out)!,
        after,
      ),
    ).toBe(false)
    expect(bumps(seventh, START)).toBeUndefined()
  })

  it.each(EXPERIMENTS)('$id has only presets you can hear', e => {
    for (const p of presetsFor(e)) {
      const after = p.apply(START)
      expect(isOn(e, after), p.name).toBe(true)
      expect(p.stands(after), p.name).toBe(true)
    }
  })
})
