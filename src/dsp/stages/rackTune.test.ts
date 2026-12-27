import { expect, test } from 'vitest'

import { IDX } from '../../engine/params.ts'
import { renderBender } from '../testRender.ts'

import type { ControlKey, Controls } from '../../controls.ts'
import type { BuiltChain } from '../build.ts'

const RIFF = [0, 0, 3, 0, 7, 0, 3, 5, 0, 0, 3, 0, 10, 7, 5, 3].map(n => n - 12)
const board: Partial<Controls> = {
  chipLevel: 0,
  leadLevel: 0.6,
  leadSeqOn: 1,
  leadSeqSync: 1,
  leadSeqLen: 16,
  bendSlot0: 10,
  rackMix: 0.35,
  rackDecay: 0.75,
  ...Object.fromEntries(
    RIFF.map((n, i) => [`leadSeqStep${i}` as ControlKey, n]),
  ),
}

const HOWLER = 2
type Each = (built: BuiltChain, secs: number, p: Float32Array) => void

/** Each different line Howler's memory held, in order. */
function lines(over: Partial<Controls>, secs: number, each?: Each) {
  const seen: string[] = []
  renderBender(
    { ...board, ...over },
    secs,
    b => {
      b.transport.drums = true
    },
    undefined,
    (b, at, p) => {
      each?.(b, at, p)
      const line = b.leadMelody.notes.slice(0, 16).join(' ')
      if (line !== seen.at(-1)) seen.push(line)
    },
  )
  return seen
}

test('the tail rewrites Howler’s line every time it goes round', () => {
  const seen = lines({ rackTune: HOWLER }, 7)
  expect(seen[1]).toBe(RIFF.join(' '))
  // Three trips of about 2.2 seconds, a line landing across two or three blocks.
  expect(seen.length).toBeGreaterThan(4)
  const last = seen.at(-1)!.split(' ').map(Number)
  expect(new Set(last).size).toBeGreaterThan(3)
})

test('off the bus the line stays yours, and comes back when the bend goes', () => {
  expect(lines({}, 3)).toHaveLength(2)
  const seen = lines({ rackTune: HOWLER }, 5, (b, at) => {
    if (at > 4) b.chain.bendById[10]!.sleep!(new Float32Array(2000))
  })
  expect(seen.at(-1)).toBe(RIFF.join(' '))
})

test('a bypass or a panic hands the line back too', () => {
  const bypassed = lines({ rackTune: HOWLER }, 5, (_b, at, p) => {
    p[IDX.rackMute] = at > 4 ? 1 : 0
  })
  expect(bypassed.at(-1)).toBe(RIFF.join(' '))
  const panicked = lines({ rackTune: HOWLER }, 5, (b, at, p) => {
    if (at < 4 || p[IDX.rackMix] === 0) return
    b.chain.panic()
    p[IDX.rackMix] = 0
  })
  expect(panicked.at(-1)).toBe(RIFF.join(' '))
})

test('what comes back is what was there, rot and all, with steps written since', () => {
  let rotted = ''
  const seen = lines({ rackTune: 0 }, 6, (b, at, p) => {
    if (rotted === '' && at > 0.05) {
      b.leadMelody.scribble(3, 40)
      rotted = b.leadMelody.notes.slice(0, 16).join(' ')
    }
    p[IDX.rackTune] = at > 0.1 && at < 5 ? HOWLER : 0
    if (at > 4) p[IDX.leadSeqStep0] = 2
  })
  const want = [...RIFF]
  want[0] = 2
  want[3] = Number(rotted.split(' ')[3])
  expect(want[3]).not.toBe(RIFF[3])
  expect(seen.at(-1)).toBe(want.join(' '))
})

test('an empty tank writes nothing', () => {
  expect(lines({ rackTune: HOWLER, leadLevel: 0, drumLevel: 0 }, 5)).toEqual(
    lines({}, 0.1),
  )
})
