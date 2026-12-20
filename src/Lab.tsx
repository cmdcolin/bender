import { engine } from './engine/engine.ts'
import { LAB_BOARD } from './lab/experiments.ts'
import { LabPage } from './lab/LabPage.tsx'
import { experimentFromHash, openExperiment } from './lab/open.ts'
import { exposeBenderApi } from './ui/agentApi.ts'
import './theme.css'

// The lab's root. It starts on the stock board rather than the app's, so what
// a lab page does stays out of the board you left in the app, puts a beat on
// the kit, and brings in the stage the link names.
engine.patch(LAB_BOARD)
openExperiment(experimentFromHash(location.hash))
exposeBenderApi()

export default function Lab() {
  return <LabPage />
}

if (import.meta.hot) import.meta.hot.dispose(() => engine.panic())
