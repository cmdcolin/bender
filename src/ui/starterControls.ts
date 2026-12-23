import type { Controls } from '../controls.ts'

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
