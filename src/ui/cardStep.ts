import { engine } from '../engine/engine.ts'
import { bench, setBench, type Bench } from './bench.ts'
import { added } from './fitted.ts'
import { layout, layoutAfter, type Layout } from './quiet.ts'

import type { Controls } from '../controls.ts'

// Undo walks boards, and which faces are out is not on the board. A step that
// adds a face or puts one away keeps the bench beside its board, and the walk
// puts both back.
interface Laid {
  bench: Bench
  layout: Layout
  added: ReadonlySet<string>
}

const laidWith = new WeakMap<Controls, Laid>()

const laid = (): Laid => ({
  bench: bench.get(),
  layout: layout.get(),
  added: added.get(),
})

/** Adds or puts away a face as one step of the walk, with whatever `change`
    does to the board. */
export function cardStep(change: () => void) {
  const was = laid()
  laidWith.set(engine.stepWith(change), was)
}

/** Keeps the bench in step with undo and redo. */
export const followWalk = () =>
  engine.stepped.subscribe(() => {
    const step = engine.stepped.get()
    if (!step) return
    const back = laidWith.get(step.to)
    if (!back) {
      layout.set(layoutAfter(layout.get(), step.from, step.to))
      return
    }
    laidWith.set(step.left, laid())
    // A drum grid or a roll opened since is no part of the step.
    const { grid, roll } = bench.get()
    setBench({ ...back.bench, grid, roll })
    layout.set(back.layout)
    added.set(back.added)
  })
