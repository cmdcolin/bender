import { createStore } from '../listeners.ts'

// The app has two views of the one board: the bench, with every machine, and
// play, with one pad. The address says which, since play's names what is on the
// pad.

export type View = 'bench' | 'play'

const PAD_KEY = 'e'

export const viewOf = (hash: string): View =>
  new URLSearchParams(hash.replace(/^#/, '')).has(PAD_KEY) ? 'play' : 'bench'

export const view = createStore<View>(
  viewOf(typeof location === 'undefined' ? '' : location.hash),
)
