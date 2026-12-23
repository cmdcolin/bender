import { expect, test } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../../controls.ts'
import { IDX, packParams } from '../../engine/params.ts'
import { MACHINES } from '../../machines.ts'
import { DEST, SRC } from '../modbus.ts'
import { spectrum } from '../spectrum.ts'
import { BLOCK } from '../stage.ts'
import {
  bin,
  deviation,
  envelope,
  makeIo,
  render,
  renderBender,
  renderStereo,
  rms,
  SR,
} from '../testRender.ts'
import { Radio, RADIO_RIVAL } from './radio.ts'

import type { Ctx } from '../stage.ts'

type Wave = (secs: number) => number

const tone =
  (hz: number, amp = 0.3): Wave =>
  t =>
    amp * Math.sin(2 * Math.PI * hz * t)
const quiet: Wave = () => 0
const KIT = RADIO_RIVAL.indexOf('Clatter')

interface Air {
  rival?: Wave
  rail?: Wave
  env?: Wave
  seconds?: number
}

// The radio by itself, off a wave on its input, with the second machine and
// the supply handed to it. Takes drop the first quarter second.
function listen(
  over: Partial<Controls>,
  board: Wave,
  { rival = quiet, rail = () => 1, env = quiet, seconds = 1 }: Air = {},
) {
  const radio = new Radio(SR, 3)
  const p = packParams({ ...DEFAULT_CONTROLS, radioMix: 1, ...over })
  const outs = MACHINES.map(() => new Float32Array(BLOCK))
  const railV = new Float32Array(BLOCK)
  const load = new Float32Array(BLOCK)
  const ctx = {
    sr: SR,
    mic: new Float32Array(BLOCK),
    railV,
    env: load,
    trig: { outs },
    mod: { read: () => null },
  } as unknown as Ctx
  const io = makeIo()
  const blocks = Math.floor((seconds * SR) / BLOCK)
  const l = new Float32Array(blocks * BLOCK)
  const r = new Float32Array(blocks * BLOCK)
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < BLOCK; i++) {
      const t = (b * BLOCK + i) / SR
      io.l[i] = io.r[i] = board(t)
      for (const out of outs) out[i] = rival(t)
      railV[i] = rail(t)
      load[i] = env(t)
    }
    radio.process(io, p, ctx)
    l.set(io.l, b * BLOCK)
    r.set(io.r, b * BLOCK)
  }
  return { l: l.subarray(SR / 4), r: r.subarray(SR / 4) }
}

const db = (x: number) => 20 * Math.log10(x)
const level = (x: Float32Array, hz: number) => db((2 * bin(x, hz)) / 0.3)

test('with its mix down the board is the board, whatever the knobs say', () => {
  const twisted = {
    bendSlot0: 11,
    radioDist: 1,
    radioDial: 0.6,
    radioRival: KIT,
    radioRail: 1,
    radioFade: 1,
  }
  expect(render(twisted, 0.5)).toEqual(render({ bendSlot0: 11 }, 0.5))
})

test('a near station on its own comes through at its own level over a low hiss', () => {
  for (const hz of [100, 1000, 8000]) {
    const { l, r } = listen({}, tone(hz))
    expect(Math.abs(level(l, hz))).toBeLessThan(1)
    expect(r).toEqual(l)
  }
  expect(db(rms(listen({}, quiet).l))).toBeLessThan(-55)
})

test('distance raises the hiss, then breaks the board up, then buries it', () => {
  const at = (radioDist: number) => {
    const { l } = listen({ radioDist }, tone(440))
    return { note: level(l, 440), flat: spectrum(l, SR).flatness }
  }
  const [near, mid, far] = [at(0), at(0.5), at(1)]
  expect(near.flat).toBeLessThan(0.01)
  expect(mid.note).toBeGreaterThan(-1)
  expect(mid.flat).toBeGreaterThan(near.flat * 10)
  expect(far.note).toBeLessThan(-6)
  expect(far.flat).toBeGreaterThan(0.5)
})

test('the stronger of two stations shuts the other out', () => {
  const on = (radioPower: number) => {
    const { l } = listen(
      { radioRival: KIT, radioPower, radioGap: 300 },
      tone(440),
      { rival: tone(1000) },
    )
    return { ours: level(l, 440), theirs: level(l, 1000) }
  }
  const under = on(-6)
  expect(under.ours).toBeGreaterThan(-1)
  expect(under.theirs).toBeLessThan(-30)
  const over = on(6)
  expect(over.ours).toBeLessThan(-30)
  expect(over.theirs).toBeGreaterThan(-1)
  const level0 = on(0)
  expect(level0.ours).toBeGreaterThan(-10)
  expect(level0.theirs).toBeGreaterThan(-10)
})

test('two idle stations whistle at the distance between them', () => {
  const { l } = listen(
    { radioRival: KIT, radioPower: -3, radioGap: 2000 },
    quiet,
  )
  const alone = listen({}, quiet).l
  expect(bin(l, 2000)).toBeGreaterThan(20 * bin(alone, 2000))
  expect(bin(l, 2000)).toBeGreaterThan(20 * bin(l, 2500))
})

test('a second station on the air only when it sounds gives the board back', () => {
  const hit: Wave = t => (t % 0.5 < 0.1 ? 0.5 * Math.sin(6283 * t) : 0)
  const halves = (radioKey: number) => {
    const { l } = listen(
      { radioRival: KIT, radioPower: 12, radioGap: 300, radioKey },
      tone(440),
      { rival: hit, seconds: 2.25 },
    )
    // The takes start a quarter second in, so hits land at 0.25, 0.75...
    const during = l.subarray(0.26 * SR, 0.34 * SR)
    const after = l.subarray(0.6 * SR, 0.74 * SR)
    return { during: level(during, 440), after: level(after, 440) }
  }
  const keyed = halves(1)
  expect(keyed.during).toBeLessThan(-15)
  expect(keyed.after).toBeGreaterThan(-3)
  expect(halves(0).after).toBeLessThan(-15)
})

test('the dial slides off the station, and tunes in the one above it', () => {
  expect(level(listen({ radioDial: 0.6 }, tone(440)).l, 440)).toBeLessThan(-15)
  const above = (radioDial: number) => {
    const { l } = listen(
      { radioDial, radioRival: KIT, radioGap: 50000 },
      tone(440),
      { rival: tone(1000) },
    )
    return level(l, 1000) - level(l, 440)
  }
  expect(above(0)).toBeLessThan(-30)
  expect(above(1)).toBeGreaterThan(30)
})

test('Lock on follows a station that has drifted off the dial', () => {
  const off = { radioDial: 0.5 }
  const lost = level(listen(off, tone(440)).l, 440)
  const held = level(listen({ ...off, radioAfc: 1 }, tone(440)).l, 440)
  expect(held).toBeGreaterThan(-1)
  expect(held - lost).toBeGreaterThan(5)
})

test('on the rail, a sag and the board’s own hits drag the station', () => {
  const thump = (radioRail: number, air: Air) =>
    rms(listen({ radioRail }, quiet, air).l)
  const sag: Air = { rail: t => 1 - 0.3 * (0.5 + 0.5 * Math.sin(38 * t)) }
  const hits: Air = { env: t => 0.4 * Math.exp(-20 * (t % 0.25)) }
  for (const air of [sag, hits]) {
    expect(thump(0, air)).toEqual(thump(0, {}))
    expect(thump(1, air)).toBeGreaterThan(20 * thump(0, air))
  }
})

test('fading moves a distant station in and out', () => {
  const swing = (radioFade: number) => {
    const { l } = listen({ radioDist: 0.4, radioFade }, quiet, { seconds: 8 })
    const env = envelope(l, 0.1).toSorted()
    return db(env.at(-8)! / env[8]!)
  }
  expect(swing(0)).toBeLessThan(3)
  expect(swing(1)).toBeGreaterThan(12)
})

test('two aerials let each side pick its own winner', () => {
  const { l, r } = listen(
    { radioAerials: 1, radioRival: KIT, radioGap: 300 },
    tone(440),
    { rival: tone(1000) },
  )
  expect(level(l, 440) - level(l, 1000)).toBeGreaterThan(20)
  expect(level(r, 1000) - level(r, 440)).toBeGreaterThan(20)
})

test('each aerial has static of its own', () => {
  const { l, r } = listen({ radioAerials: 0.5, radioDist: 1 }, quiet)
  let cross = 0
  for (let i = 0; i < l.length; i++) cross += l[i]! * r[i]!
  expect(Math.abs(cross / l.length / (rms(l) * rms(r)))).toBeLessThan(0.05)
})

test('the kit on the second station changes the board, and with its fader up only', () => {
  const board = { bendSlot0: 11, radioMix: 1, chipLevel: 0.6, drumLevel: 0.7 }
  const rival = { radioRival: KIT, radioKey: 1, radioPower: 6 }
  const plain = render(board, 2)
  expect(deviation(render({ ...board, ...rival }, 2), plain)).toBeGreaterThan(
    0.5,
  )
  const off = { ...board, drumLevel: 0 }
  expect(render({ ...off, ...rival }, 2)).toEqual(render(off, 2))
})

test('the mic goes on the air as a second station', () => {
  const board = {
    bendSlot0: 11,
    radioMix: 1,
    chipLevel: 0,
    drumLevel: 0,
    micLevel: 1,
    radioRival: RADIO_RIVAL.indexOf('the mic'),
    radioPower: 12,
    radioGap: 300,
  }
  const heard = renderBender(board, 1, undefined, (mic, offset) => {
    for (let i = 0; i < mic.length; i++) mic[i] = tone(700)((offset + i) / SR)
  })
  expect(bin(heard, 700)).toBeGreaterThan(20 * bin(heard, 900))
})

test('every knob at both ends, at three sample rates, stays finite and bounded', () => {
  for (const sr of [44100, 48000, 96000]) {
    const radio = new Radio(sr, 3)
    const ctx = {
      sr,
      mic: new Float32Array(BLOCK).fill(0.5),
      railV: new Float32Array(BLOCK).fill(0.2),
      env: new Float32Array(BLOCK).fill(1),
      trig: { outs: MACHINES.map(() => new Float32Array(BLOCK).fill(-0.7)) },
      mod: { read: () => null },
    } as unknown as Ctx
    const io = makeIo()
    for (const [i, end] of [0, 1].entries()) {
      const p = packParams({ ...DEFAULT_CONTROLS, radioMix: 1 })
      p[IDX.radioDist] = end
      p[IDX.radioDev] = end ? 120000 : 1000
      p[IDX.radioDial] = end * 2 - 1
      p[IDX.radioAfc] = end
      p[IDX.radioFade] = end
      p[IDX.radioRail] = 1
      p[IDX.radioAerials] = end
      p[IDX.radioRival] = 1 + i * 7
      p[IDX.radioPower] = 12
      for (let b = 0; b < 300; b++) {
        for (let k = 0; k < BLOCK; k++) io.l[k] = io.r[k] = (b + k) % 7 ? 2 : -2
        radio.process(io, p, ctx)
        for (const x of [...io.l, ...io.r])
          expect(Math.abs(x)).toBeLessThan(1.3)
      }
    }
  }
})

test('the wide board is folded to mono on the way to the transmitter', () => {
  const { l, r } = renderStereo({ bendSlot0: 11, radioMix: 1 }, 0.5)
  expect(l).toEqual(r)
})

test('a bay wire on each lane plays as its knob turned that far', () => {
  const board = {
    bendSlot0: 11,
    radioMix: 1,
    radioRival: KIT,
    chipLevel: 0.6,
    drumLevel: 0.7,
  }
  const turned = [
    ['radioDist', 0.5, 0.5],
    ['radioDial', 0.25, 0.25],
    ['radioPower', 0.25, 6],
    ['radioGap', 0.25, 6000],
  ] as const
  const plain = render(board, 1)
  for (const [lane, depth, value] of turned) {
    const wire = render(
      {
        ...board,
        bodyX: 1,
        mod0Src: SRC.bodyX,
        mod0Dest: DEST[lane],
        mod0Depth: depth,
      },
      1,
    )
    const knob = render({ ...board, [lane]: value }, 1)
    expect(deviation(wire, plain), lane).toBeGreaterThan(0.1)
    expect(deviation(wire, knob), lane).toBeLessThan(0.001)
  }
})
