import {
  DEFAULT_CONTROLS,
  type ControlKey,
  type Controls,
} from '../../controls.ts'
import { LANE_KEYS } from '../../lanes.ts'
import {
  BENDS,
  BEND_SLOT_KEYS,
  choiceValue,
  sliderFor,
  snapToStep,
} from '../../ui/controls/index.ts'
import { fromPos, toPos } from '../../ui/slider-scale.ts'

// A combination: one patch over several stages, and a pad that moves many of
// its knobs at once. An author fills in a `Wild` and adds it to the list in
// the file for its genre beside this one; wild.test.ts then plays it.

/** How a knob follows its axis. `even` moves all the way along, `early` does
    most of its travel in the first half, `late` in the second, and `end` stays
    put until the last third. */
export type Curve = 'even' | 'early' | 'late' | 'end'

/** A knob, where it stands at the axis's low end, where at its high end, and
    how it gets there. The travel is the knob's own, so a pitch moves by
    octaves and a choice steps through its list. */
export type Move = readonly [
  key: ControlKey,
  from: number,
  to: number,
  curve?: Curve,
]

/** One axis of the pad. The puck's place is read back off the first move, so
    that one runs `even`, `early` or `late` over a knob with no choices. */
export interface Axis {
  /** What it does to the sound, in a word or two. */
  name: string
  moves: readonly [Move, ...Move[]]
}

export interface Wild {
  /** Lower-case letters and digits, and no stage's id. It goes in links. */
  id: string
  name: string
  /** One plain sentence on what happens. */
  blurb: string
  /** The ids of the stages it runs, as experiments.ts has them, in the order
      the sound meets them. Every stage the board or the pad turns on, and no
      other. */
  stages: readonly string[]
  /** The board it starts on. Anything left out is at stock, which has Plinky
      playing and the kit's pattern empty. Leaves out the knobs the pad moves,
      and `outGain`, here and on the axes: that is the reader's own volume. */
  board: Partial<Controls>
  /** Calm at the left, out of control at the right. */
  across: Axis
  /** Calm at the bottom, out of control at the top. */
  up: Axis
  /** Where the puck starts, each 0 to 1. */
  start: readonly [x: number, y: number]
  /** A round the pad plays from the moment it opens, in bars of the kit. */
  move?: {
    places: readonly (readonly [x: number, y: number])[]
    bars: number
  }
  /** The throws beside the pad, by name. */
  throws: readonly string[]
}

export interface WildShelf {
  name: string
  wilds: readonly Wild[]
}

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

const END_FROM = 2 / 3

const BEND: Record<Curve, (t: number) => number> = {
  even: t => t,
  early: t => 1 - (1 - t) ** 2,
  late: t => t * t,
  end: t => clamp01((t - END_FROM) / (1 - END_FROM)),
}

const UNBEND: Record<Curve, (k: number) => number> = {
  even: k => k,
  early: k => 1 - Math.sqrt(1 - k),
  late: k => Math.sqrt(k),
  end: k => END_FROM + k * (1 - END_FROM),
}

function valueAt([key, from, to, curve = 'even']: Move, t: number): number {
  const def = sliderFor(key)
  const a = toPos(def, from)
  const b = toPos(def, to)
  const v = fromPos(def, a + (b - a) * BEND[curve](clamp01(t)))
  return def.choices ? snapToStep(def, v) : v
}

/** Every knob the axis moves, `t` of the way along it. */
export const axisPatch = (axis: Axis, t: number): Partial<Controls> =>
  Object.fromEntries(axis.moves.map(m => [m[0], valueAt(m, t)]))

/** Every knob the pad moves, with the puck at `x`, `y`. */
export const wildPatch = (
  w: Wild,
  x: number,
  y: number,
): Partial<Controls> => ({
  ...axisPatch(w.across, x),
  ...axisPatch(w.up, y),
})

/** How far along an axis the board has it, off the axis's first knob. */
export function axisAt(axis: Axis, c: Controls): number {
  const [key, from, to, curve = 'even'] = axis.moves[0]
  const def = sliderFor(key)
  const a = toPos(def, from)
  const b = toPos(def, to)
  return UNBEND[curve](clamp01((toPos(def, c[key]) - a) / (b - a)))
}

/** The whole board with the puck at `x`, `y`. */
export const wildBoard = (
  w: Wild,
  [x, y]: readonly [number, number] = w.start,
): Controls => ({ ...DEFAULT_CONTROLS, ...w.board, ...wildPatch(w, x, y) })

/** The bends on the chain, by their panel names, in the order the sound meets
    them. Up to six; the slots left over are empty. */
export const chain = (...groups: string[]): Partial<Controls> => {
  if (groups.length > BEND_SLOT_KEYS.length)
    throw new Error(`the chain holds ${BEND_SLOT_KEYS.length} bends`)
  return Object.fromEntries(
    BEND_SLOT_KEYS.map((k, i) => {
      const at = BENDS.findIndex(b => b.group === groups[i])
      if (groups[i] !== undefined && at < 0)
        throw new Error(`no bend named ${groups[i]}`)
      return [k, at + 1]
    }),
  )
}

const WIRES = [
  ['mod0Src', 'mod0Dest', 'mod0Depth'],
  ['mod1Src', 'mod1Dest', 'mod1Depth'],
  ['mod2Src', 'mod2Dest', 'mod2Depth'],
  ['mod3Src', 'mod3Dest', 'mod3Depth'],
] as const

/** Up to four patch-bay wires: a source, a destination and a depth from -2 to
    2, both ends by the names the Patch bay panel lists. */
export const wires = (
  ...list: (readonly [source: string, into: string, depth: number])[]
): Partial<Controls> => {
  if (list.length > WIRES.length)
    throw new Error(`the bay has ${WIRES.length} wires`)
  return Object.fromEntries(
    list.flatMap(([source, into, depth], i) => {
      const [src, dest, amount] = WIRES[i]!
      return [
        [src, choiceValue('mod0Src', source)],
        [dest, choiceValue('mod0Dest', into)],
        [amount, depth],
      ]
    }),
  )
}

/** Lane A, one value a kit step from -12 to 12, for a wire to pick up. */
export const laneA = (...values: number[]): Partial<Controls> => {
  const keys = LANE_KEYS[0]
  if (values.length > keys.length)
    throw new Error(`a lane holds ${keys.length} steps`)
  return {
    ...Object.fromEntries(values.map((v, i) => [keys[i]!, v])),
    modLaneALen: values.length,
  }
}
