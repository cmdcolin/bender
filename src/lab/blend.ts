// The board partway between two others, for a page turned by hand and left
// anywhere along the way. A morph between looks cuts every pattern and mode at
// its midpoint; a page can be held there, so here the change is spread out.
//
// - A knob travels along its own slider.
// - A pattern changes one step at a time, and a memory one note at a time.
// - A stage only one board plays fades, wearing that board's settings for as
//   long as it can be heard. The two boards' stages overlap in the middle.
// - A bend only one board has fades to nothing before the chain changes over
//   at the middle, since a bend leaves the chain without a fade of its own.
// - A patch wire that moves is turned down, moved, and turned up again.

import { CONTROL_KEYS, type ControlKey, type Controls } from '../controls.ts'
import { DRUM_VOICES, STEPS, stepBit } from '../drums.ts'
import { hash01 } from '../dsp/arc.ts'
import { seqFlagBit } from '../tune.ts'
import {
  BENDS,
  BEND_SLOT_KEYS,
  CUT_KEYS,
  OWNER_BY_KEY,
  sliderFor,
} from '../ui/controls/index.ts'
import { fromPos, toPos } from '../ui/slider-scale.ts'
import { EXPERIMENTS, muteOf } from './experiments.ts'

/** How far along a stage only the first board plays is gone, and a stage only
    the second plays starts. */
const GONE_BY = 0.7
const IN_FROM = 0.3
const MIDDLE = 0.5

// Where along the way things change over, so none does at either end.
const FIRST_CHANGE = 0.12
const LAST_CHANGE = 0.88

type Read = (a: Controls, b: Controls, t: number) => number

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

const seedOf = (name: string) =>
  Array.from(name).reduce((h, ch) => Math.imul(h, 31) + ch.charCodeAt(0), 7)

/** Where along the way the `n`th thing of its kind changes over. */
const changesAt = (kind: string, n = 0) =>
  FIRST_CHANGE + (LAST_CHANGE - FIRST_CHANGE) * hash01(n, seedOf(kind))

const flip =
  (key: ControlKey, at: number): Read =>
  (a, b, t) =>
    t < at ? a[key] : b[key]

const travel = (key: ControlKey): Read => {
  const def = sliderFor(key)
  return (a, b, t) => {
    if (a[key] === b[key]) return a[key]
    const from = toPos(def, a[key])
    return fromPos(def, from + (toPos(def, b[key]) - from) * t)
  }
}

const mask =
  (
    key: ControlKey,
    bit: (step: number) => number,
    at: readonly number[],
  ): Read =>
  (a, b, t) =>
    at.reduce(
      (out, when, s) => out | ((t < when ? a[key] : b[key]) & bit(s)),
      0,
    )

const steps = (kind: string, from = 0) =>
  Array.from({ length: STEPS }, (_, s) => changesAt(kind, from + s))

// The rows of steps held as bits. A voice's three rows share their steps, so a
// step changes whole.
const MASKS = new Map<ControlKey, Read>([
  ...DRUM_VOICES.flatMap(v => {
    const at = steps(v.key)
    return [v.key, v.maybe, v.ghost].map(
      k => [k, mask(k, stepBit, at)] as const,
    )
  }),
  ...(['drumAccent', 'drumThrow'] as const).map(
    k => [k, mask(k, stepBit, steps(k))] as const,
  ),
  ...(
    [
      ['monoSeqAccentLo', 'monoSeqStep', 0],
      ['monoSeqAccentHi', 'monoSeqStep', STEPS],
      ['monoSeqSlideLo', 'monoSeqStep', 0],
      ['monoSeqSlideHi', 'monoSeqStep', STEPS],
      ['leadSeqAccentLo', 'leadSeqStep', 0],
      ['leadSeqAccentHi', 'leadSeqStep', STEPS],
      ['leadSeqSlideLo', 'leadSeqStep', 0],
      ['leadSeqSlideHi', 'leadSeqStep', STEPS],
    ] as const
  ).map(
    ([k, lane, from]) => [k, mask(k, seqFlagBit, steps(lane, from))] as const,
  ),
])

// The rows held a control to a step. The toy's chord lanes go with its melody.
const LANES: Readonly<Record<string, string>> = {
  tuneStep: 'tuneStep',
  tuneStackA: 'tuneStep',
  tuneStackB: 'tuneStep',
  monoSeqStep: 'monoSeqStep',
  leadSeqStep: 'leadSeqStep',
  drumRatchet: 'drumCell',
  drumNudge: 'drumCell',
  drumRetrig: 'drumCell',
  drumEvent: 'drumCell',
  drumStepCond: 'drumCell',
  talkPh: 'talkPh',
  modLaneA: 'modLaneA',
  modLaneB: 'modLaneB',
}

function stepRead(key: ControlKey): Read | undefined {
  const [, name = '', n] = /^(.*?)(\d+)$/.exec(key) ?? []
  const lane = Object.hasOwn(LANES, name) ? LANES[name] : undefined
  return lane === undefined ? undefined : flip(key, changesAt(lane, Number(n)))
}

const WIRES = [
  ['mod0Src', 'mod0Dest', 'mod0Depth'],
  ['mod1Src', 'mod1Dest', 'mod1Depth'],
  ['mod2Src', 'mod2Dest', 'mod2Depth'],
  ['mod3Src', 'mod3Dest', 'mod3Depth'],
] as const

/** Out over the first part of the way, or in over the last. */
const out = (t: number, by: number) => clamp01(1 - t / by)
const into = (t: number, from: number) => clamp01((t - from) / (1 - from))

const SLOTS = new Set<ControlKey>(BEND_SLOT_KEYS)
const BEND_GROUPS = new Set<string>(BENDS.map(b => b.group))

/** The groups playing on each board, and the knobs a pad may be moving on
    either, which can differ while the boards agree. */
export interface BlendOf {
  playsA: ReadonlySet<string>
  playsB: ReadonlySet<string>
  moved: readonly ControlKey[]
}

/** What each knob that differs reads along the way from board `a` to `b`. */
export function planBlend(a: Controls, b: Controls, of: BlendOf) {
  const reads = new Map<ControlKey, Read>()
  const differ = new Set<ControlKey>([
    ...CONTROL_KEYS.filter(k => a[k] !== b[k]),
    ...of.moved,
  ])

  for (const key of differ) {
    reads.set(
      key,
      SLOTS.has(key)
        ? flip(key, MIDDLE)
        : (MASKS.get(key) ??
            stepRead(key) ??
            (CUT_KEYS.has(key)
              ? flip(key, changesAt(OWNER_BY_KEY.get(key) ?? key))
              : travel(key))),
    )
  }

  for (const e of EXPERIMENTS) {
    const inA = of.playsA.has(e.group)
    if (inA === of.playsB.has(e.group)) continue
    const bend = BEND_GROUPS.has(e.group)
    const gone = bend ? MIDDLE : GONE_BY
    const from = bend ? MIDDLE : IN_FROM
    const turns = inA ? gone : from
    // The beat and the tune drive other machines from a fader that is down, so
    // their settings change over the way everything else does.
    if (!e.bed)
      for (const key of differ)
        if (OWNER_BY_KEY.get(key) === e.group) reads.set(key, flip(key, turns))
    const mute = muteOf(e)
    if (mute) reads.set(mute, flip(mute, turns))
    const { level } = e
    reads.set(
      level,
      inA
        ? (x, y, t) => (t < gone ? x[level] * out(t, gone) : y[level])
        : (x, y, t) => (t < from ? x[level] : y[level] * into(t, from)),
    )
  }

  for (const [src, dest, depth] of WIRES) {
    if (a[src] === b[src] && a[dest] === b[dest]) continue
    const only = a[src] === 0 ? 'b' : b[src] === 0 ? 'a' : undefined
    const gone = only === 'a' ? GONE_BY : MIDDLE
    const from = only === 'b' ? IN_FROM : MIDDLE
    const turns = only === 'a' ? gone : from
    reads.set(src, flip(src, turns))
    reads.set(dest, flip(dest, turns))
    reads.set(depth, (x, y, t) =>
      t < turns ? x[depth] * out(t, gone) : y[depth] * into(t, from),
    )
  }

  /** The knobs that differ, `t` of the way from `x` to `y`: the two boards, or
      the two with their moves laid over them. */
  return (x: Controls, y: Controls, t: number): Partial<Controls> => {
    const patch: Partial<Controls> = {}
    for (const [key, read] of reads)
      patch[key] = t <= 0 ? x[key] : t >= 1 ? y[key] : read(x, y, t)
    return patch
  }
}

export type Blend = ReturnType<typeof planBlend>
