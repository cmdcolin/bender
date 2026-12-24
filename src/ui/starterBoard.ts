import { DEFAULT_CONTROLS, isControlKey } from '../controls.ts'
import { randomPattern } from '../drum-moves.ts'
import { engine } from '../engine/engine.ts'
import { bench, hasStoredBench, setBench } from './bench.ts'
import { farBoard } from './farBoard.ts'
import { openUnasked } from './openStage.ts'
import { layBench } from './quiet.ts'
import { STARTER_BOARD } from './starterControls.ts'

const STARTER_STAGE = 'Plinky'

const STARTER_PEDALS = ['Ricochet', 'Boing'] as const

export { STARTER_BOARD }

/** Back to the board a new tab opens with. A morph leaves bypasses as they are,
    so the ones the starting board sets are forced, or its delay and reverb
    would come up sounding. */
export const resetBoard = (seconds: number) => {
  farBoard.set(null)
  engine.morphTo(
    { ...DEFAULT_CONTROLS, ...STARTER_BOARD },
    seconds,
    new Set(Object.keys(STARTER_BOARD).filter(isControlKey)),
    () => layBench({ ...DEFAULT_CONTROLS, ...STARTER_BOARD }),
  )
}

/** The board a new tab opens with, plus a beat rolled for that tab, so the
    first press of play is heard. Reset goes back to an empty grid. */
export function startFresh() {
  engine.patch({ ...STARTER_BOARD, ...randomPattern(Math.random) })
  if (!hasStoredBench())
    setBench({ ...bench.get(), pedals: [...STARTER_PEDALS] })
  openUnasked(STARTER_STAGE)
}
