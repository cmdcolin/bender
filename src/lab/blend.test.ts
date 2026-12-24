import { describe, expect, it, test } from 'vitest'

import { CONTROL_KEYS, DEFAULT_CONTROLS, type Controls } from '../controls.ts'
import { parseRow } from '../drums.ts'
import { BENDS, BEND_SLOT_KEYS, bendAt } from '../ui/controls/index.ts'
import { planBlend } from './blend.ts'
import { EXPERIMENTS, isOn } from './experiments.ts'
import { WILDS } from './wild/index.ts'
import { chain, wildBoard, wires } from './wild/wild.ts'

const heard = (c: Controls) =>
  new Set(EXPERIMENTS.filter(e => isOn(e, c)).map(e => e.group))

const between = (a: Controls, b: Controls) => {
  const blend = planBlend(a, b, {
    playsA: heard(a),
    playsB: heard(b),
    moved: [],
  })
  return (t: number): Controls => ({ ...a, ...blend(a, b, t) })
}
const board = (c: Partial<Controls>): Controls => ({
  ...DEFAULT_CONTROLS,
  ...c,
})
const PLACES = Array.from({ length: 101 }, (_, i) => i / 100)

test('a pattern changes a step at a time, never to a step neither has', () => {
  const a = parseRow('x...x...x...x...').mask
  const b = parseRow('.xx..xx..xx..xx.').mask
  const at = between(board({ drumKick: a }), board({ drumKick: b }))
  const seen = new Set(PLACES.map(t => at(t).drumKick))
  expect(seen.size).toBeGreaterThan(8)
  for (const mask of seen) expect(mask & ~(a | b)).toBe(0)
})

test('a melody changes a note at a time', () => {
  const at = between(
    board({ tuneStep0: 1, tuneStep1: 1, tuneStep2: 1, tuneStep3: 1 }),
    board({ tuneStep0: 9, tuneStep1: 9, tuneStep2: 9, tuneStep3: 9 }),
  )
  const changed = (t: number) => {
    const c = at(t)
    return [c.tuneStep0, c.tuneStep1, c.tuneStep2, c.tuneStep3].filter(
      v => v === 9,
    ).length
  }
  expect(new Set(PLACES.map(changed)).size).toBeGreaterThan(3)
})

test('a stage only one board plays keeps its settings while it is heard', () => {
  const a = board({ monoLevel: 0.8, monoCutoff: 300 })
  const b = board({ monoCutoff: 9000 })
  const at = between(a, b)
  for (const c of PLACES.map(at))
    if (c.monoLevel > 0) expect(c.monoCutoff).toBe(300)
  expect(at(1).monoCutoff).toBe(9000)
})

test('a wire that moves is down as it moves', () => {
  const at = between(
    board(wires(['LFO', 'comb pitch', 0.8])),
    board(wires(['LFO', 'echo time', -0.6])),
  )
  const was = at(0).mod0Dest
  const i = PLACES.findIndex(t => at(t).mod0Dest !== was)
  expect(Math.abs(at(PLACES[i]!).mod0Depth)).toBeLessThan(0.05)
  expect(Math.abs(at(PLACES[i - 1]!).mod0Depth)).toBeLessThan(0.05)
})

test('a bend only one board has is silent as the chain changes', () => {
  const at = between(
    board({ ...chain('Comb'), combMix: 1 }),
    board({ ...chain('Codec'), codecMix: 1 }),
  )
  const slot = at(0).bendSlot0
  const i = PLACES.findIndex(t => at(t).bendSlot0 !== slot)
  expect(at(PLACES[i - 1]!).combMix).toBeLessThan(0.05)
  expect(at(PLACES[i]!).codecMix).toBeLessThan(0.05)
})

describe.each(
  WILDS.map((w, i) => [w, WILDS[(i + 1) % WILDS.length]!] as const),
)('$id to the next', (w, next) => {
  const a = wildBoard(w)
  const b = wildBoard(next)
  const at = between(a, b)

  it('is exactly each board at each end', () => {
    expect(at(0)).toEqual(a)
    expect(at(1)).toEqual(b)
  })

  it('never jumps a level, and moves nothing past either board', () => {
    let was = at(0)
    for (const t of PLACES.slice(1)) {
      const c = at(t)
      for (const e of EXPERIMENTS) {
        const most = Math.max(a[e.level], b[e.level])
        expect(Math.abs(c[e.level] - was[e.level])).toBeLessThanOrEqual(
          most * 0.05 + 1e-9,
        )
      }
      for (const k of CONTROL_KEYS) expect(Number.isFinite(c[k]), k).toBe(true)
      was = c
    }
  })

  it('changes the chain only around bends that are down or on both', () => {
    const names = (c: Controls) =>
      new Set(BEND_SLOT_KEYS.flatMap(k => bendAt(c[k])?.group ?? []))
    const both = names(b)
    const c = at(0.499)
    for (const bend of BENDS)
      if (names(a).has(bend.group) && !both.has(bend.group))
        expect(c[bend.mix], bend.group).toBeLessThan(0.02)
  })
})
