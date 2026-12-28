import { engine } from '../engine/engine.ts'
import { LAB_OPENS_ON } from '../site/paths.ts'
import { openStage } from '../ui/openStage.ts'
import { layBench } from '../ui/quiet.ts'
import { boardFrom, boardFromUrl, boardHash } from '../ui/share.ts'
import { view, viewOf } from '../ui/view.ts'
import { wildById } from './entries.ts'
import { LAB_BOARD } from './experiments.ts'
import {
  aimPad,
  labHash,
  movesFromHash,
  nothingYet,
  onPad,
  openEntry,
  resumeWild,
  settleHash,
} from './open.ts'
import { playMoves, stopAllLoops } from './padLoops.ts'

import type { Controls } from '../controls.ts'

// Going between the bench and the pad. Both show the one board, so neither way
// changes a board somebody has touched or is listening to.

/** To the pad, turned to something you can hear. A new tab gets the combination
    the site's own link to the lab opens. */
export function toPlay() {
  const first = nothingYet() ? wildById(LAB_OPENS_ON) : undefined
  aimPad(openStage.get())
  if (first) openEntry(first)
  history.replaceState(null, '', labHash(onPad().id))
  view.set('play')
}

/** To the bench, laid out for the board as it stands. A move goes on playing. */
export function toBench() {
  if (view.get() === 'bench') return
  const board = engine.controls.get()
  history.replaceState(null, '', `#${boardHash('', board)}`)
  layBench(board)
  view.set('bench')
}

const sameLook = (a: Controls, b: Controls) =>
  boardHash('', { ...a, outGain: 0 }) === boardHash('', { ...b, outGain: 0 })

function takeUp(hash: string) {
  const patch = boardFromUrl('', hash)
  const now = engine.controls.get()
  const board = patch && boardFrom(patch, now)
  if (board && !sameLook(board, now)) {
    engine.armStep()
    stopAllLoops()
    engine.patch(board)
    playMoves(movesFromHash(hash))
    resumeWild(hash)
  }
}

/** Follows an address somebody pasted or stepped back onto, from one view to
    the other. */
export function followHash() {
  const to = viewOf(location.hash)
  if (to === view.get()) return
  takeUp(location.hash)
  if (to === 'play') openEntry(settleHash())
  else layBench(engine.controls.get())
  view.set(to)
}

/** As the page loads on a pad's address: its board, or the stock board with a
    beat on the kit where it carries none, then its moves and the stage or the
    combination it names. */
export function landOnPad(hash: string) {
  const patch = boardFromUrl('', hash)
  engine.patch(
    patch ? boardFrom(patch, engine.controls.get()) : { ...LAB_BOARD },
  )
  playMoves(movesFromHash(hash))
  resumeWild(hash)
  openEntry(settleHash())
}
