import { DEFAULT_CONTROLS, isControlKey } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { bench, hasStoredBench, setBench } from './bench.ts'
import { openStage } from './openStage.ts'
import { layBench } from './quiet.ts'
import { STARTER_BOARD } from './starterControls.ts'

const STARTER_STAGE = 'Plinky'

const STARTER_PEDALS = ['Ricochet', 'Boing'] as const

export { STARTER_BOARD }

/** Back to the board a new tab opens with. A morph leaves bypasses as they are,
    so the ones the starting board sets are forced, or its delay and reverb
    would come up sounding. */
export const resetBoard = (seconds: number) =>
  engine.morphTo(
    { ...DEFAULT_CONTROLS, ...STARTER_BOARD },
    seconds,
    new Set(Object.keys(STARTER_BOARD).filter(isControlKey)),
    () => layBench({ ...DEFAULT_CONTROLS, ...STARTER_BOARD }),
  )

export function startFresh() {
  engine.patch(STARTER_BOARD)
  if (!hasStoredBench())
    setBench({ ...bench.get(), pedals: [...STARTER_PEDALS] })
  openStage.set(STARTER_STAGE)
}
