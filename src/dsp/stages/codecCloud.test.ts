import { expect, test } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../../controls.ts'
import { packParams } from '../../engine/params.ts'
import { MACHINES } from '../../machines.ts'
import { buildBender } from '../build.ts'
import { DEST } from '../modbus.ts'
import { BLOCK } from '../stage.ts'
import { bin, makeIo, render, renderStereo, rms, SR } from '../testRender.ts'
import { mulberry32 } from '../util/rng.ts'
import { CODEC_STAMP, CODEC_STUCK } from './codecCloud.ts'

const WET = { bendSlot0: 9, codecMix: 1, codecRate: 320 }

/** The board with nothing on it but a tone into the mic, which stops at
    `until`, and the codec. */
function toned(
  board: Partial<Controls>,
  seconds: number,
  {
    sr = SR,
    until = Infinity,
    input = (t: number) => 0.2 * Math.sin(2 * Math.PI * 440 * t),
  } = {},
) {
  const built = buildBender(sr)
  const p = packParams({
    ...DEFAULT_CONTROLS,
    chipLevel: 0,
    drumLevel: 0,
    micLevel: 1,
    ...WET,
    ...board,
  })
  const io = makeIo()
  const mic = new Float32Array(BLOCK)
  const blocks = Math.ceil((seconds * sr) / BLOCK)
  const mono = new Float32Array(blocks * BLOCK)
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < BLOCK; i++) {
      const t = (b * BLOCK + i) / sr
      mic[i] = t < until ? input(t) : 0
    }
    built.chain.process(io, p, mic)
    for (let i = 0; i < BLOCK; i++)
      mono[b * BLOCK + i] = (io.l[i]! + io.r[i]!) / 2
  }
  expect(built.chain.faults, built.chain.faultStage).toBe(0)
  return mono
}

const share = (x: Float32Array, hz: number) => bin(x, hz) / rms(x)

test('smear holds a note at its own pitch after the note stops', () => {
  const tail = (codecSmear: number) =>
    toned({ codecSmear }, 4, { until: 1 }).subarray(3 * SR)
  expect(rms(tail(0))).toBeLessThan(1e-4)
  const held = tail(1)
  expect(rms(held)).toBeGreaterThan(0.05)
  expect(share(held, 440)).toBeGreaterThan(5 * share(held, 460))
})

test('a shorter smear dies away', () => {
  const at = (codecSmear: number) => {
    const x = toned({ codecSmear }, 4, { until: 1 })
    return rms(x.subarray(3 * SR)) / rms(x.subarray(SR / 2, SR))
  }
  expect(at(0.4)).toBeLessThan(0.05)
  expect(at(0.9)).toBeGreaterThan(0.2)
})

test('a climbing cloud leaves its pitch and keeps its level', () => {
  const x = toned({ codecSmear: 1, codecClimb: 0.5 }, 9, { until: 1 })
  const early = x.subarray(2 * SR, 3 * SR)
  expect(share(early, 440)).toBeLessThan(0.5)
  expect(rms(x.subarray(8 * SR)) / rms(early)).toBeGreaterThan(0.7)
})

const pair = (t: number) =>
  0.2 * Math.sin(2 * Math.PI * 440 * t) +
  0.02 * Math.sin(2 * Math.PI * 660 * t) +
  0.02 * Math.sin(2 * Math.PI * 990 * t) +
  0.02 * Math.sin(2 * Math.PI * 1330 * t) +
  0.005 * Math.sin(2 * Math.PI * 1750 * t)

test('the sieve keeps the loud tones one way and the faint ones the other', () => {
  const at = (codecSieve: number) =>
    toned({ codecSmear: 0.8, codecSieve }, 2, { input: pair }).subarray(SR)
  const few = at(1)
  const rest = at(-0.2)
  expect(bin(few, 1750)).toBeLessThan(bin(few, 440) / 200)
  expect(bin(rest, 440)).toBeLessThan(bin(rest, 1750) / 5)
})

test('a stuck line plays a held tone again a fixed distance up', () => {
  const at = (codecStuck: number) =>
    toned({ codecSmear: 0.8, codecStuck }, 2).subarray(SR)
  const up = 440 + (2 ** 7 * SR) / 2 / 2048
  const stuck = at(CODEC_STUCK.indexOf('A7'))
  expect(bin(stuck, up)).toBeGreaterThan(bin(at(0), up) * 20)
})

test('the kit opens the cloud with its own mute on', () => {
  const board = {
    ...WET,
    codecSmear: 1,
    codecStamp: CODEC_STAMP.indexOf('Clatter'),
    drumMute: 1,
  }
  expect(rms(render(board, 3).subarray(SR))).toBeGreaterThan(0.02)
  expect(rms(render({ ...board, drumLevel: 0 }, 3).subarray(SR))).toBeLessThan(
    1e-4,
  )
})

test('the kit opens a cloud that only a wire holds up', () => {
  const board = {
    ...WET,
    codecStamp: CODEC_STAMP.indexOf('Clatter'),
    mod0Src: 1,
    mod0Dest: DEST.codecSmear,
    mod0Depth: 2,
    modLfoHz: 0.05,
  }
  expect(rms(render(board, 3).subarray(SR))).toBeGreaterThan(0.02)
})

test('every machine that can open the cloud is one on the board', () => {
  for (const name of CODEC_STAMP.slice(1, -1))
    expect(MACHINES.map(m => m.name)).toContain(name)
})

test('the cloud spreads a mono toy across the field and keeps its middle', () => {
  const { l, r } = renderStereo({ ...WET, codecSmear: 0.8 }, 3, b => {
    b.transport.tune = true
  })
  const from = 2 * SR
  const mid = rms(l.map((v, i) => (v + r[i]!) / 2).subarray(from))
  const side = rms(l.map((v, i) => (v - r[i]!) / 2).subarray(from))
  expect(side / mid).toBeGreaterThan(0.2)
  expect(side / mid).toBeLessThan(1)
})

test.each([44100, 48000, 96000])(
  'an endless hold with the generations past 1 stays bounded at %i Hz',
  sr => {
    const rng = mulberry32(5)
    const x = toned(
      {
        codecSmear: 1,
        codecClimb: 1,
        codecStuck: 4,
        codecSieve: -1,
        codecFb: 1.5,
        codecErrors: 1,
        micLevel: 2,
      },
      4,
      { sr, input: () => rng() * 2 - 1 },
    )
    expect(x.every(v => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
    expect(rms(x.subarray(3 * sr))).toBeGreaterThan(0.01)
  },
)

test.each([44100, 96000])('a held tone keeps its level at %i Hz', sr => {
  const at = (rate: number) =>
    rms(toned({ codecSmear: 1 }, 3, { sr: rate, until: 1 }).subarray(2 * rate))
  expect(at(sr) / at(48000)).toBeCloseTo(1, 1)
})
