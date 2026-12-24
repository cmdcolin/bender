import { engine } from '../engine/engine.ts'
import { bench } from './bench.ts'
import { farBoard } from './farBoard.ts'
import { added, shownOn } from './fitted.ts'
import { throttle } from './throttle.ts'
import { farPack, wildBoard } from './wild.ts'

import type { Controls } from '../controls.ts'
import type { WildPack } from '../dsp/arc.ts'

const same = (a: WildPack | null, b: WildPack | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.idx.length === b.idx.length &&
    a.idx.every((v, k) => v === b.idx[k]) &&
    a.to.every((v, k) => v === b.to[k]) &&
    a.start.every((v, k) => v === b.start[k]))

const ROLL_MS = 120

/** What the arc bends `c` toward: the board somebody picked, or a wild twin. */
export function arcPack(c: Controls): WildPack {
  const far = farBoard.get()
  return far ? farPack(c, far) : wildBoard(c, Math.round(c.arcSeed), shownOn(c))
}

/** Keeps the worklet's wild board rolled off the board as it stands, while the
    arc has any depth. A drag or a morph rerolls it at most every ROLL_MS. */
export function linkArc(): () => void {
  let sent: WildPack | null = null
  const update = () => {
    const c = engine.controls.get()
    const wild = c.arcDepth <= 0 ? null : arcPack(c)
    if (same(wild, sent)) return
    sent = wild
    engine.setWild(wild)
  }
  const roll = throttle(update, ROLL_MS)
  const soon = () => {
    if (engine.controls.get().arcDepth > 0) roll.call()
    else {
      roll.cancel()
      update()
    }
  }
  soon()
  const offs = [
    engine.controls.subscribe(soon),
    bench.subscribe(soon),
    added.subscribe(soon),
    farBoard.subscribe(soon),
  ]
  return () => {
    roll.cancel()
    for (const off of offs) off()
  }
}
