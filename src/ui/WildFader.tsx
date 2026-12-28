import { useState, useSyncExternalStore, type CSSProperties } from 'react'

import { engine } from '../engine/engine.ts'
import { useControlValue, useStoreValue } from './ControlsContext.ts'
import { farBoard } from './farBoard.ts'
import { ShuffleMark } from './ShuffleMark.tsx'
import { Tip } from './Tip.tsx'
import { useTouchHold } from './touchHold.ts'
import styles from './WildFader.module.css'
import { HELD, keepWild, rerollWild, rideTo, useWildKeys } from './wildRide.ts'

const TRAVEL = 1000

const cssVars = (vars: Record<`--${string}`, string>): CSSProperties => vars

/** The board from calm to wild under one hand, in either view. `folds` puts it
    away while the board is calm; its keys still ride, and bring it back. */
export function WildFader({ folds = false }: { folds?: boolean }) {
  const depth = useControlValue('arcDepth')
  const held = Math.round(useControlValue('arcShape')) === HELD
  const arc = useSyncExternalStore(
    engine.meter.subscribe,
    () => Math.round(engine.meter.get().arc * 100) / 100,
  )
  const hold = useTouchHold(rideTo)
  useWildKeys()
  const calm = depth <= 0
  const picked = useStoreValue(farBoard) !== null
  // A drag or an arrow key down to calm can still come back up.
  const [inHand, setInHand] = useState(false)
  if (folds && calm && !inHand) return null
  return (
    <div className={styles.wild} role="group" aria-label="calm to wild">
      <span className={styles.end}>calm</span>
      <Tip
        text={`${picked ? 'Rides between this board and the one you picked with arc ends here.' : 'Rides the board out toward a wild twin of itself: about half its knobs driven toward an end, each setting off at its own point. To ride to a board of your own, pick arc ends here in the board menu.'} The board you set stays put, so calm is always the way back. Hold = to ride out and - to ride back, with shift for all the way.`}
      >
        <input
          type="range"
          className={styles.fader}
          aria-label="calm to wild"
          aria-valuetext={`${Math.round(depth * 100)}% wild`}
          aria-keyshortcuts="= -"
          min={0}
          max={TRAVEL}
          value={Math.round(depth * TRAVEL)}
          style={cssVars({
            '--lo': '0%',
            '--hi': `${(held ? depth : arc) * 100}%`,
            '--def': '0%',
          })}
          onFocus={() => setInHand(true)}
          onBlur={() => setInHand(false)}
          onPointerDown={e => {
            setInHand(true)
            hold.down(e)
            engine.armStep()
          }}
          onPointerMove={hold.move}
          onPointerUp={e => {
            hold.up()
            setInHand(false)
            e.currentTarget.blur()
          }}
          onPointerCancel={() => {
            hold.cancel()
            setInHand(false)
          }}
          onKeyDown={e => {
            if (!e.repeat) engine.armStep()
          }}
          onChange={e => hold.change(Number(e.target.value) / TRAVEL)}
        />
      </Tip>
      <span className={styles.end}>wild</span>
      <Tip
        text={
          picked
            ? 'The ride ends on the board you picked, so there is no twin to roll.'
            : 'Another wild twin to ride toward.'
        }
      >
        <button
          className={styles.icon}
          aria-label="another wild twin"
          disabled={calm || picked}
          onClick={rerollWild}
        >
          <ShuffleMark />
        </button>
      </Tip>
      <Tip text="Keeps the board as it sounds now, and starts again from calm.">
        <button className={styles.keep} disabled={calm} onClick={keepWild}>
          keep
        </button>
      </Tip>
    </div>
  )
}
