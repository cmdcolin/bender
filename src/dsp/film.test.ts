import { expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { packParams } from '../engine/params.ts'
import { buildBender } from './build.ts'
import { Deck } from './deck.ts'
import { BLOCK } from './stage.ts'

import type { FromWorklet, ToWorklet } from '../engine/messages.ts'
import type { FilmLoop } from './film.ts'

const SR = 48000
const QUIET = { ...DEFAULT_CONTROLS, chipLevel: 0, drumLevel: 0 }
const ramp = (n: number, sign: number) =>
  Float32Array.from({ length: n }, (_, i) => (sign * 0.3 * i) / n)
const loopOf = (n: number): FilmLoop => ({ l: ramp(n, 1), r: ramp(n, -1) })
const newIo = () => ({
  l: new Float32Array(BLOCK),
  r: new Float32Array(BLOCK),
  n: BLOCK,
})

// How many times the ramp climbs through the middle, which the output's
// coupling capacitor puts at zero.
function laps(x: Float32Array) {
  let low = false
  let n = 0
  for (const v of x) {
    if (v < -0.05) low = true
    else if (low && v > 0.05) {
      low = false
      n++
    }
  }
  return n
}

function second(over: Partial<typeof QUIET>, loop: FilmLoop) {
  const built = buildBender(SR, 7)
  const deck = new Deck(built.chain, SR)
  built.chain.film.thread(loop)
  const p = packParams({ ...QUIET, ...over })
  const io = newIo()
  const l = new Float32Array(Math.floor(SR / BLOCK) * BLOCK)
  const r = new Float32Array(l.length)
  for (let at = 0; at < l.length; at += BLOCK) {
    deck.process(io, p)
    l.set(io.l, at)
    r.set(io.r, at)
  }
  return { l, r }
}

test('each side of a loop plays on its own side', () => {
  const { l, r } = second({}, loopOf(480))
  expect(laps(l)).toBeGreaterThan(97)
  expect(laps(l)).toBeLessThan(101)
  const upside = l.map((v, i) => v + r[i]!)
  expect(Math.max(...upside.map(Math.abs))).toBeLessThan(0.01)
})

test('a loop slows down with the deck', () => {
  const { l } = second({ deckSpeed: 0.5 }, loopOf(480))
  expect(laps(l)).toBeGreaterThan(47)
  expect(laps(l)).toBeLessThan(51)
})

test('a new loop of the same length carries on from the same place', () => {
  const { film } = buildBender(SR, 7).chain
  const first = loopOf(300)
  expect(film.thread(first)).toBe(null)
  film.process(newIo())
  expect(film.thread(loopOf(300))).toBe(first)
  const io = newIo()
  film.process(io)
  expect(io.l[0]).toBeCloseTo((0.3 * BLOCK) / 300, 5)
})

test('a shorter loop and no loop at all both play', () => {
  const { film } = buildBender(SR, 7).chain
  film.thread(loopOf(300))
  film.process(newIo())
  film.process(newIo())
  film.thread(loopOf(10))
  const io = newIo()
  film.process(io)
  expect(io.l.every(v => Number.isFinite(v) && v < 0.3)).toBe(true)
  film.thread(null)
  const silent = newIo()
  film.process(silent)
  expect(silent.l.every(v => v === 0)).toBe(true)
})

// A loop a second long that climbs once, run for `blocks` of nothing else.
const turntable = () => {
  const { film } = buildBender(SR, 7).chain
  film.thread(loopOf(SR))
  const run = (blocks: number, each: (block: number) => void = () => {}) => {
    const l = new Float32Array(blocks * BLOCK)
    for (let b = 0; b < blocks; b++) {
      each(b)
      const io = newIo()
      film.process(io)
      l.set(io.l, b * BLOCK)
    }
    return l
  }
  return { film, run }
}
// The place on the ramp that a level is read from, in samples.
const placeOf = (level: number) => (level / 0.3) * SR

test('the motor turns a loop at any speed either way, and back to its own', () => {
  const { film, run } = turntable()
  run(10)
  expect(film.travel).toBe(10 * BLOCK)
  film.turn(2)
  run(200)
  const at = film.travel
  const fast = run(20)
  expect(film.travel - at).toBeCloseTo(2 * 20 * BLOCK, 0)
  expect(placeOf(fast[100]! - fast[0]!)).toBeCloseTo(200, 0)
  film.turn(-1)
  const back = run(300).slice(-100)
  expect(placeOf(back[99]! - back[0]!)).toBeCloseTo(-99, 0)
  film.turn(1)
  run(600)
  const from = film.travel
  expect(from % 1).toBeCloseTo(0, 6)
  const io = newIo()
  film.process(io)
  expect(film.travel).toBe(from + BLOCK)
  expect(placeOf(io.l[0]!)).toBeCloseTo(((from % SR) + SR) % SR, 0)
})

test('a hand drags a loop to where it goes, and lets the motor have it back', () => {
  const { film, run } = turntable()
  run(100)
  const grabbed = film.travel
  film.hand(0)
  run(100)
  // It slides a little before the hand has stopped it, and is pulled back.
  expect(film.travel).toBeCloseTo(grabbed, -1)
  film.hand(-6000)
  run(200)
  expect(film.travel).toBeCloseTo(grabbed - 6000, -1)
  // Nothing is heard of a record that is held still.
  expect(Math.max(...run(5).map(Math.abs))).toBeLessThan(1e-3)
  film.hand(null)
  run(600)
  const from = film.travel
  run(1)
  expect(film.travel).toBe(from + BLOCK)
})

test('a hand heard of in steps drags the loop at an even pace', () => {
  const { film, run } = turntable()
  run(100)
  const speeds: number[] = []
  let was = film.travel
  // Two samples a sample, told every sixth block.
  run(150, b => {
    if (b % 6 === 0) film.hand(b * BLOCK * 2)
    speeds.push((film.travel - was) / BLOCK)
    was = film.travel
  })
  const settled = speeds.slice(60)
  expect(Math.min(...settled)).toBeGreaterThan(1.9)
  expect(Math.max(...settled)).toBeLessThan(2.1)
})

test('a drag makes no click', () => {
  const { film, run } = turntable()
  const out = run(300, b => {
    if (b > 50) film.hand(b < 200 ? 3000 * Math.sin(b / 12) : null)
  })
  const steps = out.map((v, i) => Math.abs(v - (out[i - 1] ?? v)))
  // The drag stays clear of the join, where the ramp drops back to nothing.
  expect(Math.max(...steps)).toBeLessThan(5e-4)
})

test('a loop that is off its own speed is not recorded over', () => {
  const built = buildBender(SR, 7)
  const loop = loopOf(4800)
  built.chain.film.thread(loop, true)
  built.chain.film.hand(0)
  const p = packParams(QUIET)
  const io = newIo()
  for (let b = 0; b < 100; b++) built.chain.process(io, p)
  expect(loop.l).toEqual(loopOf(4800).l)
})

test('taking the loop off lets go of it', () => {
  const { film, run } = turntable()
  film.turn(-1)
  film.hand(400)
  run(50)
  film.thread(null)
  film.thread(loopOf(SR))
  run(4)
  expect(film.travel).toBe(4 * BLOCK)
})

test('a loop plays on through a panic', () => {
  const { chain } = buildBender(SR, 7)
  chain.film.thread(loopOf(300))
  chain.panic()
  const io = newIo()
  chain.process(io, packParams(QUIET))
  expect(io.l.some(v => v !== 0)).toBe(true)
})

test('the worklet gives a loop back once another is on, and posts what it plays', async () => {
  const posted: { msg: FromWorklet; transfer: unknown[] }[] = []
  const port = {
    onmessage: null as ((e: { data: ToWorklet }) => void) | null,
    postMessage: (msg: FromWorklet, transfer: unknown[] = []) =>
      posted.push({ msg, transfer }),
  }
  const registered: (new () => AudioWorkletProcessor)[] = []
  vi.stubGlobal('sampleRate', SR)
  vi.stubGlobal('currentTime', 0)
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      port = port
    },
  )
  vi.stubGlobal(
    'registerProcessor',
    (_name: string, ctor: new () => AudioWorkletProcessor) =>
      registered.push(ctor),
  )
  await import('./worklet.ts')
  const processor = new registered[0]!()
  const send = (data: ToWorklet) => port.onmessage?.({ data })
  const play = (blocks: number) => {
    for (let b = 0; b < blocks; b++) {
      const { l, r } = newIo()
      processor.process([], [[l, r]], {})
    }
  }
  const of = (kind: FromWorklet['kind']) =>
    posted.filter(({ msg }) => msg.kind === kind)

  const first = loopOf(300)
  send({ kind: 'film', loop: first, print: false })
  expect(of('filmBack')).toEqual([])
  send({ kind: 'film', loop: loopOf(300), print: false })
  expect(of('filmBack')).toEqual([
    {
      msg: { kind: 'filmBack', loop: first },
      transfer: [first.l.buffer, first.r.buffer],
    },
  ])

  play(16)
  expect(of('heard')).toHaveLength(0)
  send({ kind: 'listen', on: true })
  play(16)
  expect(of('heard')).toHaveLength(2)
  const travels = of('heard').map(({ msg }) =>
    msg.kind === 'heard' ? msg.travel : null,
  )
  // The port here hands over the worklet's own array, with the last slab in it.
  expect([...travels[1]!]).toEqual(
    Array.from({ length: 9 }, (_, i) => (24 + i) * BLOCK),
  )
  send({ kind: 'listen', on: false })
  play(16)
  expect(of('heard')).toHaveLength(2)
  vi.unstubAllGlobals()
})

// A loop after `n` samples through a quiet board.
function printed(n: number, printing: boolean, over: Partial<typeof QUIET>) {
  const built = buildBender(SR, 7)
  const loop = loopOf(4800)
  built.chain.film.thread(loop, printing)
  const p = packParams({ ...QUIET, ...over })
  const io = newIo()
  for (let at = 0; at < n; at += BLOCK) built.chain.process(io, p)
  return loop
}
const swing = (x: Float32Array) => Math.max(...x) - Math.min(...x)

test('a loop is left alone until it prints', () => {
  expect(printed(48000, false, {}).l).toEqual(loopOf(4800).l)
})

test('a printed loop goes through the board once more each lap, on its own sides', () => {
  const gain = { outGain: -6 }
  const once = printed(4800, true, gain)
  const thrice = printed(3 * 4800, true, gain)
  expect(swing(thrice.l)).toBeLessThan(swing(once.l) * 0.5)
  expect(once.l[2400]! * once.r[2400]!).toBeLessThanOrEqual(0)
  expect(swing(once.l.map((v, i) => v + once.r[i]!))).toBeLessThan(0.02)
})

test('Spool’s Hiss goes down on a printed loop', () => {
  const quiet = printed(4800, true, {})
  const hissy = printed(4800, true, { loopHiss: 1 })
  const rough = (x: Float32Array) =>
    x.reduce((sum, v, i) => sum + Math.abs(v - (x[i - 1] ?? v)), 0)
  expect(rough(hissy.l)).toBeGreaterThan(5 * rough(quiet.l))
})
