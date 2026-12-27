import { DEFAULT_CONTROLS, isControlKey, type Controls } from '../controls.ts'
import { asMask, DRUM_VOICES } from '../drums.ts'
import { packParams } from '../engine/params.ts'
import { WILDS } from '../lab/wild/index.ts'
import { wildPatch, type Wild } from '../lab/wild/wild.ts'
import { isNote, MONO_SEQ_STEP_KEYS } from '../tune.ts'
import { boardHash } from '../ui/share.ts'
import { THROWS } from '../ui/throws.ts'

import type { FilmLoop } from '../dsp/film.ts'
import type { FromWorklet, MeterMsg, ToWorklet } from '../engine/messages.ts'

// The instrument without its panel, for another page to play in an audio graph
// of its own. videoskillet's lab bundles this file and the worklet beside it
// (its scripts/benderpack.mjs) and plays a picture from the reports, so a
// change to `Report` or `Player` needs a new bundle there.

/** What a lab combination is called, and what its pad does. */
export interface Tune {
  id: string
  name: string
  blurb: string
  across: string
  up: string
  start: readonly [x: number, y: number]
}

export type Voice = (typeof DRUM_VOICES)[number]['label']

/** What the board did since the last report, about sixty times a second. */
export interface Report {
  /** The audio context's time as the report was made. */
  at: number
  /** The kit's voices that sounded, whatever struck them. */
  hits: readonly Voice[]
  /** Sixteenths the kit has counted, with the part it has got through of the
      one it is on, and how long one lasts at the speed it is running, in
      seconds. */
  steps: number
  stepSecs: number
  /** The note Growler's memory is on, from -1 at the bottom of the line to 1 at
      the top, or null on a rest and on a board with no line. */
  note: number | null
  /** The cells' voltage, 0 flat to 1 fresh. */
  rail: number
  /** Laps the glitch buffer has begun of the slices it replays, counted since
      the board was built, and the last one's length in seconds. */
  laps: number
  lapSecs: number
}

/** A piece of the output. `travel` is how far the page's loop had gone, in
    samples, as the piece began and after each equal part of it. */
export type Hearing = (
  l: Float32Array,
  r: Float32Array,
  travel: Float64Array,
) => void

export interface Player {
  readonly node: AudioWorkletNode
  /** Puts a combination on the board with its pad at `x`, `y`, each 0 to 1. */
  load: (id: string, x: number, y: number) => void
  /** Moves the pad of the combination on the board. */
  move: (x: number, y: number) => void
  /** Puts `patch` on a board with no tune, in place of a combination. What is
      ringing rings on, so a page can turn a knob with it. */
  put: (patch: Partial<Controls>) => void
  /** Plays a stereo loop of `length` samples onto the mix bus, which goes
      through the board as a machine does. `fill` writes every sample of both
      sides. A loop the length of the one playing carries on from its place. With
      `print`, what comes out of the board is recorded back onto the loop, so
      each lap goes through the board again. */
  film: (
    length: number,
    fill: (l: Float32Array, r: Float32Array) => void,
    print?: boolean,
  ) => void
  noFilm: () => void
  /** Turns the loop as a record turns, at `speed`: 1 as it was recorded, under 0
      backwards. A loop put on after `noFilm` turns at 1. */
  turn: (speed: number) => void
  /** Lays a hand on the loop and drags it to `by` samples past where the hand
      went on, or lets go with null. */
  hand: (by: number | null) => void
  /** Calls `take` with what comes out of the board as it plays, a thousand or
      so samples of each side at a time, until the function it hands back is
      called. */
  listen: (take: Hearing) => () => void
  run: (on: boolean) => void
  strike: (voice: Voice) => void
  /** Holds one of bender's throws in, and hands back the way to let it go. */
  hold: (name: string) => () => void
  /** Whether the kit's pattern has a kick in it. */
  kicks: () => boolean
  /** The hash that opens the board as it stands in bender. */
  hash: () => string
}

const wildOf = (id: string): Wild => {
  const wild = WILDS.find(w => w.id === id)
  if (wild === undefined) throw new Error(`bender has no combination "${id}"`)
  return wild
}

export const tuneOf = (id: string): Tune => {
  const { name, blurb, across, up, start } = wildOf(id)
  return { id, name, blurb, across: across.name, up: up.name, start }
}

export const voicesIn = (bits: number): Voice[] =>
  DRUM_VOICES.flatMap(({ label }, i) => (bits & (1 << i) ? [label] : []))

/** The note under the memory's counter, against the range of the line. */
export function noteNow(c: Controls, ram: Float32Array, pos: number) {
  const now = ram[pos]
  if (c.monoSeqOn === 0 || now === undefined || !isNote(now)) return null
  const notes = MONO_SEQ_STEP_KEYS.map(k => c[k]).filter(isNote)
  const low = Math.min(...notes)
  const high = Math.max(...notes)
  if (!(high > low)) return 0
  return Math.min(Math.max(((now - low) / (high - low)) * 2 - 1, -1), 1)
}

/** Builds the instrument in `ctx`, which has loaded the worklet already. */
export function createPlayer(
  ctx: BaseAudioContext,
  hear: (report: Report) => void,
): Player {
  const node = new AudioWorkletNode(ctx, 'bender', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  })
  let wild: Wild | null = null
  let board: Controls = DEFAULT_CONTROLS
  const held = new Map<string, Partial<Controls>>()
  let spare: FilmLoop[] = []
  let take: Hearing | null = null
  const post = (msg: ToWorklet, transfer: Transferable[] = []) =>
    node.port.postMessage(msg, transfer)
  const live = () =>
    [...held.values()].reduce<Controls>((c, push) => ({ ...c, ...push }), board)
  const send = () => post({ kind: 'params', pack: packParams(live()) })

  const report = (m: MeterMsg) =>
    hear({
      at: m.at,
      hits: voicesIn(m.hits),
      steps: m.tick + Math.min(m.drumClock, 1),
      stepSecs: m.drumStepMs / 1000,
      note: noteNow(board, m.monoSeqRam, m.monoSeqPos),
      rail: m.rail,
      laps: m.laps,
      lapSecs: m.lapSecs,
    })
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- assigning onmessage starts the port; a listener would need its own start()
  node.port.onmessage = (e: MessageEvent<FromWorklet>) => {
    if (e.data.kind === 'meter') report(e.data)
    else if (e.data.kind === 'filmBack') spare.push(e.data.loop)
    else if (e.data.kind === 'heard') take?.(e.data.l, e.data.r, e.data.travel)
  }

  return {
    node,
    load(id, x, y) {
      wild = wildOf(id)
      board = { ...DEFAULT_CONTROLS, ...wild.board, ...wildPatch(wild, x, y) }
      // The last board's echoes and loops would ring on into this one.
      post({ kind: 'panic' })
      send()
    },
    move(x, y) {
      if (wild === null) return
      board = { ...board, ...wildPatch(wild, x, y) }
      send()
    },
    put(patch) {
      const odd = Object.keys(patch).find(key => !isControlKey(key))
      if (odd !== undefined) throw new Error(`bender has no control "${odd}"`)
      wild = null
      board = { ...DEFAULT_CONTROLS, chipLevel: 0, ...patch }
      send()
    },
    film(length, fill, print = false) {
      const used = spare.findIndex(s => s.l.length === length)
      const loop = spare[used] ?? {
        l: new Float32Array(length),
        r: new Float32Array(length),
      }
      // Loops of another length are for a picture that has gone.
      spare = spare.filter((s, i) => i !== used && s.l.length === length)
      fill(loop.l, loop.r)
      post({ kind: 'film', loop, print }, [loop.l.buffer, loop.r.buffer])
    },
    noFilm() {
      post({ kind: 'film', loop: null, print: false })
    },
    turn(speed) {
      post({ kind: 'filmTurn', speed })
    },
    hand(by) {
      post({ kind: 'filmHand', by })
    },
    listen(hearing) {
      take = hearing
      post({ kind: 'listen', on: true })
      return () => {
        if (take !== hearing) return
        take = null
        post({ kind: 'listen', on: false })
      }
    },
    run(on) {
      post({ kind: 'transport', tune: on, drums: on })
      if (!on) post({ kind: 'panic' })
    },
    strike(voice) {
      const bit = DRUM_VOICES.findIndex(v => v.label === voice)
      if (bit >= 0) post({ kind: 'drumHit', bits: 1 << bit, gain: 1 })
    },
    hold(name) {
      const def = THROWS.find(t => t.name === name)
      if (def === undefined) throw new Error(`bender has no throw "${name}"`)
      held.set(name, def.push(live()))
      send()
      return () => {
        held.delete(name)
        send()
      }
    },
    kicks: () => board.drumLevel > 0 && asMask(board.drumKick) !== 0,
    hash: () => boardHash('', board),
  }
}
