import { createStore } from '../listeners.ts'
import { dragging } from './benchStores.ts'
import { useStoreSelect, useStoreValue } from './ControlsContext.ts'
import { read, write } from './persist.ts'

// The patch switch. On, every jack on the bench is drawn. Off, only those with
// a cable in, and all of them while a cable is in the hand.

const KEY = 'bender.patchJacks'

export const patchShown = createStore(read(KEY) === '1')

export function showPatch(on: boolean) {
  patchShown.set(on)
  write(KEY, on ? '1' : '0')
}

/** Whether there are jacks to plug into, cable or none. */
export function usePatching(): boolean {
  const all = useStoreValue(patchShown)
  const inHand = useStoreSelect(dragging, d => d !== null)
  return all || inHand
}
