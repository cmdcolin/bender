import { expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../controls.ts'
import { ROCK } from '../drums.ts'
import { packParams } from '../engine/params.ts'
import { MACHINES } from '../machines.ts'
import { buildBender } from './build.ts'
import { makeIo, renderStems, rms, SR } from './testRender.ts'
import { WaveRam } from './waveRam.ts'

const GLINT = MACHINES.findIndex(m => m.name === 'Glint')
const glint = (over: Partial<Controls>) =>
  renderStems({ fmLevel: 0.6, chipLevel: 0.6, drumLevel: 0.7, ...over }, 2)
    .stems[GLINT]!
const change = (a: Float32Array, b: Float32Array) =>
  rms(a.map((v, i) => v - b[i]!)) / rms(a)

const N = 1024
const sine = Float64Array.from({ length: N }, (_, i) =>
  Math.sin((2 * Math.PI * (i + 0.5)) / N),
)
const loaded = (level: number) => {
  const ram = new WaveRam(SR, sine)
  for (let i = 0; i < N; i++) ram.write(level * (i % 64 < 32 ? 1 : -1), i === 0)
  return ram
}

test('a hit writes the drum over the sine, as tall however quiet the drum is', () => {
  for (const level of [0.7, 0.07])
    expect(loaded(level).table[N - 1], `${level}`).toBeCloseTo(-1, 3)
})

test('the cells leak back to the sine, sooner lower on the knob', () => {
  const blocks = (knob: number) => {
    const ram = loaded(0.7)
    let n = 0
    for (; ram.bent && n < 1e5; n++) ram.leak(knob, 128)
    expect([...ram.table]).toEqual([...sine])
    return n
  }
  expect(blocks(1)).toBeGreaterThan(10 * blocks(0.05))
})

test('a silent drum machine writes nothing', () => {
  expect(loaded(0).bent).toBe(false)
})

test('the kit’s hits change Glint’s wave, and only while the kit is up', () => {
  expect(change(glint({}), glint({ fmWaveRam: 0.4 }))).toBeGreaterThan(0.7)
  expect(
    change(glint({ drumLevel: 0 }), glint({ drumLevel: 0, fmWaveRam: 0.4 })),
  ).toBe(0)
})

test('the write starts on the hit, and a panic or a sleep puts the sine back', () => {
  const built = buildBender(SR)
  built.transport.drums = true
  const board = { ...DEFAULT_CONTROLS, ...ROCK, fmLevel: 0.6, fmWaveRam: 1 }
  const on = packParams(board)
  const io = makeIo()
  const write = vi.spyOn(WaveRam.prototype, 'write')
  // The kit is silent up to its first hit, so sound ahead of the strobe is the
  // start of a drum going by unwritten.
  let missed = 0
  for (let struck = false; !struck;) {
    write.mockClear()
    built.chain.process(io, on)
    for (const [x, hit] of write.mock.calls) {
      struck ||= hit
      if (!struck) missed = Math.max(missed, Math.abs(x))
    }
  }
  expect(missed).toBe(0)
  const clear = vi.spyOn(WaveRam.prototype, 'clear')
  built.chain.panic()
  expect(clear).toHaveBeenCalled()
  built.chain.process(io, on)
  clear.mockClear()
  const off = packParams({ ...board, fmLevel: 0 })
  for (let b = 0; b < 40; b++) built.chain.process(io, off)
  expect(clear).toHaveBeenCalled()
  vi.restoreAllMocks()
})
