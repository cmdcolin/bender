import { useEffect } from 'react'

import { Arc } from '../dsp/arc.ts'
import { engine } from '../engine/engine.ts'
import { packParams, PARAM_DEFS } from '../engine/params.ts'
import { arcPack } from './arcLink.ts'
import { SLIDER_BY_KEY, snapToStep } from './controls/index.ts'
import { isTyping } from './isTyping.ts'

import type { ControlKey, Controls } from '../controls.ts'

// Riding the board out by hand, toward its wild twin or the board picked as the
// arc's far end. It is the arc held still: Crazy is how far out, and the arc's
// hold shape keeps it there.

/** The arc shape that stays where Crazy puts it. */
export const HELD = 0
const SEEDS = 1000
/** Calm to wild on a held key. */
const RIDE_MS = 4000

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

// A ride goes on beside a morph rather than stopping it short.
const write = (patch: Partial<Controls>) =>
  engine.morphProgress.get() === null
    ? engine.patch(patch)
    : engine.carry(patch)

/** Stands the board `to` of the way out. An arc already moving keeps its shape
    and goes no further than this. */
export function rideTo(to: number) {
  const { arcDepth } = engine.controls.get()
  write({ arcDepth: clamp01(to), ...(arcDepth <= 0 && { arcShape: HELD }) })
}

const otherSeed = (seed: number) =>
  (Math.round(seed) + 1 + Math.floor(Math.random() * (SEEDS - 1))) % SEEDS

/** A different wild twin, from as far out as the board stands now. */
export function rerollWild() {
  engine.armStep()
  write({ arcSeed: otherSeed(engine.controls.get().arcSeed) })
}

/** The knobs as they sound `at` of the way out, worked out by the arc itself. */
export function boardAt(c: Controls, at: number): Partial<Controls> {
  const wild = arcPack(c)
  const arc = new Arc()
  arc.setWild(wild)
  const heard = arc.step(
    packParams({ ...c, arcDepth: at, arcShape: HELD, arcMoves: 0 }),
    1,
    1,
    0,
    0,
  )
  const out: Partial<Controls> = {}
  for (const i of wild.idx) {
    const key: ControlKey = PARAM_DEFS[i]![0]
    const def = SLIDER_BY_KEY.get(key)
    // Notes and patterns have no slider, and change over whole.
    out[key] = def ? snapToStep(def, heard[i]!) : heard[i]!
  }
  return out
}

/** Makes what is heard now the calm board, so the next ride sets off from it
    toward somewhere new. */
export function keepWild() {
  const c = engine.controls.get()
  const at =
    Math.round(c.arcShape) === HELD ? c.arcDepth : engine.meter.get().arc
  engine.armStep()
  engine.patch({
    ...boardAt(c, at),
    arcDepth: 0,
    arcSeed: otherSeed(c.arcSeed),
  })
}

const WAY: Record<string, 1 | -1> = { Equal: 1, Minus: -1 }

/** Hold = to ride out and - to ride back, or shift for all the way at once.
    Letting go stays there. */
export function useWildKeys() {
  useEffect(() => {
    let raf = 0
    let held = ''
    const stop = () => {
      cancelAnimationFrame(raf)
      held = ''
    }
    const down = (e: KeyboardEvent) => {
      const way = WAY[e.code]
      if (way === undefined || e.metaKey || e.ctrlKey || e.altKey) return
      if (isTyping(e.target)) return
      e.preventDefault()
      if (e.repeat) return
      stop()
      engine.armStep()
      if (e.shiftKey) {
        rideTo(way > 0 ? 1 : 0)
        return
      }
      held = e.code
      let last = performance.now()
      const tick = (now: number) => {
        const { arcDepth } = engine.controls.get()
        const to = clamp01(arcDepth + (way * (now - last)) / RIDE_MS)
        last = now
        if (to !== arcDepth) rideTo(to)
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === held) stop()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', stop)
    return () => {
      stop()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', stop)
    }
  }, [])
}
