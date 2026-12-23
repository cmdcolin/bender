import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { useStoreValue } from './ControlsContext.ts'
import { shownOn } from './fitted.ts'
import styles from './openStage.module.css'
import { readSession, writeSession } from './persist.ts'

const KEY = 'bender.openStage'

const saved = readSession(KEY)
export const openStage = createStore<string | null>(saved === '' ? null : saved)
openStage.subscribe(() => writeSession(KEY, openStage.get() ?? ''))

let unasked: string | null = null

/** Opens a stage nobody pressed, so the panel leaves its scroll alone. */
export function openUnasked(stage: string) {
  unasked = stage
  openStage.set(stage)
}

/** Whether the stage was opened by a press. */
export function wasAsked(stage: string) {
  const asked = unasked !== stage
  unasked = null
  return asked
}

export function forgetStaleStage() {
  const name = openStage.get()
  if (name && !shownOn(engine.controls.get()).has(name)) openStage.set(null)
}

export const useOpenFace = (stage: string): string =>
  useStoreValue(openStage) === stage ? (styles.open ?? '') : ''
