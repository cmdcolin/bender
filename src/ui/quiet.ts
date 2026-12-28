import { CONTROL_KEYS, DEFAULT_CONTROLS } from '../controls.ts'
import { PATTERN_KEYS } from '../drums.ts'
import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { MACHINES } from '../machines.ts'
import { isPedal, PEDALS, pedalNamed } from '../pedals.ts'
import { INSTRUMENTS, type Bench } from './bench.ts'
import { isBend, sounds, switchOn } from './bendChain.ts'
import { pedalWet } from './chain-map.ts'
import { BENDS } from './controls/bends.ts'
import { openStage, openUnasked } from './openStage.ts'
import { readSession, writeSession } from './persist.ts'
import { switchPedalOn } from './power.ts'
import { levelOf, muteOf } from './stageLevels.ts'
import { STARTER_BOARD } from './starterControls.ts'

import type { ControlKey, Controls } from '../controls.ts'

// Which faces the bench folds to a name because the board does not use them.
// Picking a whole board decides it: a face goes quiet as a preset or an undo
// silences it, and never as a hand runs its level down, which would take the
// slider away with it. The effects the board does use come up beside the ones
// you added, and leave with the board that brought them.

export interface Layout {
  /** The stages folded to a name. */
  quiet: readonly string[]
  /** The effects the board brought up. */
  lent: readonly string[]
}

const KEY = 'bender.quiet'
const OPEN: Layout = { quiet: [], lent: [] }
const EFFECTS: readonly string[] = [...PEDALS, ...BENDS].map(p => p.group)
const FACES = new Set<string>([...INSTRUMENTS, ...EFFECTS])
const WOKEN_LEVEL = 0.6

const names = (v: unknown) =>
  Array.isArray(v)
    ? v.filter((s): s is string => typeof s === 'string' && FACES.has(s))
    : []

export function parseLayout(raw: string | null): Layout {
  try {
    const v: unknown = JSON.parse(raw ?? 'null')
    return typeof v === 'object' && v !== null
      ? {
          quiet: names('quiet' in v ? v.quiet : undefined),
          lent: names('lent' in v ? v.lent : undefined),
        }
      : OPEN
  } catch {
    return OPEN
  }
}

export const layout = createStore<Layout>(parseLayout(readSession(KEY)))
layout.subscribe(() => writeSession(KEY, JSON.stringify(layout.get())))

/** Whether the board has the stage making or passing sound. */
export function sounding(c: Controls, stage: string): boolean {
  if (isPedal(stage))
    return pedalWet(c, stage) && c[pedalNamed(stage)!.mute] < 0.5
  if (isBend(stage)) return sounds(c, stage)
  const machine = MACHINES.find(m => m.name === stage)
  const mute = muteOf(stage)
  return (
    machine !== undefined &&
    machine.levels.some((key: ControlKey) => c[key] > 0) &&
    !(mute && c[mute] > 0.5)
  )
}

const STARTER: Controls = { ...DEFAULT_CONTROLS, ...STARTER_BOARD }
// Whatever beat the tab was dealt.
const BEAT = new Set<string>(PATTERN_KEYS)
/** Whether nothing has been changed since the tab opened, its beat aside. */
export const isStarter = (c: Controls) =>
  CONTROL_KEYS.every(k => BEAT.has(k) || c[k] === STARTER[k])

/** The bench for a whole board. The board a new tab opens with shows every
    face, its two bypassed pedals included. */
export const layoutFor = (c: Controls): Layout =>
  isStarter(c)
    ? OPEN
    : {
        quiet: [...FACES].filter(stage => !sounding(c, stage)),
        lent: EFFECTS.filter(stage => sounding(c, stage)),
      }

/** Lays the bench out for a whole board, and moves the settings panel off a
    stage the board leaves silent. */
export function layBench(c: Controls) {
  const next = layoutFor(c)
  layout.set(next)
  const open = openStage.get()
  if (open !== null && next.quiet.includes(open)) {
    const heard = INSTRUMENTS.find(s => sounding(c, s))
    if (heard) openUnasked(heard)
  }
}

/** Travels to a board somebody picked, and lays the bench out as it lands. */
export const pickBoard = (target: Controls, seconds: number) =>
  engine.morphTo(target, seconds, undefined, () => layBench(target))

/** The bench after a step of the walk: only the faces the step silenced or
    brought up change. */
export function layoutAfter(now: Layout, from: Controls, to: Controls): Layout {
  if (isStarter(to)) return OPEN
  const turned = [...FACES].filter(s => sounding(from, s) !== sounding(to, s))
  const up = turned.filter(s => sounding(to, s))
  const down = turned.filter(s => !up.includes(s))
  return {
    quiet: [...new Set([...now.quiet, ...down])].filter(s => !up.includes(s)),
    lent: [
      ...new Set([...now.lent, ...up.filter(s => EFFECTS.includes(s))]),
    ].filter(s => !down.includes(s)),
  }
}

/** Brings a face back for good, or until the next board lands. */
export function unfold(stages: readonly string[]) {
  const { quiet, lent } = layout.get()
  if (quiet.some(s => stages.includes(s)))
    layout.set({ quiet: quiet.filter(s => !stages.includes(s)), lent })
}

/** Puts away an effect the board brought up. */
export function giveBack(stage: string) {
  const { quiet, lent } = layout.get()
  if (lent.includes(stage))
    layout.set({ quiet, lent: lent.filter(s => s !== stage) })
}

/** The effect faces the bench shows, folded ones left out. */
export const effectsOut = (
  b: Pick<Bench, 'bends' | 'pedals'>,
  { quiet, lent }: Layout,
) =>
  [...new Set([...b.bends, ...b.pedals, ...lent])].filter(
    s => !quiet.includes(s),
  )

/** Opens a folded face and makes it heard. */
export function wake(stage: string) {
  unfold([stage])
  if (isPedal(stage)) switchPedalOn(stage)
  else if (isBend(stage)) switchOn(stage)
  else {
    const c = engine.controls.get()
    const level = levelOf(stage)
    const mute = muteOf(stage)
    engine.armStep()
    engine.patch({
      ...(level && c[level] === 0 && { [level]: WOKEN_LEVEL }),
      ...(mute && { [mute]: 0 }),
    })
  }
}
