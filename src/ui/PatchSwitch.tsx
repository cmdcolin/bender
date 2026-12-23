import { useStoreValue } from './ControlsContext.ts'
import { patchShown, showPatch } from './patchShown.ts'
import styles from './PatchSwitch.module.css'
import { Tip } from './Tip.tsx'

/** The bench bar's switch for every jack on the bench. */
export function PatchSwitch() {
  const on = useStoreValue(patchShown)
  return (
    <Tip
      text={
        on
          ? 'Hide the jacks with no cable in them.'
          : 'Show every jack on the bench, to patch a new cable.'
      }
    >
      <button
        className={on ? styles.switchOn : styles.switch}
        aria-pressed={on}
        onClick={() => showPatch(!on)}
      >
        patch
      </button>
    </Tip>
  )
}
