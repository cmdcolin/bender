import { CYCLE, STEPS } from '../drums.ts'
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

const tickNow = () => engine.meter.get().tick
const barNow = () => Math.floor(tickNow() / STEPS)

// Where the kit's counter sits between a reboot and the first step after it.
const OUT_OF_RESET = CYCLE - 1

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
  const follow =
    every === undefined
      ? once(name, bars, press)
      : repeat(bars, every, press, lift)
  const offMeter = engine.meter.subscribe(follow)
  const offKit = engine.drumsPlaying.subscribe(follow)
  const hold: Hold = {
    when:
      every === undefined
        ? barsFrom(barNow() + 1, bars)
        : `the last ${bars === 1 ? 'bar' : `${bars} bars`} of every ${every}, until release`,
    end() {
      offMeter()
      offKit()
      holds.delete(name)
      lift()
    },
  }
  holds.set(name, hold)
  if (every !== undefined) follow()
  return hold.when
}

const barsFrom = (from: number, bars: number) =>
  `bar ${from}${bars > 1 ? ` to ${from + bars - 1}` : ''}`

// Pushes on the next `bars` bars. A reboot, or a voice wired to clear the
// counter, starts the bars again: a hold still waiting takes that as its next
// bar, and one already pushing ends there, since the reboot throw would
// otherwise keep the counter from ever reaching the end of its own hold.
function once(name: string, bars: number, press: () => void) {
  let from = barNow() + 1
  let last = tickNow()
  let pushing = false
  const end = () => holds.get(name)?.end()
  return () => {
    const tick = tickNow()
    // A counter wired to run backwards goes down a step at a time.
    const restarted = tick < last - 1
    last = tick
    if (!kitCounting() || (pushing && (restarted || tick === OUT_OF_RESET))) {
      end()
      return
    }
    if (tick === OUT_OF_RESET) return
    if (restarted) {
      from = barNow()
      holds.get(name)!.when = barsFrom(from, bars)
    }
    if (barNow() >= from + bars) end()
    else if (barNow() >= from) {
      pushing = true
      press()
    }
  }
}

function repeat(
  bars: number,
  every: number,
  press: () => void,
  lift: () => void,
) {
  return () => {
    if (
      kitCounting() &&
      tickNow() !== OUT_OF_RESET &&
      barNow() % every >= every - bars
    )
      press()
    else lift()
  }
}
