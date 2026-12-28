import { useCallback, useState, useSyncExternalStore } from 'react'

import { STEPS } from '../drums.ts'
import { engine } from '../engine/engine.ts'
import styles from './App.module.css'
import { BoardMenu, type BoardMenuProps } from './BoardMenu.tsx'
import { BLIND } from './boardRolls.ts'
import { useControlValue, useStoreValue } from './ControlsContext.ts'
import { ShuffleMark } from './ShuffleMark.tsx'
import { Tip } from './Tip.tsx'
import row from './TopRow.module.css'
import { HELD } from './wildRide.ts'

import type { MorphSeconds } from './morph.ts'
import type { VoiceFlash } from './useSavedVoices.ts'

const ARC_HELP =
  'The board is swinging between the board you set and a wild twin of it, and this is how far into the twin it stands. Press for the arc’s controls under Output.'

// The row of actions on the board, in four columns: roll one, walk back and
// forth, the presets and the board menu. What is running or waiting on the
// board shows here with every menu shut.
export function TopRow(
  props: BoardMenuProps & {
    /** Beside a pad, which has boards of its own: only undo, redo and the board
        menu, and the way to stop a drift. */
    short: boolean
    drifting: boolean
    presetsShown: boolean
    onTogglePresets: () => void
    saveFlash: VoiceFlash['kind'] | undefined
  },
) {
  const { seconds, short } = props
  return (
    <div className={`${styles.bar} ${short ? row.short : row.row}`}>
      {(!short || props.drifting) && (
        <div className={styles.group}>
          <Randomize
            seconds={seconds}
            drifting={props.drifting}
            onLanded={props.onLanded}
          />
        </div>
      )}
      <History seconds={seconds} />
      {!short && (
        <div className={styles.group}>
          <Tip text="Named boards to jump to. Drag one sideways to stop part way there.">
            <button
              className={props.presetsShown ? row.shown : styles.btn}
              aria-pressed={props.presetsShown}
              onClick={() => props.onTogglePresets()}
            >
              presets
            </button>
          </Tip>
        </div>
      )}
      <div className={`${styles.group} ${styles.history}`}>
        <BoardCell {...props} />
      </div>
    </div>
  )
}

// While the board drifts, randomize is the button that stops it.
function Randomize(props: {
  seconds: MorphSeconds
  drifting: boolean
  onLanded: (ok: boolean) => void
}) {
  if (props.drifting)
    return (
      <Tip text="Stop drifting and keep the board wherever it has got to.">
        <button className={row.running} onClick={() => engine.stopDrift()}>
          stop drifting
        </button>
      </Tip>
    )
  return (
    <Tip text={BLIND.blurb}>
      <button
        className={styles.btn}
        onClick={() => BLIND.run(props.seconds, props.onLanded)}
      >
        <ShuffleMark />
        {BLIND.label}
      </button>
    </Tip>
  )
}

// In the title row while the board drifts: it is pressed while listening, and
// the row of actions has no column to spare.
export function DriftBack({ seconds }: { seconds: MorphSeconds }) {
  if (!useStoreValue(engine.drifting)) return null
  return (
    <Tip text="Stop drifting and go back to where it was ten seconds ago.">
      <button
        className={styles.btn}
        onClick={() => engine.driftBack(10, seconds)}
      >
        back 10s
      </button>
    </Tip>
  )
}

// Both buttons are always drawn, so no press reflows the row under the pointer.
function History({ seconds }: { seconds: MorphSeconds }) {
  const walk = useStoreValue(engine.history)
  return (
    <div className={styles.group}>
      <Tip text="Steps back through the boards you have been through (ctrl+z).">
        <button
          className={styles.btn}
          onClick={() => engine.undo(seconds)}
          disabled={!walk.past.length}
        >
          undo
        </button>
      </Tip>
      <Tip text="Steps forward again (ctrl+shift+z).">
        <button
          className={styles.btn}
          onClick={() => engine.redo(seconds)}
          disabled={!walk.future.length}
        >
          redo
        </button>
      </Tip>
    </div>
  )
}

// In the title row, only while the arc is running.
export function ArcReadout(props: { onPress: (from: HTMLElement) => void }) {
  const depth = useControlValue('arcDepth')
  const at = useSyncExternalStore(engine.meter.subscribe, () =>
    Math.round(engine.meter.get().arc * 100),
  )
  const held = Math.round(useControlValue('arcShape')) === HELD
  // Held still it is the fader's, which shows it.
  if (depth <= 0 || held) return null
  return (
    <Tip text={ARC_HELP}>
      <button
        className={row.running}
        onClick={e => props.onPress(e.currentTarget)}
      >
        <span className={row.digits}>arc {at}%</span>
      </button>
    </Tip>
  )
}

// The board menu's button. While a morph travels or a change waits for the
// downbeat, the way to stop it takes most of the cell and the menu keeps a
// caret beside it.
function BoardCell(
  props: BoardMenuProps & {
    drifting: boolean
    saveFlash: VoiceFlash['kind'] | undefined
  },
) {
  const [open, setOpen] = useState(false)
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const close = useCallback(() => setOpen(false), [])
  const progress = useSyncExternalStore(
    engine.morphProgress.subscribe,
    engine.morphProgress.get,
  )
  const waiting = useStoreValue(engine.waiting)
  // A drift's legs are morphs of their own, and `stop drifting` answers those.
  const travel = props.drifting ? null : progress
  const held = props.drifting ? null : waiting
  const busy = travel !== null || held !== null
  const flash = props.saveFlash
  return (
    <span className={styles.morphSlot}>
      <span className={row.cell}>
        {held !== null ? (
          <Waiting tick={held.tick} />
        ) : travel !== null ? (
          <Tip
            text={`Travelling over ${props.seconds}s. Press to stop here and keep the half-way board — grabbing a slider does the same.`}
          >
            <button className={row.flight} onClick={() => engine.stopMorph()}>
              <span
                className={row.fill}
                style={{ transform: `scaleX(${travel})` }}
              />
              <span className={row.over}>stop here</span>
            </button>
          </Tip>
        ) : null}
        <button
          ref={setButton}
          className={
            flash === 'failed'
              ? row.bad
              : flash === 'saved'
                ? row.running
                : styles.btn
          }
          aria-label={
            flash === 'saved'
              ? 'board, saved'
              : flash === 'failed'
                ? 'board, not saved'
                : 'board'
          }
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          {busy ? null : 'board '}
          {flash === 'saved' ? '✓' : flash === 'failed' ? '✕' : '▾'}
        </button>
      </span>
      {open && <BoardMenu {...props} anchor={button} onClose={close} />}
    </span>
  )
}

// A change held for the downbeat, counting down the bars to it.
function Waiting({ tick }: { tick: number }) {
  const bars = useSyncExternalStore(engine.meter.subscribe, () =>
    Math.max(Math.ceil((tick - engine.meter.get().tick) / STEPS), 1),
  )
  return (
    <Tip text="The change lands on the downbeat the lock is waiting for. Press to call it off and keep the board as it stands.">
      <button className={row.flight} onClick={() => engine.stopMorph()}>
        <span className={row.over}>
          {bars === 1 ? 'on the one' : `in ${bars} bars`}
        </span>
      </button>
    </Tip>
  )
}
