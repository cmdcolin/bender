import { engine } from '../engine/engine.ts'
import { useControlValue, useStoreValue } from './ControlsContext.ts'
import { jacksOn } from './micWiring.ts'

export interface Live {
  first: number
  second: number
}

export function useLive(): Live {
  const on = useStoreValue(engine.micOn)
  const first = Math.round(useControlValue('micPatch'))
  const second = Math.round(useControlValue('micPatch2')) - 1
  const level = useControlValue('micLevel')
  const live = on && level > 0
  return {
    first: live ? first : -1,
    second: live && second !== first ? second : -1,
  }
}

/** The mic's jacks on this stage that the open mic is soldered to. */
export function useMicOn(stage: string) {
  const jacks = jacksOn(stage)
  const live = useLive()
  return [live.first, live.second].filter(j => jacks.includes(j))
}
