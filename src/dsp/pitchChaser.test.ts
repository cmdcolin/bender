import { expect, test } from 'vitest'

import { IDX } from '../engine/params.ts'
import { MACHINES } from '../machines.ts'
import { CHASE_CHOICES, CHASE_NAMES, PitchChaser } from './pitchChaser.ts'
import { renderStems, rms, SR } from './testRender.ts'

import type { Controls } from '../controls.ts'

const ratio = (name: string) => CHASE_NAMES.indexOf(name)

/** The loop's mean pitch over each tenth of a second, chasing a wave. */
function chase(
  secs: number,
  wave: (t: number) => number,
  lands = '×1',
  dry = 0,
) {
  const loop = new PitchChaser(SR)
  const tenth = SR / 10
  const out: number[] = []
  let sum = 0
  for (let i = 0; i < secs * SR; i++) {
    loop.step(wave(i / SR), loop.hz, ratio(lands), dry)
    sum += loop.hz
    if (i % tenth === tenth - 1) {
      out.push(sum / tenth)
      sum = 0
    }
  }
  return out
}
const note =
  (hz: number, amp = 0.3) =>
  (t: number) =>
    amp * Math.sin(2 * Math.PI * hz * t)
const semitones = (a: number, b: number) => Math.abs(12 * Math.log2(a / b))

test('it catches a note, at whatever the counter divides by, loud or quiet', () => {
  for (const [lands, times] of [
    ['×1', 1],
    ['×3', 3],
    ['÷2', 0.5],
  ] as const)
    for (const amp of [0.6, 0.02]) {
      const at = chase(1, note(220, amp), lands).at(-1)!
      expect(semitones(at, 220 * times), `${lands} ${amp}`).toBeLessThan(1)
    }
})

// Within two semitones, sample by sample: a mean hides a loop that slams between
// the ends of its range.
test('it settles on a bass note as it does on a high one', () => {
  for (const hz of [41, 55, 110, 220, 880])
    for (const dry of [0, 0.15]) {
      const loop = new PitchChaser(SR)
      let on = 0
      for (let i = 0; i < 2 * SR; i++) {
        loop.step(note(hz)(i / SR), loop.hz, ratio('×1'), dry)
        if (i >= SR && semitones(loop.hz, hz) < 2) on++
      }
      expect(on / SR, `${hz} Hz, cap ${dry}`).toBeGreaterThan(0.8)
    }
})

test('it moves to a new note, and dives when the note stops', () => {
  const at = chase(3, t => (t < 1 ? note(220) : t < 2 ? note(330) : () => 0)(t))
  expect(semitones(at[9]!, 220)).toBeLessThan(1)
  expect(semitones(at[19]!, 330)).toBeLessThan(1)
  expect(at[29]!).toBeLessThan(25)
})

test('a dried capacitor swings further round the note', () => {
  const swing = (dry: number) => {
    const loop = new PitchChaser(SR)
    let low = Infinity
    let high = 0
    for (let i = 0; i < 2 * SR; i++) {
      loop.step(note(220)(i / SR), loop.hz, ratio('×3'), dry)
      if (i < SR) continue
      low = Math.min(low, loop.hz)
      high = Math.max(high, loop.hz)
    }
    return semitones(high, low)
  }
  expect(swing(1)).toBeGreaterThan(swing(0) + 5)
})

const CHAOS = MACHINES.findIndex(m => m.tap === 'chaosOsc')
const BOARD: Partial<Controls> = {
  oscLevel: 0.6,
  chipLevel: 0.6,
  drumLevel: 0.7,
}
const osc = (over: Partial<Controls>, tune = true, secs = 2) =>
  renderStems({ ...BOARD, ...over }, secs, b => b.runTransport(tune, true))
    .stems[CHAOS]!
const PLINKY = CHASE_CHOICES.indexOf('Plinky')

test('chasing Plinky moves with the tune, muted or not, and rests with it', () => {
  const free = osc({})
  const hunting = osc({ oscChase: PLINKY })
  expect(rms(hunting.map((v, i) => v - free[i]!))).toBeGreaterThan(
    0.5 * rms(free),
  )
  expect(rms(osc({ oscChase: PLINKY, chipMute: 1 }))).toBeGreaterThan(
    0.5 * rms(hunting),
  )
  const still = osc({ oscChase: PLINKY }, false).subarray(SR)
  expect(rms(still)).toBeLessThan(0.01 * rms(hunting))
  const kept = osc({ oscChase: PLINKY, oscChaseIdle: 1 }, false).subarray(SR)
  expect(rms(kept)).toBeGreaterThan(0.3 * rms(free))
})

test('coming back from silence it has nothing left to play', () => {
  let block = 0
  const x = renderStems({ ...BOARD, oscChase: PLINKY }, 3, b => {
    b.runTransport(true, true)
    const chain = b.chain
    const process = chain.process.bind(chain)
    chain.process = (io, p, ...rest) => {
      const at = (block++ * io.n) / SR
      p[IDX.oscLevel] = at > 1 && at < 2.5 ? 0 : 0.6
      if (at > 1) b.transport.tune = false
      process(io, p, ...rest)
    }
  }).stems[CHAOS]!
  expect(rms(x.subarray(2.5 * SR))).toBeLessThan(0.02 * rms(x.subarray(0, SR)))
})

test('in a rest the gate shuts while the pitch is still falling', () => {
  const loop = new PitchChaser(SR)
  let floor = 0
  for (let i = 0; i < 2 * SR; i++) {
    loop.step(i < SR ? note(220)(i / SR) : 0, loop.hz, ratio('×3'), 0.15)
    if (i > SR && loop.hz < 20) floor = Math.max(floor, loop.open)
  }
  expect(floor).toBeLessThan(0.15)
})

test('every machine and every ratio stays inside the oscillator’s level', () => {
  const most = rms(osc({}))
  for (let oscChase = 1; oscChase < CHASE_CHOICES.length; oscChase++) {
    const x = osc(
      {
        oscChase,
        oscChaseOn: oscChase - 1 < CHASE_NAMES.length ? oscChase - 1 : 6,
        oscChaseDry: 1,
        oscXmod: 4000,
        oscStarve: 0.3,
        fmLevel: 0.5,
        pcmLevel: 0.5,
        monoLevel: 0.5,
        leadLevel: 0.5,
        talkLevel: 0.5,
      },
      true,
      0.5,
    )
    expect(rms(x), CHASE_CHOICES[oscChase]).toBeLessThan(1.5 * most)
  }
})
