import { useState } from 'react'

import { engine } from '../engine/engine.ts'
import { sliderFor } from './controls/index.ts'
import { useBoardValue, useControlValue } from './ControlsContext.ts'

import type { ControlKey } from '../controls.ts'

// A Level dragged this close to zero on its way down is no Level to come back to.
const AUDIBLE_LEVEL = 0.05

export function useMute(control: ControlKey, level?: ControlKey) {
  const switched = useControlValue(control) > 0.5
  const levelAt = useBoardValue(c => (level ? c[level] : 1))
  const [lastUp, setLastUp] = useState(
    levelAt > AUDIBLE_LEVEL
      ? levelAt
      : ((level ? sliderFor(level).normal?.[1] : undefined) ?? 1),
  )
  if (levelAt > AUDIBLE_LEVEL && levelAt !== lastUp) setLastUp(levelAt)
  const atZero = levelAt <= 0
  const muted = switched || atZero
  const flip = () => {
    engine.armStep()
    if (!muted) engine.set(control, 1)
    else {
      if (switched) engine.set(control, 0)
      if (atZero && level) engine.set(level, lastUp)
    }
  }
  return { muted, atZero, flip }
}
