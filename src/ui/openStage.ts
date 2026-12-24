import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { pressIsClick } from './cableDrag.ts'
import { useStoreValue } from './ControlsContext.ts'
import { add, shownOn } from './fitted.ts'
import styles from './openStage.module.css'
import { readSession, writeSession } from './persist.ts'

import type { MouseEvent } from 'react'

const KEY = 'bender.openStage'

const saved = readSession(KEY)
export const openStage = createStore<string | null>(saved === '' ? null : saved)
openStage.subscribe(() => writeSession(KEY, openStage.get() ?? ''))

// A stage the tab comes back to was opened before, not by a press now.
let unasked: string | null = openStage.get()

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

// What a press on a face keeps for itself.
const CONTROLS =
  'a, button, canvas, input, label, select, summary, textarea, [data-control], [data-jack], [popover], [role="button"], [role="slider"], [tabindex]'

const onControl = (e: MouseEvent) => {
  const hit = e.target instanceof Element ? e.target.closest(CONTROLS) : null
  return !!hit && hit !== e.currentTarget && e.currentTarget.contains(hit)
}

// A drag from a key to the case fires a click on the case, so where the press
// began counts too.
let beganOnControl = false

/** The props for a machine's case on the bench: a click on its own background
    opens its stage. */
export const faceProps = (stage: string | undefined) => ({
  'data-face-root': stage ?? '',
  onPointerDownCapture: (e: MouseEvent) => {
    beganOnControl = onControl(e)
  },
  onClick: (e: MouseEvent) => {
    const began = beganOnControl
    beganOnControl = false
    if (stage === undefined || began || onControl(e) || !pressIsClick()) return
    add([stage])
    openStage.set(stage)
  },
})
