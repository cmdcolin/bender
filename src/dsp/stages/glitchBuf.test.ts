import { expect, test } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../../controls.ts'
import { packParams } from '../../engine/params.ts'
import { buildChain } from '../build.ts'
import { FAULT } from '../bus.ts'
import { BLOCK, type Ctx, type StereoBlock } from '../stage.ts'
import { mulberry32 } from '../util/rng.ts'
import { GLITCH_CLOCK, GlitchBuf } from './glitchBuf.ts'

const SR = 48000
const STEP = 6000

const at = (choice: string) => GLITCH_CLOCK.indexOf(choice)

interface Bench {
  sr?: number
  droop?: number
  input?: (at: number) => number
  freezeAt?: number
  /** The sample the chance comes up at, and 0 before it. */
  fireAt?: number
}

// A board's shared buses, taken off a chain by a source that only looks at them.
function busesAt(sr: number): Ctx {
  const chain = buildChain(sr)
  let seen: Ctx | undefined
  chain.sources = [
    {
      label: 'probe',
      process: (_io, _p, ctx) => {
        seen = ctx
      },
      panic: () => {},
    },
  ]
  const io = { l: new Float32Array(1), r: new Float32Array(1), n: 1 }
  chain.process(io, packParams(DEFAULT_CONTROLS))
  if (!seen) throw new Error('the probe never ran')
  return seen
}

// The stage on its own with a kit stepping every STEP samples. The input counts
// samples unless a test gives another, so the output says where it was read.
function play(
  controls: Partial<Controls>,
  seconds: number,
  { sr = SR, droop = 0, input = i => i + 1, freezeAt, fireAt = 0 }: Bench = {},
) {
  const stage = new GlitchBuf(sr)
  const ctx = busesAt(sr)
  ctx.droop.fill(droop)
  const board = {
    ...DEFAULT_CONTROLS,
    glitchMix: 1,
    glitchProb: 1,
    glitchRevProb: 0,
    ...controls,
  }
  const live = packParams(board)
  const calm = packParams({ ...board, glitchProb: 0 })
  const held = packParams({ ...board, glitchFreeze: 1 })
  const io: StereoBlock = {
    l: new Float32Array(BLOCK),
    r: new Float32Array(BLOCK),
    n: BLOCK,
  }
  const blocks = Math.ceil((seconds * sr) / BLOCK)
  const out = new Float32Array(blocks * BLOCK)
  for (let b = 0; b < blocks; b++) {
    ctx.trig.swap(BLOCK)
    ctx.trig.kitClocking(8)
    for (let i = 0; i < BLOCK; i++) {
      const n = b * BLOCK + i
      io.l[i] = input(n)
      io.r[i] = input(n)
      if (n % STEP === 0) ctx.trig.stepClocked(i, (n / STEP) % 64, STEP)
    }
    const frozen = freezeAt !== undefined && b * BLOCK >= freezeAt * sr
    const waiting = b * BLOCK + BLOCK <= fireAt
    stage.process(io, frozen ? held : waiting ? calm : live, ctx)
    out.set(io.l, b * BLOCK)
  }
  return out
}

// How many samples old each output sample is, on the counting input.
const ages = (out: Float32Array) => Array.from(out, (v, i) => i + 1 - v)

// Where the loop started again: a read that did not follow the one before it.
function laps(out: Float32Array, from: number, to: number) {
  const starts = [from]
  for (let i = from + 1; i < to; i++)
    if (out[i]! !== out[i - 1]! + 1) starts.push(i)
  return starts.map((s, k) => (starts[k + 1] ?? to) - s)
}

const noise = () => {
  const rng = mulberry32(9)
  const x = Array.from({ length: SR * 12 }, () => rng() - 0.5)
  return (i: number) => x[i % x.length]!
}

const oldest = (x: number[]) => x.reduce((a, v) => Math.max(a, v), 0)

const level = (x: Float32Array) =>
  Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length)

test('on the kit’s clock a stutter starts and ends on a step', () => {
  const out = play(
    { glitchClock: at('1 step'), glitchProb: 0.5, glitchRepeat: 3 },
    8,
  )
  const old = ages(out).map(a => a !== 0)
  const turns = old.flatMap((on, i) => (i > 0 && on !== old[i - 1] ? [i] : []))
  expect(turns.length).toBeGreaterThan(6)
  for (const t of turns) expect(t % STEP).toBe(0)
})

test('a third of a step cuts three slices to a step', () => {
  const look = { glitchClock: at('1/3 step'), glitchRepeat: 8 }
  const out = play(look, 1, { fireAt: STEP })
  expect(laps(out, STEP, STEP * 2)).toEqual([2000, 2000, 2000])
})

test('Ratchet halves each repeat into a buzz, and turned down opens out', () => {
  const look = { glitchClock: at('1 step'), glitchRepeat: 8 }
  const long = play({ ...look, glitchRatchet: 1 }, 1, { fireAt: STEP })
  const run = laps(long, STEP, STEP * 3)
  expect(run.slice(0, 5)).toEqual([6000, 3000, 1500, 750, 375])
  expect(run.at(-2)).toBe(120)
  const down = play({ ...look, glitchRatchet: -1 }, 1, { fireAt: STEP })
  expect(laps(down, STEP, STEP * 3).slice(0, 6)).toEqual([
    188, 375, 750, 1500, 3000, 6000,
  ])
})

test('a sled skip lands whole steps back, further than the last slice', () => {
  const out = play(
    { glitchClock: at('1 step'), glitchSled: 1, glitchRepeat: 4 },
    8,
  )
  const old = ages(out).slice(SR * 5)
  expect(old.every(a => a % STEP === 0)).toBe(true)
  expect(new Set(old).size).toBeGreaterThan(10)
  expect(oldest(old)).toBeGreaterThan(SR * 2)
})

test('a weak motor slows through the stutter, and half the rail gone stops it', () => {
  const look = {
    glitchClock: at('4 steps'),
    glitchRepeat: 1,
    glitchSpindle: 1,
  }
  const speedAt = (out: Float32Array, i: number) =>
    (out[i + 200]! - out[i]!) / 200
  const full = play(look, 1)
  expect(speedAt(full, STEP * 4 + 500)).toBeGreaterThan(0.9)
  expect(speedAt(full, STEP * 7)).toBeLessThan(0.45)
  const sagging = play(look, 1, { droop: 0.25 })
  expect(speedAt(sagging, STEP * 5)).toBeLessThan(0.7 * speedAt(full, STEP * 5))
  const flat = play(look, 1, { droop: 0.5 })
  expect(level(flat.subarray(STEP * 6, STEP * 7))).toBeLessThan(1)
})

test('Damage reaches more of the disc as it rises, and drops out at the top', () => {
  const input = noise()
  const hurt = (glitchDamage: number) => {
    const out = play({ glitchProb: 0, glitchDamage }, 8, { input })
    let bad = 0
    let silent = 0
    for (let i = 0; i < out.length; i++) {
      if (out[i] !== Math.fround(input(i))) bad++
      if (out[i] === 0) silent++
    }
    return { bad: bad / out.length, silent: silent / out.length }
  }
  const [low, mid, high] = [0.1, 0.4, 1].map(hurt)
  expect(low!.bad).toBeGreaterThan(0.01)
  expect(mid!.bad).toBeGreaterThan(2 * low!.bad)
  expect(high!.bad).toBeGreaterThan(1.4 * mid!.bad)
  expect(low!.silent).toBeLessThan(0.01)
  expect(high!.silent).toBeGreaterThan(0.08)
  expect(high!.silent).toBeLessThan(0.5)
})

// How alike the take is to itself a slice later: 1 for a loop.
const looped = (x: Float32Array, lag: number) => {
  let ac = 0
  let power = 0
  for (let i = lag; i < x.length; i++) {
    ac += x[i]! * x[i - lag]!
    power += x[i]! * x[i]!
  }
  return ac / power
}

test('a smeared freeze holds its level and never comes round', () => {
  const input = noise()
  const hold = (glitchSmear: number) =>
    play(
      { glitchProb: 0, glitchSliceMs: 100, glitchRepeat: 1, glitchSmear },
      9,
      { input, freezeAt: 3 },
    ).subarray(SR * 4)
  expect(looped(hold(0), 4800)).toBeGreaterThan(0.99)
  const bed = hold(1)
  expect(Math.abs(looped(bed, 4800))).toBeLessThan(0.2)
  for (let s = 0; s < 4; s++)
    expect(level(bed.subarray(s * SR, (s + 1) * SR))).toBeGreaterThan(0.15)
})

test('a board that loads frozen fills the RAM and then holds it', () => {
  const out = play({ glitchFreeze: 1, glitchSmear: 1 }, 5, { input: noise() })
  expect(level(out.subarray(SR * 3))).toBeGreaterThan(0.15)
})

test('a grounded address wire plays each stretch look', () => {
  const out = play(
    { glitchProb: 0, glitchAddrLine: 13, glitchAddrFault: FAULT.ground },
    2,
  )
  const old = ages(out)
  expect(new Set(old)).toEqual(new Set([0, 4096]))
})

test('an address wire at +V reads the far end of the RAM once it has filled', () => {
  const look = {
    glitchProb: 0,
    glitchAddrLine: 18,
    glitchAddrFault: FAULT.supply,
  }
  const out = play(look, 8)
  expect(level(out.subarray(0, SR))).toBe(0)
  expect(oldest(ages(out).slice(SR * 6))).toBe(2 ** 17)
})

test.each([44100, 48000, 96000])(
  'every fault at once stays finite and bounded at %i Hz',
  sr => {
    const rng = mulberry32(3)
    for (const glitchAddrFault of Object.values(FAULT)) {
      const out = play(
        {
          glitchClock: at('1/4 step'),
          glitchRepeat: 8,
          glitchRatchet: 0.6,
          glitchSled: 0.7,
          glitchDamage: 0.8,
          glitchSpindle: 1,
          glitchSmear: 0.6,
          glitchRevProb: 0.5,
          glitchPitch: 3,
          glitchAddrLine: 12,
          glitchAddrFault,
          glitchBusCut: 0.7,
        },
        2,
        { sr, droop: 0.2, input: () => rng() - 0.5 },
      )
      expect(out.every(v => Number.isFinite(v) && Math.abs(v) < 3)).toBe(true)
      expect(level(out)).toBeGreaterThan(0.02)
    }
  },
)
