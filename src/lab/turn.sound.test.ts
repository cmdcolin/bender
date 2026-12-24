import { expect, it } from 'vitest'

import { planBlend } from './blend.ts'
import { EXPERIMENTS, isOn } from './experiments.ts'
import { WILDS } from './wild/index.ts'
import { levelDb, play } from './wild/listen.ts'
import { wildBoard } from './wild/wild.ts'

import type { Controls } from '../controls.ts'

// A page can be left halfway, so halfway has to be something to hear: the two
// boards' loops running together, rendered offline, neither silent nor stuck
// on the limiter.
const SECONDS = 3
const QUIETEST_DB = -42
const MOST_PINNED = 0.8

const heard = (c: Controls) =>
  new Set(EXPERIMENTS.filter(e => isOn(e, c)).map(e => e.group))

it.each(WILDS.map((w, i) => [w.id, WILDS[(i + 1) % WILDS.length]!.id, i]))(
  'halfway from %s to %s is heard and not pinned',
  (_from, _to, i) => {
    const a = wildBoard(WILDS[Number(i)]!)
    const b = wildBoard(WILDS[(Number(i) + 1) % WILDS.length]!)
    const blend = planBlend(a, b, {
      playsA: heard(a),
      playsB: heard(b),
      moved: [],
    })
    const { out, pinned } = play({ ...a, ...blend(a, b, 0.5) }, SECONDS)
    expect(out.every(Number.isFinite)).toBe(true)
    expect(levelDb(out)).toBeGreaterThan(QUIETEST_DB)
    expect(pinned).toBeLessThan(MOST_PINNED)
  },
)
