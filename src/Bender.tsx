import { engine } from './engine/engine.ts'
import { exposeLabApi, LAB_PREFACE } from './lab/labApi.ts'
import { resumeKept } from './lab/open.ts'
import { landOnPad } from './lab/visit.ts'
import { exposeBenderApi } from './ui/agentApi.ts'
import { App } from './ui/App.tsx'
import { followWalk } from './ui/cardStep.ts'
import { farBoard } from './ui/farBoard.ts'
import { benchForScene } from './ui/fitted.ts'
import { loadPhraseLock } from './ui/morph.ts'
import { stampLocal } from './ui/prefs.ts'
import { layBench } from './ui/quiet.ts'
import { keepRunState } from './ui/runState.ts'
import {
  boardFromLocation,
  isSceneHash,
  shelfFromHash,
  farFromHash,
} from './ui/share.ts'
import { STARTER_BOARD, startFresh } from './ui/starterBoard.ts'
import { view } from './ui/view.ts'
import './theme.css'

// A url that names a board sets the board up, and stops there. It used to press
// play as well, back when a link was only ever made by pressing share; the
// address bar now mirrors the board at all times, so that rule had come to mean
// every reload of your own session broke into the demo song.
const shared = boardFromLocation()
const onPad = view.get() === 'play'
if (onPad) landOnPad(window.location.hash)
else if (shared) engine.patch(shared)
// Before the first render, so a link opened and left alone reads as untouched.
farBoard.set(farFromHash(window.location.hash, engine.controls.get()))

const linkShelf = shelfFromHash(window.location.hash)
if (linkShelf) void engine.fillFromShelf(linkShelf)

// A scene's bench is newer than the one on the account, so signing in keeps it.
if (isSceneHash(window.location.hash)) {
  benchForScene(engine.controls.get())
  stampLocal(Date.now())
}

// What a reload does put back is what this tab was running, which the link
// never carried either way — see runState.
const returning = keepRunState()
if (!onPad) {
  if (returning) resumeKept()
  else if (shared) layBench(engine.controls.get())
  else startFresh()
}
followWalk()

loadPhraseLock()
exposeBenderApi(LAB_PREFACE, STARTER_BOARD)
exposeLabApi()

// A board somebody sent is one this tab has not seen: the overlay that says
// where to press goes up for that, and not for your own reload. The hash alone
// cannot tell them apart, because the address bar carries every board — turn
// one knob and reload, and the url is a link by every test but this one.
export default function Bender() {
  return <App openedFromLink={!!shared && !returning && !onPad} />
}
