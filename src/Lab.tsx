import { engine } from './engine/engine.ts'
import { LAB_BOARD } from './lab/experiments.ts'
import { exposeLabApi, LAB_PREFACE } from './lab/labApi.ts'
import { LabPage } from './lab/LabPage.tsx'
import { movesFromHash, openExperiment, settleHash } from './lab/open.ts'
import { playMoves } from './lab/padLoops.ts'
import { exposeBenderApi } from './ui/agentApi.ts'
import { boardFrom, boardFromLocation } from './ui/share.ts'
import './theme.css'

// The lab's root. It starts on the board its link carries, or on the stock
// board with a beat on the kit, rather than the app's: what a lab page does
// stays out of the board you left in the app. Then it brings in the stage the
// link names, and plays the moves it carries, before the address is rewritten
// so the rewrite keeps them.
const shared = boardFromLocation()
engine.patch(
  shared ? boardFrom(shared, engine.controls.get()) : { ...LAB_BOARD },
)
playMoves(movesFromHash(location.hash))
openExperiment(settleHash())
exposeBenderApi(LAB_PREFACE)
exposeLabApi()

export default function Lab() {
  return <LabPage />
}

if (import.meta.hot) import.meta.hot.dispose(() => engine.panic())
