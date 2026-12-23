import { STEPS } from '../drums.ts'
import { engine } from '../engine/engine.ts'

import type { Controls } from '../controls.ts'

// Momentary pushes for window.bender. They ride the engine's held overlay, as
// the panel's throw keys do, so the board is left as written and no undo step is
// taken. The prefix keeps a key let go on the keyboard from ending one.
const PREFIX = 'agent:'

export type HoldSpan = number | { bars: number; every?: number }

export const MAX_HOLD_MS = 60000

interface Hold {
  when: string
  end: () => void
}

const holds = new Map<string, Hold>()

const barNow = () => Math.floor(engine.meter.get().tick / STEPS)

const kitCounting = () => engine.drumsPlaying.get() && engine.running.get()

function whole(name: string, n: number) {
  if (!(Number.isInteger(n) && n >= 1))
    throw new Error(`${name} is a whole number of bars, 1 or more; got ${n}`)
  return n
}

export function release(name?: string) {
  const named =
    name === undefined ? [...holds.keys()] : holds.has(name) ? [name] : []
  if (name !== undefined && named.length === 0)
    throw new Error(
      `nothing held as '${name}'; held: ${[...holds.keys()].join(', ') || 'nothing'}`,
    )
  for (const n of named) holds.get(n)!.end()
  return { released: named }
}

export const holding = () =>
  [...holds].map(([name, h]) => `${name} (${h.when})`)

/** The names pushing at this moment. */
export const heldNow = () =>
  [...engine.held.get().keys()]
    .filter(k => k.startsWith(PREFIX))
    .map(k => k.slice(PREFIX.length))

export function startHold(
  name: string,
  push: () => Partial<Controls>,
  span: HoldSpan = 1000,
) {
  const key = PREFIX + name
  const press = () => {
    if (!engine.held.get().has(key)) engine.holdThrow(key, push())
  }
  const lift = () => engine.letGoThrow(key)

  if (typeof span !== 'object') {
    const ms = Number(span)
    if (!(ms > 0))
      throw new Error(
        `hold takes milliseconds, as 500, or { bars: 1 } or { bars: 1, every: 8 }; got ${String(span)}`,
      )
    const length = Math.min(ms, MAX_HOLD_MS)
    holds.get(name)?.end()
    press()
    const timer = setTimeout(() => holds.get(name)?.end(), length)
    const when = `for ${length} ms from now`
    holds.set(name, {
      when,
      end() {
        clearTimeout(timer)
        holds.delete(name)
        lift()
      },
    })
    return when
  }

  const bars = whole('bars', span.bars)
  const every =
    span.every === undefined ? undefined : whole('every', span.every)
  if (every !== undefined && every <= bars)
    throw new Error(`every (${every}) must be more than bars (${bars})`)
  if (!kitCounting())
    throw new Error(
      'a hold in bars counts the kit’s bars, and the kit is not running: bender.play() first, or give milliseconds',
    )
  holds.get(name)?.end()
  const from = barNow() + 1
  const when =
    every === undefined
      ? `bar ${from}${bars > 1 ? ` to ${from + bars - 1}` : ''}`
      : `the last ${bars === 1 ? 'bar' : `${bars} bars`} of every ${every}, until release`
  const follow = () => {
    const bar = barNow()
    const counting = kitCounting()
    if (every === undefined && (!counting || bar >= from + bars))
      holds.get(name)?.end()
    else if (
      counting &&
      (every === undefined ? bar >= from : bar % every >= every - bars)
    )
      press()
    else lift()
  }
  const offMeter = engine.meter.subscribe(follow)
  const offKit = engine.drumsPlaying.subscribe(follow)
  holds.set(name, {
    when,
    end() {
      offMeter()
      offKit()
      holds.delete(name)
      lift()
    },
  })
  if (every !== undefined) follow()
  return when
}
