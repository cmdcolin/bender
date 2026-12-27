import { expect, test } from 'vitest'

import { MACHINES } from '../../machines.ts'
import { renderStereo, rms, SR } from '../testRender.ts'

import type { Controls } from '../../controls.ts'
import type { BuiltChain } from '../build.ts'

const SECS = 3
const run = (b: BuiltChain) => b.runTransport(true, true)
const take = (over: Partial<Controls>, secs = SECS) =>
  renderStereo({ bendSlot0: 12, ...over }, secs, run)
const KIT = { chipLevel: 0, drumLevel: 0.7 }
const BOARD = { chipLevel: 0.6, drumLevel: 0.7 }

/** How far a take matches itself one line later, from -1 to 1. */
function pitched(x: Float32Array, hz: number) {
  const lag = Math.round(SR / hz)
  let same = 0
  let all = 0
  for (let i = SR; i < x.length; i++) {
    same += x[i]! * x[i - lag]!
    all += x[i]! * x[i]!
  }
  return same / all
}

const HELD = { tvMix: 1, tvHold: 1, tvSync: 1 }

test('the drums come out as a note at the line rate', () => {
  for (const tvLine of [110, 220]) {
    const dry = pitched(take(KIT).l, tvLine)
    const held = pitched(take({ ...KIT, ...HELD, tvLine }).l, tvLine)
    expect(held, `${tvLine} Hz`).toBeGreaterThan(0.8)
    expect(held, `${tvLine} Hz`).toBeGreaterThan(dry + 0.5)
  }
})

test('a loose hold rolls the picture off the note', () => {
  const at = (tvHold: number) =>
    pitched(take({ ...BOARD, ...HELD, tvHold, tvLine: 110 }).l, 110)
  expect(at(0.1)).toBeLessThan(at(1) - 0.2)
})

test('the tune drives the lines with every machine on the cells turned down', () => {
  const only = { chipLevel: 0, drumLevel: 0, noiseLevel: 0.5 }
  const still = take({ ...only, ...HELD })
  const sung = take({ ...only, ...HELD, tvFollow: 1 })
  expect(rms(still.l.map((v, i) => v - sung.l[i]!))).toBeGreaterThan(
    0.5 * rms(still.l),
  )
})

test('interlace gives each side lines of its own', () => {
  const width = (over: Partial<Controls>) => {
    const { l, r } = take({ ...BOARD, ...HELD, ...over })
    return rms(l.map((v, i) => v - r[i]!)) / rms(l)
  }
  expect(width({})).toBeLessThan(0.05)
  expect(width({ tvInterlace: 1 })).toBeGreaterThan(0.5)
})

test('the lines follow Plinky’s tune with Plinky turned down', () => {
  const still = take({ ...KIT, ...HELD })
  const sung = take({ ...KIT, ...HELD, tvFollow: 1 })
  expect(rms(still.l.map((v, i) => v - sung.l[i]!))).toBeGreaterThan(
    0.5 * rms(still.l),
  )
})

test('a high line rate is still a sound once the DC is off', () => {
  const dry = rms(take({ ...BOARD, drumLevel: 0 }).l)
  const wet = take({ ...BOARD, drumLevel: 0, tvMix: 1, tvLine: 1000 }).l
  expect(rms(wet)).toBeGreaterThan(0.6 * dry)
})

const NOISE = MACHINES.findIndex(m => m.tap === 'noise')

/** One wave through the bend, played in place of the noise source. */
function through(over: Partial<Controls>, wave: (t: number) => number) {
  const board = { chipLevel: 0, drumLevel: 0, noiseLevel: 0.5, bendSlot0: 12 }
  let n = 0
  return renderStereo({ ...board, tvMix: 1, ...over }, 1, b => {
    b.chain.sources[NOISE]!.process = io => {
      for (let i = 0; i < io.n; i++) {
        const v = wave(n++ / SR)
        io.l[i]! += v
        io.r[i]! += v
      }
    }
  }).l
}
const step = (x: Float32Array) => {
  let most = 0
  for (let i = SR / 2; i < x.length; i++)
    most = Math.max(most, Math.abs(x[i]! - x[i - 1]!))
  return most
}

test('the ghost is faded from line to line with the picture', () => {
  const sine = (t: number) => 0.5 * Math.sin(2 * Math.PI * 100 * t)
  const plain = step(through({ tvLine: 500 }, sine))
  expect(step(through({ tvLine: 500, tvGhost: 1 }, sine))).toBeLessThan(
    3 * plain,
  )
})

test('a sound that sits to one side, or points down, still has a picture', () => {
  const pulse = (t: number) => (t % 0.01 < 0.0004 ? -0.6 : 0)
  const raised = (t: number) => 0.3 + 0.2 * Math.sin(2 * Math.PI * 200 * t)
  for (const wave of [pulse, raised]) {
    const wet = through({ tvHold: 1, tvSync: 1 }, wave)
    expect(rms(wet.subarray(SR / 2))).toBeGreaterThan(0.05)
  }
})

test('no setting runs away, and the picture blanks once the board stops', () => {
  const loud = { ...BOARD, tvMix: 1, tvGhost: 1, tvTear: 1 }
  const dry = rms(take(BOARD, 1).l)
  for (const tvLine of [20, 1000])
    for (const tvHold of [0, 1])
      for (const tvSync of [0, 1]) {
        const { l } = take({ ...loud, tvLine, tvHold, tvSync }, 1)
        expect(rms(l)).toBeLessThan(2 * dry)
      }
  let blocks = 0
  const { l } = renderStereo({ bendSlot0: 12, ...KIT, ...HELD }, 4, b => {
    run(b)
    const kit = b.chain.sources[1]!
    const process = kit.process.bind(kit)
    kit.process = (io, p, ctx) => {
      if (blocks++ < SR / 128) process(io, p, ctx)
    }
  })
  expect(rms(l.subarray(3 * SR))).toBeLessThan(1e-3)
})
