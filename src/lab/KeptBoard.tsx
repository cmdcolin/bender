import { useStoreValue } from '../ui/ControlsContext.ts'
import { wildById } from './entries.ts'
import styles from './lab.module.css'
import { keptIsPlain, putBack, wildUp } from './open.ts'
import { loopStates, stopAllLoops } from './padLoops.ts'
import { roam, roaming } from './pages.ts'

// The one way back from a combination's board, in both views while it is up.
export function PutBack() {
  const up = useStoreValue(wildUp)
  if (!up) return null
  const plain = keptIsPlain(up)
  return (
    <button
      type="button"
      className={styles.verb}
      title={
        plain
          ? 'The board the pad starts on'
          : `The board and the moves you had before you opened ${wildById(up.id)?.name}`
      }
      onClick={putBack}
    >
      {plain ? 'Back to the plain board' : 'Put my board back'}
    </button>
  )
}

/** The moves playing round, but for the one whose own pad is on screen, which
    says so and stops it itself. */
export function Moves({ besides }: { besides?: string | undefined }) {
  const states = useStoreValue(loopStates)
  const playing = [...states].filter(
    ([id, m]) => m === 'playing' && id !== besides,
  ).length
  if (playing === 0) return null
  return (
    <span className={styles.count}>
      {playing === 1 ? '1 move playing' : `${playing} moves playing`}
      <button type="button" className={styles.verb} onClick={stopAllLoops}>
        Stop moves
      </button>
    </span>
  )
}

/** What the pad left on the board, as the bench says it. */
export function FromThePad() {
  const up = useStoreValue(wildUp)
  const moving = useStoreValue(loopStates).size > 0
  const turning = useStoreValue(roaming)
  if (!up && !moving) return null
  return (
    <div className={styles.fromPad} role="group" aria-label="from the pad">
      {up && <span>The board is {wildById(up.id)?.name}</span>}
      <PutBack />
      <Moves />
      {turning && (
        <button
          type="button"
          className={styles.verb}
          onClick={() => roam(false)}
        >
          Stop turning pages
        </button>
      )}
    </div>
  )
}
