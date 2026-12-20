import { expect, test } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../controls.ts'
import { renderStems, rms } from '../dsp/testRender.ts'
import {
  EXPERIMENTS,
  LAB_BOARD,
  missingNeeds,
  switchPatch,
} from './experiments.ts'

// A first visit to a stage brings it in, and what comes out has to change by
// enough to hear. The quietest stage measured -11 dB here; Prattle measured
// -27 dB while it said its phrase once at boot and then nothing.
const LEAST_DB = -20
const SECONDS = 2.5
const SKIP = 48_000

const BED: Controls = { ...DEFAULT_CONTROLS, ...LAB_BOARD }
const take = (c: Controls) => renderStems(c, SECONDS).master.subarray(SKIP)
const bed = take(BED)

test.each(EXPERIMENTS.filter(e => !e.bed))(
  '$id changes the bed by enough to hear when a first visit brings it in',
  e => {
    const needed = { ...BED, ...missingNeeds(e, BED) }
    const on = take({ ...needed, ...switchPatch(e, needed, true) })
    const diff = on.map((v, i) => v - bed[i]!)
    expect(20 * Math.log10(rms(diff) / rms(bed))).toBeGreaterThan(LEAST_DB)
  },
)
