import { createStore } from '../listeners.ts'

import type { NoteDest } from '../engine/messages.ts'

/** Where the letter keys go: one of the keybeds, or the bend keys. */
export type LetterDest = NoteDest | 'bends'

// There are several keybeds on the panel and one computer keyboard in front of
// it, so the letters are a wire that goes to one of them: the last one played
// with the pointer, or the one switched on in its ⋯ menu, and never one that is
// off the bench. A switch rather than a modifier held down: a hand that has to hold
// something to play the other synthesiser is a hand that is not playing this
// one. The bend keys are a fourth place the wire can go, for a hand that wants
// the letters throwing the board around rather than playing notes.
export const letterKeys = createStore<LetterDest>('toy')

/** Wires the letters to a bed a hand has just played, unless the bends have
    them. */
export function takeLetters(dest: NoteDest) {
  if (letterKeys.get() !== 'bends') letterKeys.set(dest)
}

/** Moves the letters off a bed that is not among those on the bench. */
export function keepLettersOn(beds: readonly NoteDest[]) {
  const at = letterKeys.get()
  if (at !== 'bends' && beds[0] !== undefined && !beds.includes(at))
    letterKeys.set(beds[0])
}
