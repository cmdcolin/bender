import { describe, expect, it } from 'vitest'

import { DEFAULT_CONTROLS, isControlKey } from '../../controls.ts'
import { coerceControl } from '../../ui/coerce.ts'
import { SLIDER_BY_KEY } from '../../ui/controls/index.ts'
import { boardFrom, boardFromUrl, boardHash } from '../../ui/share.ts'
import { THROWS } from '../../ui/throws.ts'
import { padAt } from '../entries.ts'
import { EXPERIMENTS, isOn } from '../experiments.ts'
import { WILDS } from './index.ts'
import {
  chain,
  laneA,
  wildBoard,
  wildPatch,
  wires,
  type Axis,
  type Move,
} from './wild.ts'

// Whether a combination is put together right. sound.test.ts plays each one.

const CORNERS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const

const inRange = (key: Move[0], v: number) => {
  const def = SLIDER_BY_KEY.get(key)
  return def ? v >= def.min && v <= def.max : coerceControl(key, v) === v
}

describe.each(WILDS)('$id', w => {
  const moves = [...w.across.moves, ...w.up.moves]

  it('has an id of its own that a link can carry', () => {
    expect(w.id).toMatch(/^[a-z0-9]+$/)
    expect(WILDS.filter(x => x.id === w.id)).toHaveLength(1)
    expect(EXPERIMENTS.map(e => e.id)).not.toContain(w.id)
  })

  it('says what happens in one sentence', () => {
    expect(w.name).not.toBe('')
    expect(w.blurb).toMatch(/^[A-Z][^.!?]*\.$/)
    expect(w.blurb.length).toBeLessThanOrEqual(180)
  })

  it('sets controls that exist, inside their ranges', () => {
    for (const [k, v] of Object.entries(w.board)) {
      expect(isControlKey(k), k).toBe(true)
      if (isControlKey(k)) expect(inRange(k, v), `${k} at ${v}`).toBe(true)
    }
  })

  it('leaves the reader’s volume alone', () => {
    const keys = [...Object.keys(w.board), ...moves.map(m => m[0])]
    expect(keys).not.toContain('outGain')
  })

  it('moves each knob once, over a stretch of its own range', () => {
    const keys = moves.map(m => m[0])
    expect(keys).toEqual([...new Set(keys)])
    for (const [key, from, to] of moves) {
      expect(SLIDER_BY_KEY.has(key), `${key} has a knob`).toBe(true)
      expect(inRange(key, from), `${key} from ${from}`).toBe(true)
      expect(inRange(key, to), `${key} to ${to}`).toBe(true)
      expect(from, key).not.toBe(to)
      expect(w.board, `${key} is the pad's to set`).not.toHaveProperty(key)
    }
  })

  it('moves several knobs on each axis, led by one the puck can be read off', () => {
    for (const axis of [w.across, w.up] satisfies Axis[]) {
      expect(axis.name).not.toBe('')
      expect(axis.moves.length).toBeGreaterThan(1)
      const [key, , , curve] = axis.moves[0]
      expect(SLIDER_BY_KEY.get(key)?.choices, key).toBeUndefined()
      expect(curve, key).not.toBe('end')
    }
  })

  it('reads the puck back off the board, and off the board in a link', () => {
    for (const [x, y] of [...CORNERS, w.start, [0.35, 0.6] as const]) {
      const c = wildBoard(w, [x, y])
      const linked = boardFrom(boardFromUrl('', boardHash('', c)) ?? {}, c)
      for (const [board, slack] of [
        [c, 0.001],
        [linked, 0.04],
      ] as const) {
        const at = padAt(w, board)
        expect(Math.abs(at.x - x), `across at ${x}`).toBeLessThan(slack)
        expect(Math.abs(at.y - y), `up at ${y}`).toBeLessThan(slack)
      }
    }
  })

  it('names every stage it turns on, and no other', () => {
    const on = new Set(
      [w.start, ...CORNERS].flatMap(at => {
        const c = wildBoard(w, at)
        return EXPERIMENTS.filter(e => isOn(e, c)).map(e => e.id)
      }),
    )
    expect([...w.stages].toSorted()).toEqual([...on].toSorted())
    expect(w.stages.length).toBeGreaterThan(1)
  })

  it('offers throws that exist', () => {
    expect(w.throws.length).toBeGreaterThan(0)
    for (const name of w.throws) expect(THROWS.map(t => t.name)).toContain(name)
  })

  it('starts and moves inside the pad', () => {
    for (const v of [...w.start, ...(w.move?.places.flat() ?? [])]) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
    if (!w.move) return
    expect(w.move.places.length).toBeGreaterThan(1)
    const bpm = wildBoard(w).drumBpm
    const seconds = (w.move.bars * 240) / bpm
    expect(seconds).toBeGreaterThan(0.2)
    expect(seconds).toBeLessThanOrEqual(120)
  })
})

describe('curves', () => {
  const axis = (curve: Move[3]): Axis => ({
    name: 'test',
    moves: [
      ['combFb', 0, 1],
      ['crushMix', 0, 1, curve],
    ],
  })
  const at = (curve: Move[3], x: number) =>
    wildPatch({ ...WILDS[0]!, across: axis(curve) }, x, 0).crushMix!

  it('leave from the low end and arrive at the high end', () => {
    for (const curve of ['even', 'early', 'late', 'end'] as const) {
      expect(at(curve, 0)).toBe(0)
      expect(at(curve, 1)).toBe(1)
    }
  })

  it('do their travel where their names say', () => {
    expect(at('even', 0.5)).toBeCloseTo(0.5)
    expect(at('early', 0.5)).toBeCloseTo(0.75)
    expect(at('late', 0.5)).toBeCloseTo(0.25)
    expect(at('end', 0.6)).toBe(0)
  })
})

describe('helpers', () => {
  it('chain puts the named bends in the slots and empties the rest', () => {
    expect(chain('Comb', 'Crusher')).toEqual({
      bendSlot0: 4,
      bendSlot1: 2,
      bendSlot2: 0,
      bendSlot3: 0,
      bendSlot4: 0,
      bendSlot5: 0,
    })
    expect(() => chain('Nonesuch')).toThrow(/no bend named/)
  })

  it('laneA writes a value a step and sets the length', () => {
    expect(laneA(0, 7, 12)).toEqual({
      modLaneA0: 0,
      modLaneA1: 7,
      modLaneA2: 12,
      modLaneALen: 3,
    })
    expect(() => laneA(...Array.from({ length: 17 }, () => 0))).toThrow(
      /16 steps/,
    )
  })

  it('wires patches by name', () => {
    const c = { ...DEFAULT_CONTROLS, ...wires(['LFO', 'comb pitch', 0.3]) }
    expect([c.mod0Src, c.mod0Dest, c.mod0Depth]).toEqual([1, 2, 0.3])
    expect(() => wires(['LFO', 'nonesuch', 1])).toThrow(/nonesuch/)
  })
})
