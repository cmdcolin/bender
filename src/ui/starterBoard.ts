import { DEFAULT_CONTROLS, isControlKey } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { bench, hasStoredBench, setBench } from './bench.ts'
import { openStage } from './openStage.ts'

import type { Controls } from '../controls.ts'

const STARTER_STAGE = 'Plinky'

const STARTER_PEDALS = ['Ricochet', 'Boing'] as const

/** What a new tab has off stock, which is also where reset goes back to. */
export const STARTER_BOARD: Partial<Controls> = {
  fmLevel: 0.6,
  pcmLevel: 0.6,
  monoLevel: 0.6,
  echoLevel: 0.5,
  echoMute: 1,
  revMix: 0.5,
  revMute: 1,
}

/** Back to the board a new tab opens with. A morph leaves bypasses as they are,
    so the ones the starting board sets are forced, or its delay and reverb
    would come up sounding. */
export const resetBoard = (seconds: number) =>
  engine.morphTo(
    { ...DEFAULT_CONTROLS, ...STARTER_BOARD },
    seconds,
    new Set(Object.keys(STARTER_BOARD).filter(isControlKey)),
  )

export function startFresh() {
  engine.patch(STARTER_BOARD)
  if (!hasStoredBench())
    setBench({ ...bench.get(), pedals: [...STARTER_PEDALS] })
  openStage.set(STARTER_STAGE)
}
