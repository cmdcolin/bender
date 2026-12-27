import {
  CONTROL_KEYS,
  DEFAULT_CONTROLS,
  type ControlKey,
  type Controls,
} from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { bendId, seatFor } from './bendSlots.ts'
import { keyOf, type CardStage } from './cards.ts'
import {
  bendAt,
  BEND_SLOT_KEYS,
  BENDS,
  choiceValue,
  GROUPS,
  sliderFor,
} from './controls/index.ts'
import { MEMORY_FAULTS } from './controls/monoCard.ts'
import { audibleLevel, chasedBy, CUTS, type CutDef } from './presets/cuts.ts'
import { levelOf, muteOf } from './stageLevels.ts'

/** A bend on a toggle switch, the way a bent toy has them drilled into its
    case. It writes only its own wires, so switches on one machine stack, and
    switching it off puts back what those wires held before. */
export interface BendSwitch {
  id: string
  stage: string
  name: string
  blurb: string
  patch: Partial<Controls>
  /** The stage it brings up to be heard, where that is not the one it sits on. */
  brings?: string
  /** Left off the case while the board has nothing for it to reach. */
  reaches?: (c: Controls) => boolean
}

type Pin = [name: string, blurb: string, patch: Partial<Controls>]

// Settings that move the toy by at least its own level on a lone melody. Voice
// XOR, Divider cascade, Ghost keys and Output on divider moved it by nothing
// there: they need a chord.
const PLINKY_PINS: Pin[] = [
  [
    'plays itself',
    'The output pin presses its own keys: play one note and the toy carries on without you',
    { chipOutKeys: choiceValue('chipOutKeys', 'C2') },
  ],
  [
    'tune in static',
    'Every pitch divider runs as a noise register, so each note is a colour of hiss',
    { chipLfsr: 1 },
  ],
  [
    'notes sink',
    'The divider latches leak, so each note chirps down into a 27 Hz buzz',
    { chipDivLeak: 1 },
  ],
  [
    'crashes',
    'Static knocks the chip into running its own tune as code, until the watchdog restarts it',
    { chipCrash: 1 },
  ],
  [
    'speeds up and dies',
    'The output charges the clock, so the tune climbs into hiss, cuts out and starts again',
    { chipPump: 1 },
  ],
  [
    'sync scream',
    'A free oscillator resets every note part way through its cycle',
    { chipHardSync: 1 },
  ],
  [
    'shakes itself',
    'The output leaks onto the clock pin, so the sound modulates its own pitch and tempo',
    { chipCrosstalk: 1 },
  ],
  [
    'staircase',
    'A latch on the output holds each level too long, and the tune turns to coarse sub-octaves',
    { chipHold: 0.8 },
  ],
]

const cardPins = (stage: CardStage): Pin[] => {
  const k = (suffix: Parameters<typeof keyOf>[1]) => keyOf(stage, suffix)
  return [
    [
      'folds up',
      'The filter’s input folds the wave over instead of clipping it, into sub-octaves and bursts of noise',
      { [k('Fold')]: 1 },
    ],
    [
      'tears its own pitch',
      'The output bends its own oscillators, so a loud note rips into noise',
      { [k('LoopPitch')]: 0.6 },
    ],
    [
      'never lets go',
      'The contour capacitors are forty times too big, so notes swell and smear into one',
      { [k('Cap')]: 40 },
    ],
    [
      'chokes itself',
      'A loud note shuts its own gate, so a held key stutters',
      { [k('Choke')]: 0.8 },
    ],
    [
      'wrong keys',
      'One bit of the key converter is dead, so some keys play a different note',
      { [k('DacBit')]: choiceValue(k('DacBit'), 'b2 +4') },
    ],
    [
      'slow thuds',
      'The output holds its own oscillators at the start of their cycle',
      { [k('LoopSync')]: 1 },
    ],
  ]
}

const pins = (stage: string, list: Pin[]): BendSwitch[] =>
  list.map(([name, blurb, patch]) => ({
    id: `${stage}: ${name}`,
    stage,
    name,
    blurb,
    patch,
  }))

const playsMemory = (on: ControlKey) => (c: Controls) => c[on] === 1
const audibleMachine = (c: Controls, stage: string) => {
  const level = levelOf(stage)
  const mute = muteOf(stage)
  return !!level && c[level] > 0 && !(mute && c[mute] > 0.5)
}
/** The machine Growler's memory plays, by its Plays on choice. */
const bassPlays = (c: Controls) =>
  sliderFor('monoSeqTo').choices![Math.round(c.monoSeqTo)]!

/** What a cut needs on the board to be heard, where that can be read off it. */
function reachOf({ group, part, patch }: CutDef): BendSwitch['reaches'] {
  if (part === MEMORY_FAULTS)
    return playsMemory(group === 'Howler' ? 'leadSeqOn' : 'monoSeqOn')
  const chased = chasedBy(patch)
  if (chased) return c => audibleMachine(c, chased)
  if (patch.rackTune === choiceValue('rackTune', 'Howler'))
    return c => c.leadSeqOn === 1 && audibleMachine(c, 'Howler')
  if (patch.rackTune !== undefined)
    return c => c.monoSeqOn === 1 && audibleMachine(c, bassPlays(c))
  if (patch.fmWaveRam !== undefined) return c => audibleMachine(c, 'Clatter')
  return undefined
}

export const BEND_SWITCHES: readonly BendSwitch[] = [
  ...pins('Plinky', PLINKY_PINS),
  ...pins('Growler', cardPins('Growler')),
  ...pins('Howler', cardPins('Howler')),
  ...CUTS.map(cut => {
    const reaches = reachOf(cut)
    // Chaos osc has no case, so the machine it hunts wears the switch.
    const chased = chasedBy(cut.patch)
    const stage = chased ?? cut.group
    const name = chased ? 'hunted' : cut.name
    return {
      id: `${stage}: ${name}`,
      stage,
      name,
      ...(chased && { brings: cut.group }),
      blurb: cut.blurb,
      patch: cut.patch,
      ...(reaches && { reaches }),
    }
  }),
]

/** The effects over the whole mix that have bends to switch. */
export const MIX_STAGES: readonly string[] = BENDS.map(b => b.group).filter(
  group => BEND_SWITCHES.some(s => s.stage === group),
)

// The ones on the case before anyone asks for more: the biggest change to a
// machine playing alone, in level, brightness or noise, and unlike each other.
const FRONT: Record<string, readonly string[]> = {
  Plinky: ['hunted', 'plays itself', 'tune in static', 'notes sink'],
  Clatter: ['hunted', 'folded blat', 'the kit mirrored', 'kick on every step'],
  Glint: [
    'hunted',
    'every hit becomes the wave',
    'a sine in shreds',
    'drops into the bass',
  ],
  Parlor: ['hunted', 'folded over', 'grains of itself', 'the top bit sticks'],
  Prattle: ['hunted', 'drone', 'howl', 'whisper'],
  Growler: ['hunted', 'folds up', 'tears its own pitch', 'never lets go'],
  Howler: ['hunted', 'folds up', 'tears its own pitch', 'never lets go'],
  Crusher: ['every word backwards'],
  Clipper: ['pin 7 screams', 'blown cone'],
  Codec: ['endless climb'],
  'Glitch buffer': ['slivers in the wrong order', 'shredded'],
  Radio: ['whistling drums'],
  TV: ['drums hold a note', 'the picture rolls'],
  'Rack verb': ['writes Howler’s tune', 'writes Growler’s bass line'],
}
const FRONT_COUNT = 4

/** The switches for some stages, wildest first, and how many of them sit on
    the case before the rest are asked for. */
export function switchesFor(stages: readonly string[]): {
  all: readonly BendSwitch[]
  front: number
} {
  const mine = BEND_SWITCHES.filter(s => stages.includes(s.stage))
  const first = stages.flatMap(stage =>
    (FRONT[stage] ?? []).flatMap(name =>
      mine.filter(s => s.stage === stage && s.name === name),
    ),
  )
  return {
    all: [...first, ...mine.filter(s => !first.includes(s))],
    front: first.length > 0 ? first.length : FRONT_COUNT,
  }
}

const keysOf = (patch: Partial<Controls>) =>
  CONTROL_KEYS.filter(k => k in patch)

const WIRES = new Map(
  BEND_SWITCHES.map(s => [
    s.id,
    keysOf(s.patch).map(k => [k, s.patch[k]!] as const),
  ]),
)

const wired = (s: BendSwitch, c: Controls) =>
  WIRES.get(s.id)!.every(([k, v]) => c[k] === v)

// Some bends are another one with more wires. With the bigger one on, the
// smaller is part of it and not a second bend.
const BIGGER = new Map(
  BEND_SWITCHES.map(s => [
    s.id,
    BEND_SWITCHES.filter(
      o =>
        o.stage === s.stage &&
        WIRES.get(o.id)!.length > WIRES.get(s.id)!.length &&
        WIRES.get(s.id)!.every(([k, v]) => o.patch[k] === v),
    ),
  ]),
)

export const isOn = (s: BendSwitch, c: Controls) =>
  wired(s, c) && !BIGGER.get(s.id)!.some(o => wired(o, c))

export const anyOn = (c: Controls) => BEND_SWITCHES.some(s => wired(s, c))

export const switchedOn = (c: Controls) => BEND_SWITCHES.filter(s => isOn(s, c))

/** What it takes to hear the stage: a level or a mix off zero, its mute or
    bypass off, and for an effect a place in the chain. */
function audible(c: Controls, stage: string): Partial<Controls> {
  const level = GROUPS.find(g => g.name === stage)?.sliders.find(
    s => s.role === 'level' || s.role === 'mix',
  )
  const mute = muteOf(stage)
  return {
    ...(level &&
      c[level.key] === level.min && {
        [level.key]: audibleLevel(stage),
      }),
    ...(mute && { [mute]: 0 }),
    ...(bendId(stage) > 0 && seatFor(c, stage)),
  }
}

// What each lit switch wrote over, and what bringing its stage up wrote over:
// the control, what it held and what went in. A control that no longer holds
// what went in has been moved since, and stays where it is. Swapped whole on
// every change, so a step back can bring back the one its board was made with.
type Was = readonly (readonly [key: ControlKey, was: number, wrote: number])[]
let before: ReadonlyMap<string, Was> = new Map()

const note = (id: string, was: Was) => {
  const next = new Map(before)
  if (was.length > 0) next.set(id, was)
  else next.delete(id)
  before = next
}

const diff = (from: Controls, to: Controls): Was =>
  CONTROL_KEYS.filter(k => from[k] !== to[k]).map(k => [k, from[k], to[k]])

const standing = (c: Controls, id: string) =>
  (before.get(id) ?? []).filter(([k, , wrote]) => c[k] === wrote)

/** Records a write, keeping what an earlier one put in that still stands. */
function remember(id: string, from: Controls, to: Controls, earlier: Was) {
  const wrote = diff(from, to)
  const again = new Set(wrote.map(([k]) => k))
  note(id, [...earlier.filter(([k]) => !again.has(k)), ...wrote])
}

function putBack(c: Controls, id: string): Controls {
  const next = { ...c }
  for (const [k, was] of standing(c, id)) next[k] = was
  note(id, [])
  return next
}

function without(c: Controls, s: BendSwitch): Controls {
  const back = putBack(c, s.id)
  // A bend a link or a panel switched on has nothing remembered, and a
  // remembered value that is the bend itself would leave it on.
  if (wired(s, back))
    for (const [k] of WIRES.get(s.id)!) back[k] = DEFAULT_CONTROLS[k]
  return back
}

const broughtUp = (s: BendSwitch) => s.brings ?? s.stage

/** The switches on that keep a stage up. */
const litOn = (c: Controls, stage: string) =>
  BEND_SWITCHES.filter(s => broughtUp(s) === stage && isOn(s, c))

/** The board with a switch off. The stage goes quiet again with its last
    switch, if a switch is what brought it up. */
export function flipOff(c: Controls, s: BendSwitch): Controls {
  const remembered = standing(c, s.id).length > 0
  const next = without(c, s)
  const up = broughtUp(s)
  if (litOn(next, up).length > 0) return next
  const back = putBack(next, up)
  // Off a link or the panel there is nothing remembered, and the stage the bend
  // brought up would play on by itself.
  const level = s.brings && levelOf(s.brings)
  if (level && !remembered && back[level] === audibleLevel(up)) back[level] = 0
  return back
}

/** With every slot in the chain busy, the bends on the effect that has to give
    up its place come off first, so what sat there before them is what comes
    back. */
function madeRoom(c: Controls, stage: string): Controls {
  const seat = bendId(stage) > 0 ? seatFor(c, stage) : {}
  const slot = BEND_SLOT_KEYS.find(k => k in seat)
  const sitting = slot && bendAt(c[slot])
  return sitting ? litOn(c, sitting.group).reduce(flipOff, c) : c
}

/** The board with a switch on, and off any other that needs the same wire. */
export function flipOn(c: Controls, s: BendSwitch): Controls {
  const wires = new Set(WIRES.get(s.id)!.map(([k]) => k))
  const up = broughtUp(s)
  const room = madeRoom(c, up)
  // A knob turned on a lit bend puts its light out and leaves its other wires
  // in. They are still this switch's to take back out.
  const left = standing(room, s.id)
  const raisedBefore =
    left.length > 0 || litOn(room, up).length > 0 ? standing(room, up) : []
  const clear = BEND_SWITCHES.filter(
    o =>
      o.id !== s.id &&
      isOn(o, room) &&
      WIRES.get(o.id)!.some(([k]) => wires.has(k)),
  ).reduce(without, room)
  const bent = { ...clear, ...s.patch }
  remember(s.id, clear, bent, left)
  const heard = { ...bent, ...audible(bent, up) }
  remember(up, bent, heard, raisedBefore)
  return heard
}

export const flip = (c: Controls, s: BendSwitch) =>
  isOn(s, c) ? flipOff(c, s) : flipOn(c, s)

export const allOff = (c: Controls) => switchedOn(c).reduce(flipOff, c)

const memories = new WeakMap<Controls, ReadonlyMap<string, Was>>()
engine.stepped.subscribe(() => {
  const step = engine.stepped.get()
  if (!step) return
  memories.set(step.left, before)
  before = memories.get(step.to) ?? before
})

/** Presses switches on the live board, as one step of undo that takes back what
    they remember too. */
export function pressSwitches(change: (c: Controls) => Controls) {
  const was = before
  memories.set(engine.press(change), was)
}

const THROWN = 3

/** Every switch off, then three at random: at most one a stage, off the
    machines in `heard` and the effects over the mix. A bend that would push an
    earlier one of the three out of the chain is passed over. */
export function throwThree(
  c: Controls,
  heard: readonly string[],
  rand: () => number,
): Controls {
  let next = allOff(c)
  let thrown = 0
  const stages = [...new Set(BEND_SWITCHES.map(s => s.stage))].filter(
    stage => MIX_STAGES.includes(stage) || heard.includes(stage),
  )
  while (thrown < THROWN && stages.length > 0) {
    const [stage] = stages.splice(Math.floor(rand() * stages.length), 1)
    const pool = BEND_SWITCHES.filter(
      s => s.stage === stage && (!s.reaches || s.reaches(next)),
    )
    const dealt = pool[Math.floor(rand() * pool.length)]
    if (!dealt) continue
    const was = before
    const bent = flipOn(next, dealt)
    if (switchedOn(bent).length > thrown) {
      next = bent
      thrown++
    } else before = was
  }
  return next
}
