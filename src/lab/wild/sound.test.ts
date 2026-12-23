import { describe, expect, it } from 'vitest'

import { deviation, SR } from '../../dsp/testRender.ts'
import { EXPERIMENTS, isOn, switchPatch } from '../experiments.ts'
import { WILDS } from './index.ts'
import { change, levelDb, play, walk, type Take } from './listen.ts'
import { wildBoard, type Wild } from './wild.ts'

import type { Controls } from '../../controls.ts'

// Whether a combination sounds the way it says: each one rendered offline at
// its start and at the corners of its pad. The render throws on a stage that
// goes non-finite.
const SECONDS = 4

const QUIETEST_DB = -42
const LOUDEST_DB = -2
const MOST_PINNED = 0.8

// Average change across the bands. One notch on a mix is under 1 dB, and two
// takes of a board with dice on it are about 1.5 apart.
const CORNER_TO_CORNER_DB = 6
const ALONG_AN_AXIS_DB = 3
const BACK_TO_CALM_DB = 5

const QUIET_BY = 15
const LOST_WITH_VOLUME_DB = 12

// As far as heard.test.ts asks a stage to change the bed.
const STAGE_HEARD = 0.1
const WIRE_HEARD = 0.05

const PLACES = {
  start: null,
  'bottom left': [0, 0],
  'bottom right': [1, 0],
  'top left': [0, 1],
  'top right': [1, 1],
} as const
type Place = keyof typeof PLACES
const NAMES: readonly Place[] = [
  'start',
  'bottom left',
  'bottom right',
  'top left',
  'top right',
]

const boardAt = (w: Wild, place: Place) =>
  wildBoard(w, PLACES[place] ?? w.start)

const WIRES = ['mod0Src', 'mod1Src', 'mod2Src', 'mod3Src'] as const

describe.each(WILDS)('$id', w => {
  const takes = new Map<Place, Take>()
  const take = (place: Place) => {
    const t = takes.get(place) ?? play(boardAt(w, place), SECONDS)
    takes.set(place, t)
    return t
  }

  /** The most that `edit` changes the sound, trying one place then the next
      until it is enough. */
  const heard = (edit: (c: Controls) => Partial<Controls>, enough: number) => {
    let most = 0
    for (const place of NAMES) {
      const c = boardAt(w, place)
      const out = play({ ...c, ...edit(c) }, SECONDS).out
      most = Math.max(most, deviation(out, take(place).out))
      if (most > enough) break
    }
    return most
  }

  it.each(NAMES)('is neither silent nor pinned at the %s', place => {
    const { out, pinned } = take(place)
    expect(out.every(Number.isFinite)).toBe(true)
    expect(levelDb(out)).toBeGreaterThan(QUIETEST_DB)
    expect(levelDb(out)).toBeLessThan(LOUDEST_DB)
    expect(pinned).toBeLessThan(MOST_PINNED)
  })

  // The output volume is inside the feedback bus's loop, so a combination that
  // leans on that loop can die when the reader turns it down.
  it('keeps going with the volume down', () => {
    const c = boardAt(w, 'start')
    const low = play({ ...c, outGain: c.outGain - QUIET_BY }, SECONDS).out
    expect(levelDb(take('start').out) - levelDb(low)).toBeLessThan(
      QUIET_BY + LOST_WITH_VOLUME_DB,
    )
  })

  it('sounds different along each axis, and most from corner to corner', () => {
    const between = (a: Place, b: Place) => change(take(a).out, take(b).out)
    expect(
      Math.max(
        between('bottom left', 'bottom right'),
        between('top left', 'top right'),
      ),
      'across',
    ).toBeGreaterThan(ALONG_AN_AXIS_DB)
    expect(
      Math.max(
        between('bottom left', 'top left'),
        between('bottom right', 'top right'),
      ),
      'up',
    ).toBeGreaterThan(ALONG_AN_AXIS_DB)
    expect(
      between('bottom left', 'top right'),
      'corner to corner',
    ).toBeGreaterThan(CORNER_TO_CORNER_DB)
  })

  it.each(w.stages)('plays %s loud enough to hear', id => {
    const e = EXPERIMENTS.find(x => x.id === id)!
    const without = (c: Controls) =>
      isOn(e, c) ? switchPatch(e, c, false) : {}
    expect(heard(without, STAGE_HEARD)).toBeGreaterThan(STAGE_HEARD)
  })

  it('has no wire that does nothing', () => {
    for (const src of WIRES.filter(k => boardAt(w, 'start')[k] !== 0))
      expect(
        heard(() => ({ [src]: 0 }), WIRE_HEARD),
        `the wire on ${src}`,
      ).toBeGreaterThan(WIRE_HEARD)
  })

  it('comes back to calm from the top right', () => {
    const calm = [0, 0] as const
    const wild = [1, 1] as const
    const { out } = walk(w, [calm, wild, wild, calm, calm, calm], 2)
    expect(change(take('bottom left').out, out.subarray(-2 * SR))).toBeLessThan(
      BACK_TO_CALM_DB,
    )
  })
})
