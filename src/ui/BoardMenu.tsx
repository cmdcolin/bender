import { useState, type ReactNode } from 'react'

import { engine } from '../engine/engine.ts'
import { PHRASE_LOCKS } from '../engine/phraseClock.ts'
import styles from './BoardMenu.module.css'
import {
  DRIFT_HELP,
  HUNTS,
  MUTATE_HELP,
  mutateBoard,
  NAMED_ROLLS,
  startDrift,
  type Roll,
} from './boardRolls.ts'
import { useControlValue, useStoreValue } from './ControlsContext.ts'
import { farBoard } from './farBoard.ts'
import { Menu } from './Menu.tsx'
import { menuItem, menuSection } from './menuItems.ts'
import {
  MORPH_LABELS,
  MORPH_SECONDS,
  PHRASE_LOCK_LABELS,
  setPhraseLock,
  type MorphSeconds,
} from './morph.ts'
import { Tip } from './Tip.tsx'
import { useFlash } from './useFlash.ts'

const COPIED_MS = 1600

const SAVE_HELP =
  'Keeps the board on screen as a voice, under the name saved voices is offering. ctrl+S does the same. Saving again under that name overwrites that voice.'

const SAVE_SIGNED_OUT_HELP =
  'Keeps the board on screen under a name, on your account. Press it to read what an account is for; the board you are looking at is saved as soon as you sign in.'

const ARC_HELP =
  'Swing the board between the board you set and a wild twin of it, over bars. Turns Crazy up and opens its controls under Output; the top row then shows how far into the wild twin the board stands.'

const ARC_FAR_HELP =
  'Swing the board between the board you set and the one you picked for the arc to end on, over bars. Turns Crazy up and opens its controls under Output; the top row then shows how far along the board stands.'

const FAR_HELP =
  'Keeps the board you are on as the far end of the arc. Then set up or load the board to start from, and the arc travels between the two: at 64 bpm, 256 bars take sixteen minutes. The link and a saved voice carry both.'

const NO_FAR_HELP =
  'Forgets the board the arc travels to, so it heads for a wild twin again.'

export interface BoardMenuProps {
  seconds: MorphSeconds
  onSetMorph: (s: MorphSeconds) => void
  onLanded: (ok: boolean) => void
  signedIn: boolean
  onSave: () => void
  onCopyLink: () => Promise<boolean>
  onReset: () => void
  onArc: (from: HTMLElement) => void
  /** How many voices the account holds, or null while there is no list. */
  savedCount: number | null
  voices: ReactNode
}

type Page = 'board' | 'rolls' | 'voices'

// Everything about the board that a session reaches for once in a while. The
// two longer lists take the menu over, so it stays short and one press from
// the way back.
export function BoardMenu(
  props: BoardMenuProps & {
    anchor: HTMLElement | null
    onClose: () => void
  },
) {
  const [page, setPage] = useState<Page>('board')
  // The row to land on coming back from a list.
  const [from, setFrom] = useState<Page | null>(null)
  const back = () => {
    setFrom(page)
    setPage('board')
  }
  return (
    <Menu
      anchor={props.anchor}
      toggle={props.anchor}
      role="group"
      label="board"
      onClose={props.onClose}
    >
      <div className={styles.page}>
        {page === 'board' ? (
          <Front {...props} from={from} onPage={setPage} />
        ) : (
          <>
            <button
              className={menuItem(false)}
              autoFocus
              onClick={() => back()}
            >
              ‹ back
            </button>
            {page === 'rolls' ? <Rolls {...props} /> : props.voices}
          </>
        )}
      </div>
    </Menu>
  )
}

function Front(
  props: BoardMenuProps & {
    from: Page | null
    onPage: (page: Page) => void
    onClose: () => void
  },
) {
  const { shown: said, flash: say } = useFlash<'copied ✓' | 'failed ✕'>(
    COPIED_MS,
  )
  return (
    <>
      <Tip text="Copies a link to this board. Whoever opens it gets every knob as you have it now.">
        <button
          className={menuItem(false)}
          onClick={() =>
            void props
              .onCopyLink()
              .then(ok => say(ok ? 'copied ✓' : 'failed ✕'))
          }
        >
          {said ?? 'share'}
        </button>
      </Tip>
      <Tip text={props.signedIn ? SAVE_HELP : SAVE_SIGNED_OUT_HELP}>
        <button
          className={menuItem(false)}
          onClick={() => {
            props.onClose()
            props.onSave()
          }}
        >
          save
        </button>
      </Tip>
      {props.savedCount === null ? null : (
        <button
          className={`${menuItem(false)} ${styles.more}`}
          autoFocus={props.from === 'voices'}
          onClick={() => props.onPage('voices')}
        >
          <span>
            saved voices{props.savedCount > 0 ? ` ${props.savedCount}` : ''}
          </span>
          <span aria-hidden>▸</span>
        </button>
      )}
      <button
        className={`${menuItem(false)} ${styles.more}`}
        autoFocus={props.from === 'rolls'}
        onClick={() => props.onPage('rolls')}
      >
        <span>more ways to randomize</span>
        <span aria-hidden>▸</span>
      </button>
      <Tip text="Back to the board a new tab opens with, and every stage you added off the map. It lands in the walk, so undo brings back the controls you were on.">
        <button
          className={menuItem(false)}
          onClick={() => {
            props.onClose()
            props.onReset()
          }}
        >
          reset
        </button>
      </Tip>
      <MorphRow seconds={props.seconds} onSet={props.onSetMorph} />
      <LandRow />
    </>
  )
}

// A roll leaves the list open, so the same one can be pressed again while the
// board changes behind it. A hunt, a drift and the arc close the menu: each
// carries on by itself and reports somewhere else.
function Rolls(props: BoardMenuProps & { onClose: () => void }) {
  const drifting = useStoreValue(engine.drifting)
  const arcing = useControlValue('arcDepth') > 0
  const far = useStoreValue(farBoard) !== null
  const row = (roll: Roll, closes?: boolean) => (
    <Tip key={roll.name} text={roll.blurb}>
      <button
        className={menuItem(false)}
        onClick={() => {
          if (closes) props.onClose()
          roll.run(props.seconds, props.onLanded)
        }}
      >
        {roll.label}
      </button>
    </Tip>
  )
  return (
    <>
      <div className={menuSection}>a new board</div>
      {NAMED_ROLLS.map(r => row(r))}
      <Tip text={MUTATE_HELP}>
        <button
          className={menuItem(false)}
          onClick={e =>
            mutateBoard(
              e.shiftKey ? 0.3 : e.altKey ? 0.04 : 0.12,
              props.seconds,
            )
          }
        >
          mutate
        </button>
      </Tip>
      {HUNTS.map(r => row(r, true))}
      <div className={menuSection}>keeps moving</div>
      <Tip text={DRIFT_HELP}>
        <button
          className={menuItem(drifting)}
          disabled={drifting}
          onClick={() => {
            props.onClose()
            startDrift()
          }}
        >
          drift
        </button>
      </Tip>
      <Tip text={far ? ARC_FAR_HELP : ARC_HELP}>
        <button
          className={menuItem(arcing)}
          onClick={e => {
            // The row goes with the menu, so the caret flies from its button.
            props.onArc(e.currentTarget)
            props.onClose()
          }}
        >
          arc
        </button>
      </Tip>
      <Tip text={far ? NO_FAR_HELP : FAR_HELP}>
        <button
          className={menuItem(far)}
          onClick={() => farBoard.set(far ? null : engine.controls.get())}
        >
          {far ? 'forget where the arc ends' : 'arc ends here'}
        </button>
      </Tip>
    </>
  )
}

function MorphRow(props: {
  seconds: MorphSeconds
  onSet: (s: MorphSeconds) => void
}) {
  return (
    <Tip
      text={
        props.seconds > 0
          ? `Presets, randomize, mutate and reset travel to the new board over ${props.seconds}s instead of cutting to it.`
          : 'Presets, randomize, mutate and reset land in one frame. Pick a duration and they travel there instead — which is where the sounds between two presets live.'
      }
    >
      <label className={styles.setting}>
        morph
        <select
          className={styles.select}
          value={props.seconds}
          onChange={e => {
            const picked = MORPH_SECONDS.find(s => String(s) === e.target.value)
            if (picked !== undefined) props.onSet(picked)
          }}
        >
          {MORPH_SECONDS.map(s => (
            <option key={s} value={s}>
              {MORPH_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
    </Tip>
  )
}

function LandRow() {
  const bars = useStoreValue(engine.phraseLock)
  return (
    <Tip
      text={
        bars === 0
          ? 'Presets, randomize, mutate, reset, cuts, drift and the kit’s patterns set off at once. Pick a run of bars and, while the kit runs, they wait to land on its next downbeat.'
          : `While the kit runs, presets, randomize, mutate, reset, cuts, drift and the kit’s patterns wait to land on the next downbeat of ${bars === 1 ? 'a bar' : `${bars} bars`}; a morph sets off early so it arrives there.`
      }
    >
      <label className={styles.setting}>
        land
        <select
          className={styles.select}
          value={bars}
          onChange={e => {
            const picked = PHRASE_LOCKS.find(b => String(b) === e.target.value)
            if (picked !== undefined) setPhraseLock(picked)
          }}
        >
          {PHRASE_LOCKS.map(b => (
            <option key={b} value={b}>
              {PHRASE_LOCK_LABELS[b]}
            </option>
          ))}
        </select>
      </label>
    </Tip>
  )
}
