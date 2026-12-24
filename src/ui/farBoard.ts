import { createStore } from '../listeners.ts'

import type { Controls } from '../controls.ts'

/** The board the arc travels to, in place of a wild twin, or null for the
    twin. It rides in the link beside the board, so a saved voice keeps it. */
export const farBoard = createStore<Controls | null>(null)
