import { Suspense, lazy, useEffect } from 'react'

import { useStoreValue } from './ControlsContext.ts'
import { midi, type MidiStatus } from './midi.ts'
import styles from './MidiPanel.module.css'
import { Tip } from './Tip.tsx'

const Wired = lazy(() =>
  import('./MidiWired.tsx').then(
    m => ({ default: m.Wired }),
    () => ({
      default: () => <p>The MIDI panel did not load. Reload the page.</p>,
    }),
  ),
)

// The button in the nameplate row for the wire. Everything it offers needs a
// controller plugged in, so it takes no room in the panel until asked for.
//
// The button carries the status, because a stranded knob is a knob gone inert,
// and a board whose knobs have gone quiet has to say why with the view shut.
export function MidiButton(props: { open: boolean; onToggle: () => void }) {
  const status = useStoreValue(midi.status)
  const stranded = Object.keys(useStoreValue(midi.pickups)).length
  const note = midiTabNote(status, stranded)

  return (
    <Tip
      text={
        status === 'ready'
          ? stranded > 0
            ? `${stranded} bound knob${stranded === 1 ? ' is' : 's are'} out of step with the board and doing nothing until you sweep each through its value. Press for the bindings, the pads and the wire`
            : 'the bindings you have made, the pads, and what the wire is carrying'
          : 'play the board from a MIDI controller: bind any control to a knob, the kit to a pad bank, the keys to a keybed'
      }
    >
      <button
        className={
          stranded > 0
            ? styles.tabWaiting
            : status === 'ready'
              ? styles.tabOn
              : status === 'idle' || status === 'unsupported'
                ? styles.tabIdle
                : styles.tab
        }
        aria-expanded={props.open}
        onClick={props.onToggle}
      >
        midi
        {note === null ? null : <span className={styles.tabNote}>{note}</span>}
      </button>
    </Tip>
  )
}

// The way in while the wire is off and the button is hidden. A browser with no
// Web MIDI gets neither.
export function MidiMenuItem(props: {
  className: string | undefined
  onPick: () => void
}) {
  const status = useStoreValue(midi.status)
  if (status !== 'idle') return null
  return (
    <button role="menuitem" className={props.className} onClick={props.onPick}>
      midi
    </button>
  )
}

// CROSS_REPO_SYNC(midi-tab-note)
function midiTabNote(status: MidiStatus, stranded: number): string | null {
  if (status === 'ready') return stranded > 0 ? `${stranded} waiting` : null
  if (status === 'unsupported') return 'n/a'
  if (status === 'denied') return 'refused'
  if (status === 'requesting') return 'asking…'
  return null
}
// CROSS_REPO_SYNC_END(midi-tab-note)

// The MIDI setup, in the board's place under the nameplate. The board's own ⚟
// are hidden while it is up, which is why it carries a control picker of its
// own. If anything is waiting on the wire, the first Escape cancels that; only
// the second closes the view.
export function MidiSheet(props: { onClose: () => void }) {
  const status = useStoreValue(midi.status)
  const { onClose } = props

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (midi.waiting()) {
          e.preventDefault()
          midi.arm(null)
        } else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <section aria-label="midi">
      <div className={styles.sheetHead}>
        <h2 className={styles.sheetTitle}>midi</h2>
        <button className={styles.btn} onClick={() => onClose()}>
          close
        </button>
      </div>
      {status === 'ready' ? (
        <Suspense fallback={null}>
          <Wired />
        </Suspense>
      ) : status === 'unsupported' ? (
        <div className={styles.hint}>
          this browser has no Web MIDI — try Chrome or Edge.
        </div>
      ) : (
        <div className={styles.row}>
          {/* Focus lands on the button that does the work, not on the close
              that comes first in the markup. */}
          <button
            className={styles.btn}
            autoFocus
            onClick={() => midi.enable()}
          >
            connect a controller
          </button>
          <span className={styles.hint}>
            {status === 'denied'
              ? 'the browser refused — allow MIDI for this site and try again'
              : 'the browser will ask once, then remember'}
          </span>
        </div>
      )}
    </section>
  )
}
