import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { buildBender } from '../dsp/build.ts'
import { BLOCK } from '../dsp/stage.ts'
import { IDX, packParams } from '../engine/params.ts'
import { WILDS } from '../lab/wild/index.ts'
import { wildBoard } from '../lab/wild/wild.ts'
import { MONO_SEQ_STEP_KEYS, REST, TUNE_STEPS } from '../tune.ts'
import { boardFromUrl } from '../ui/share.ts'
import { createPlayer, noteNow, tuneOf, voicesIn } from './index.ts'

import type { ParamsMsg, ToWorklet } from '../engine/messages.ts'

let posted: ToWorklet[] = []
const port = {
  postMessage: (msg: ToWorklet) => posted.push(msg),
  onmessage: null as ((e: { data: unknown }) => void) | null,
}

beforeEach(() => {
  posted = []
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = port
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

const isParams = (m: ToWorklet): m is ParamsMsg => m.kind === 'params'
const sent = () => posted.filter(isParams).at(-1)!.pack

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the player only hands it to the node
const CTX = {} as BaseAudioContext

describe('the player another page runs', () => {
  test('puts a combination on the board, and moves its pad', () => {
    const player = createPlayer(CTX, () => {})
    player.load('tornacid', 0.1, 0.2)
    const wild = WILDS.find(w => w.id === 'tornacid')!
    expect(sent()).toEqual(packParams(wildBoard(wild, [0.1, 0.2])))
    player.move(0.9, 0.2)
    expect(sent()).toEqual(packParams(wildBoard(wild, [0.9, 0.2])))
  })

  test('holds a throw over the pad, and lets it go', () => {
    const player = createPlayer(CTX, () => {})
    player.load('tornacid', 0.1, 0.2)
    const release = player.hold('stutter')
    expect(sent()[IDX.drumEventLive]).toBeGreaterThan(0)
    player.move(0.5, 0.5)
    expect(sent()[IDX.drumEventLive]).toBeGreaterThan(0)
    release()
    expect(sent()[IDX.drumEventLive]).toBe(0)
  })

  test('links to the board without the throw that is held', () => {
    const player = createPlayer(CTX, () => {})
    player.load('station', 0.3, 0.4)
    player.hold('stutter')
    const board = boardFromUrl('', `#${player.hash()}`)
    expect(board).toMatchObject({ drumBpm: 122, radioMix: 1 })
    expect(board?.drumEventLive).toBeUndefined()
  })

  test('says whether the pattern has a kick', () => {
    const player = createPlayer(CTX, () => {})
    expect(player.kicks()).toBe(false)
    player.load('tornacid', 0, 0)
    expect(player.kicks()).toBe(true)
  })

  test('names a combination and its pad', () => {
    expect(tuneOf('tornacid')).toMatchObject({
      across: 'torn',
      up: 'screaming',
    })
    expect(() => tuneOf('nope')).toThrow('no combination "nope"')
  })
})

describe('a report', () => {
  test('names the drums by their bits', () => {
    expect(voicesIn(0b1001)).toEqual(['kick', 'clap'])
    expect(voicesIn(0)).toEqual([])
  })

  test('puts a note against the range of its line', () => {
    const ram = new Float32Array(TUNE_STEPS).fill(REST)
    ram.set([-12, 0, 12])
    const line = {
      ...DEFAULT_CONTROLS,
      ...Object.fromEntries(MONO_SEQ_STEP_KEYS.map((k, i) => [k, ram[i]!])),
      monoSeqOn: 1,
    }
    expect([0, 1, 2, 3].map(at => noteNow(line, ram, at))).toEqual([
      -1,
      0,
      1,
      null,
    ])
    expect(noteNow({ ...line, monoSeqOn: 0 }, ram, 0)).toBe(null)
  })

  test('counts the laps of the disc player, and how long they are', () => {
    const run = (x: number, y: number) => {
      const wild = WILDS.find(w => w.id === 'tornacid')!
      const p = packParams(wildBoard(wild, [x, y]))
      const built = buildBender(48_000, 7)
      built.runTransport(true, true)
      const io = {
        l: new Float32Array(BLOCK),
        r: new Float32Array(BLOCK),
        n: BLOCK,
      }
      for (let i = 0; i < 750; i++) built.chain.process(io, p)
      return built.glitchBuf
    }
    const calm = run(0, 0)
    const torn = run(1, 1)
    expect(torn.laps).toBeGreaterThan(calm.laps)
    expect(torn.lapSecs).toBeGreaterThan(0)
    expect(torn.lapSecs).toBeLessThan(1)
  })
})
