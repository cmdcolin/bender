import { magnitudes } from '../../dsp/spectrum.ts'
import { renderBender, rms, SR } from '../../dsp/testRender.ts'
import { packParams } from '../../engine/params.ts'
import { wildBoard, type Wild } from './wild.ts'

import type { Controls } from '../../controls.ts'

// What wild.test.ts hears a combination with: the board rendered offline, and
// the measurements it is judged by.

export interface Take {
  out: Float32Array
  /** How far the limiter was down on average, 0 to 1 of the most it can be. */
  pinned: number
}

// The clipper ahead of the limiter stops at 1 and the limiter at -1 dBFS, so
// this is all it can ever take off.
const DUCK_MAX = 1 - 0.891

/** The board played for `seconds`, the kit and the tune running. `at` changes
    the board as it plays. */
export function play(
  c: Controls,
  seconds: number,
  at?: (secs: number) => Controls,
): Take {
  let duck = 0
  let blocks = 0
  const out = renderBender(
    c,
    seconds,
    built => {
      built.transport.tune = true
      built.transport.drums = true
    },
    undefined,
    (built, secs, p) => {
      duck += built.chain.duck
      blocks++
      if (at) p.set(packParams(at(secs)))
    },
  )
  return { out, pinned: duck / blocks / DUCK_MAX }
}

/** One take that walks the puck through `places`, `each` seconds apart. */
export const walk = (
  w: Wild,
  places: readonly (readonly [number, number])[],
  each: number,
) =>
  play(wildBoard(w, places[0]), each * (places.length - 1), secs => {
    const i = Math.min(Math.floor(secs / each), places.length - 2)
    const k = secs / each - i
    const a = places[i]!
    const b = places[i + 1]!
    return wildBoard(w, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k])
  })

const N = 4096
const BANDS = 24
const LOW_HZ = 40
const HIGH_HZ = 16_000
const FLOOR_DB = -80

/** The take's level in each of a row of even bands, in dB. */
export function bandLevels(x: Float32Array): number[] {
  const sums = Array.from({ length: BANDS }, () => 0)
  const hops = Math.floor(x.length / N)
  const octaves = Math.log(HIGH_HZ / LOW_HZ)
  for (let h = 0; h < hops; h++) {
    const m = magnitudes(x, h * N, N)
    for (let k = 1; k < m.length; k++) {
      const b = Math.floor((Math.log((k * SR) / N / LOW_HZ) / octaves) * BANDS)
      if (b >= 0 && b < BANDS) sums[b]! += (m[k]! * m[k]!) / hops
    }
  }
  return sums.map(s => Math.max(10 * Math.log10(s + 1e-20), FLOOR_DB))
}

/** How different two takes sound: the average change across the bands, in dB.
    Two takes of one sound come out near 0 even when no sample matches. */
export function change(a: Float32Array, b: Float32Array): number {
  const from = bandLevels(a)
  const to = bandLevels(b)
  return from.reduce((s, v, i) => s + Math.abs(v - to[i]!), 0) / BANDS
}

export const levelDb = (x: Float32Array) => 20 * Math.log10(rms(x) + 1e-9)
