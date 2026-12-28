// The lab for a script running in the page, beside `window.bender`: an agent
// or a console reads the stage on screen and plays it the way the page's own
// buttons do. Each verb takes a stage or a combination by id or by name and
// falls back to the one on screen.

import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { formatValue } from '../ui/slider-scale.ts'
import { THROWS } from '../ui/throws.ts'
import { view, viewOf } from '../ui/view.ts'
import { carried, toggleCarried } from './carried.ts'
import {
  ENTRIES,
  isStick,
  isWild,
  nameOf,
  othersOf,
  padAt,
  padPatch,
  padsOf,
  stagesOf,
  type Entry,
  type Pad,
  type PadAt,
} from './entries.ts'
import { EXPERIMENTS, presetsFor, type Experiment } from './experiments.ts'
import {
  allOff,
  entryFromHash,
  holdWithout,
  labHash,
  letGoWithout,
  onPad,
  openEntry,
  play,
  putBack,
  settle,
  startOver,
  switchStage,
  switchedOn,
  wildUp,
  withoutOf,
} from './open.ts'
import {
  freeKnobs,
  loopStates,
  stopAllLoops,
  stopLoop,
  sweep,
} from './padLoops.ts'
import { bookAt, riffleTo, roam } from './pages.ts'
import { STICKS, sticksOf } from './sticks.ts'
import { boardOf, turn } from './turn.ts'
import { WILDS, WILD_SHELVES } from './wild/index.ts'

import type { Controls } from '../controls.ts'
import type { Axis } from './wild/wild.ts'

export const LAB_PREFACE =
  'benderLab scripts the play view: read benderLab.help.'

const HELP = `window.benderLab plays the play view, beside window.bender. Verbs take an id and default to what is on screen.
- stages() lists the combinations (several stages, one pad), then the stages. stage() describes one.
- open('crusher') brings a stage in. open('eatsitself') turns to a combination's board and keeps yours; back() returns to yours.
- turn(3.5, 4) goes through the combinations to halfway from the fourth to the fifth, in 4 s, and stays. roam(true) keeps turning.
- carry('clatter') takes a stage along to every combination; carry('clatter', false) ends it.
- on('comb'), off('comb'), allOff() switch stages.
- pad(0.2, 0.9, 4) moves the puck, each axis 0 to 1, over 4 s.
- pad(x, y, s, 'lostplace') moves a small pad, of stage().pads.
- sweep([[0.1, 0.2], [0.9, 0.8]], { bars: 2 }, 'wraith') plays a pad round those places. moves() lists them; still() stops them.
- hold('spin', 2000) holds a throw 2 s; hold('without') takes the effects out.
- preset('name'), startOver(), play(), link().`

const WITHOUT = 'without'
const HOLD_MS = [100, 8000] as const
const SWEEP_MS = [200, 120_000] as const
const PRESET_MORPH_S = 0.3

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

const onScreen = () =>
  viewOf(location.hash) === 'play' ? entryFromHash(location.hash) : onPad()

function entryNamed(name?: string): Entry {
  if (name === undefined) return onScreen()
  const asked = squash(String(name))
  const e = ENTRIES.find(x => x.id === asked || squash(nameOf(x)) === asked)
  if (!e)
    throw new Error(
      `no stage named '${name}'; stages: ${EXPERIMENTS.map(x => x.id).join(', ')}; combinations: ${ENTRIES.filter(
        isWild,
      )
        .map(x => x.id)
        .join(', ')}`,
    )
  return e
}

function stageNamed(name: string | undefined, verb: string): Experiment {
  const e = entryNamed(name)
  if (isWild(e))
    throw new Error(
      `${e.name} is a combination, and ${verb} takes one stage: ${e.stages.join(', ')}`,
    )
  return e
}

const round = (v: number) => Math.round(v * 1000) / 1000

const moved = (axis: Axis, c: Controls, at: number) => ({
  label: axis.name,
  at: round(at),
  moves: axis.moves.map(([key]) => {
    const def = sliderFor(key)
    return { key, label: def.label, value: formatValue(def, c[key]) }
  }),
})

/** The pad's two axes as the board has them. */
function axes(e: Pad, c: Controls) {
  const at: PadAt = padAt(e, c)
  if (isWild(e) || isStick(e))
    return { x: moved(e.across, c, at.x), y: moved(e.up, c, at.y) }
  const knob = (i: 0 | 1, to: number) => {
    const def = sliderFor(e.pad[i])
    return {
      key: def.key,
      label: def.label,
      value: formatValue(def, c[def.key]),
      at: round(to),
    }
  }
  return { x: knob(0, at.x), y: knob(1, at.y) }
}

const on = (e: Entry, c: Controls) =>
  isWild(e) ? wildUp.get()?.id === e.id : e.bed === true || switchedOn(e, c)

const shelfOf = (e: Entry) =>
  isWild(e) ? WILD_SHELVES.find(s => s.wilds.includes(e))?.name : e.shelf

function describe(e: Entry) {
  const c = engine.controls.get()
  const presets = isWild(e) ? [] : presetsFor(e)
  return {
    id: e.id,
    name: nameOf(e),
    kind: isWild(e) ? 'combination' : e.kind,
    shelf: shelfOf(e),
    does: e.blurb,
    onScreen: e === onScreen(),
    on: on(e, c),
    ...(isWild(e)
      ? { stages: [...stagesOf(e).map(s => s.id), ...othersOf(e)] }
      : { level: e.level }),
    // Between two pages each has a board of its own.
    pad: axes(e, boardOf(e) ?? c),
    ...(!isWild(e) &&
      sticksOf(e.id).length > 0 && {
        pads: padsOf(e).map(p => ({
          id: p.id,
          name: p.words?.name ?? e.group,
          ...axes(p, c),
          move: loopStates.get().get(p.id) ?? 'idle',
        })),
      }),
    throws: [...e.throws, WITHOUT],
    presets: presets.map(p => p.name),
    preset: presets.find(p => p.stands(c))?.name ?? '',
    move: loopStates.get().get(e.id) ?? 'idle',
  }
}

/** A pad by its name: a stage's or a combination's own, or a small one. */
function padNamed(name?: string): Pad {
  const asked = squash(String(name))
  const stick = STICKS.find(
    s => s.id === asked || squash(s.words.name) === asked,
  )
  return stick ?? entryNamed(name)
}

function place(v: unknown, name: string): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  if (typeof n !== 'number' || Number.isNaN(n))
    throw new Error(`pad takes ${name} as a number from 0 to 1`)
  return Math.min(Math.max(n, 0), 1)
}

function unbedded(e: Experiment, verb: string) {
  if (e.bed)
    throw new Error(
      `${e.group} is the bed every stage plays over and has no switch; ${verb} takes ${EXPERIMENTS.filter(
        x => !x.bed,
      )
        .map(x => x.id)
        .join(', ')}`,
    )
}

const holds = new Map<string, ReturnType<typeof setTimeout>>()

export const labApi = {
  help: HELP,

  stages() {
    const c = engine.controls.get()
    const shown = onScreen()
    return ENTRIES.map(e => ({
      id: e.id,
      name: nameOf(e),
      kind: isWild(e) ? 'combination' : e.kind,
      shelf: shelfOf(e),
      on: on(e, c),
      onScreen: e === shown,
    }))
  },

  stage(name?: string) {
    return describe(entryNamed(name))
  },

  open(name: string) {
    const e = entryNamed(name)
    // Brought in here as well as by the page's own hash handler, so what
    // comes back already describes the stage as it will stand.
    openEntry(e, true)
    location.hash = labHash(e.id)
    // From the bench, the address would be followed as a link somebody pasted,
    // and its board, caught part way through the turn, laid over this one.
    view.set('play')
    return describe(e)
  },

  /** The board, the moves and the stage from before a combination. */
  back() {
    if (!wildUp.get())
      throw new Error('no combination is up, so the board is already yours')
    putBack()
    return describe(onScreen())
  },

  /** Opens the book of combinations at a place, gliding there if asked. */
  turn(to?: number, seconds = 0) {
    if (to !== undefined) {
      const at = Number(to)
      if (!(at >= 0 && at <= WILDS.length - 1))
        throw new Error(
          `turn takes a place from 0 to ${WILDS.length - 1}, such as 3.5`,
        )
      riffleTo(at, Number(seconds) || 0)
    }
    const t = turn.get()
    return {
      place: round(bookAt() ?? -1),
      goingTo: to ?? null,
      between: t ? [nameOf(t.left.e), nameOf(t.right.e)] : null,
      page: nameOf(onPad()),
    }
  },

  /** Has the pages turn on their own, or stops them where they are. */
  roam(go = true) {
    if (go && !wildUp.get())
      throw new Error('roam turns the combinations; open one first')
    roam(go)
    return { roaming: go }
  },

  /** Takes a stage along to every combination, or leaves it to each again. */
  carry(name?: string, along = true) {
    const e = stageNamed(name, 'carry')
    if (carried.get().has(e.id) !== along) toggleCarried(e)
    return { carried: [...carried.get()] }
  },

  on(name?: string) {
    const e = stageNamed(name, 'on')
    unbedded(e, 'on')
    switchStage(e, true)
    return describe(e)
  },

  off(name?: string) {
    const e = stageNamed(name, 'off')
    unbedded(e, 'off')
    switchStage(e, false)
    return describe(e)
  },

  allOff() {
    allOff()
    return labApi.stages().filter(s => s.on && s.kind !== 'combination')
  },

  pad(x: number, y: number, seconds = 0, name?: string) {
    const e = name === undefined ? onScreen() : padNamed(name)
    const patch = padPatch(e, { x: place(x, 'x'), y: place(y, 'y') })
    // As a hand on the pad does, this takes the pad back from a move.
    freeKnobs(Object.keys(patch))
    const glide = Number(seconds)
    engine.armStep()
    if (glide > 0) engine.morphTo({ ...engine.controls.get(), ...patch }, glide)
    else engine.patch(patch)
    const c = { ...engine.controls.get(), ...patch }
    return { ...axes(e, c), glide: glide > 0 ? glide : 0 }
  },

  sweep(
    places: readonly (readonly [number, number])[],
    every: number | { bars: number } = { bars: 1 },
    name?: string,
  ) {
    const e = padNamed(name)
    if (!(places.length >= 2))
      throw new Error(
        'sweep takes two or more places, as sweep([[0.1, 0.2], [0.9, 0.8]], { bars: 2 })',
      )
    const path = places.map(p => ({
      x: place(p[0], 'each x'),
      y: place(p[1], 'each y'),
    }))
    const barMs = (4 * 60_000) / engine.controls.get().drumBpm
    const asked =
      typeof every === 'object'
        ? Number(every.bars) * barMs
        : Number(every) * 1000
    if (!(asked > 0))
      throw new Error('sweep takes seconds, as 4, or bars, as { bars: 2 }')
    const ms = Math.min(Math.max(asked, SWEEP_MS[0]), SWEEP_MS[1])
    sweep(e, path, ms)
    return { stage: e.id, places: path.length, seconds: ms / 1000 }
  },

  moves() {
    return [...loopStates.get()].map(([id, state]) => ({ stage: id, state }))
  },

  still(name?: string) {
    if (name === undefined) stopAllLoops()
    else stopLoop(padNamed(name).id)
    return labApi.moves()
  },

  hold(name: string, ms = 1000) {
    const e = onScreen()
    const asked = squash(String(name))
    const t = THROWS.find(x => squash(x.name) === asked)
    if (!t && asked !== WITHOUT)
      throw new Error(
        `no throw named '${name}'; throws: ${THROWS.map(x => x.name).join(', ')}, ${WITHOUT}`,
      )
    const span = Math.min(Math.max(Number(ms) || 0, HOLD_MS[0]), HOLD_MS[1])
    const key = t ? t.name : WITHOUT
    clearTimeout(holds.get(key))
    if (t) engine.holdThrow(t.name, t.push(engine.controls.get()))
    else holdWithout(e)
    holds.set(
      key,
      setTimeout(() => {
        holds.delete(key)
        if (t) engine.letGoThrow(t.name)
        else letGoWithout()
      }, span),
    )
    return {
      held: key,
      ms: span,
      does: t ? t.blurb : `${withoutOf(e).map(nameOf).join(', ')} out`,
    }
  },

  preset(name: string, stage?: string) {
    const e = stageNamed(stage, 'preset')
    const presets = presetsFor(e)
    const asked = squash(String(name))
    const exact = presets.filter(p => squash(p.name) === asked)
    const found =
      exact.length > 0
        ? exact
        : presets.filter(p => squash(p.name).startsWith(asked))
    if (found.length !== 1)
      throw new Error(
        `${found.length > 1 ? `'${name}' starts more than one preset` : `no preset named '${name}'`} on ${e.group}; presets: ${presets.map(p => p.name).join(', ') || 'none'}`,
      )
    settle(e)
    engine.armStep()
    engine.morphTo(found[0]!.apply(engine.controls.get()), PRESET_MORPH_S)
    return { loaded: found[0]!.name, does: found[0]!.blurb }
  },

  startOver(name?: string) {
    const e = entryNamed(name)
    startOver(e)
    return describe(e)
  },

  /** Starts the beat and the tune when nothing is running. */
  play() {
    if (!engine.songPlaying.get() && !engine.drumsPlaying.get()) play()
    return {
      song: engine.songPlaying.get(),
      drums: engine.drumsPlaying.get(),
      audio: engine.running.get() ? 'running' : 'waiting for a click',
    }
  },

  link() {
    const { origin, pathname } = window.location
    return `${origin}${pathname}${labHash(onScreen().id)}`
  },
}

export type LabApi = typeof labApi

declare global {
  interface Window {
    benderLab?: LabApi
  }
}

export function exposeLabApi() {
  window.benderLab = labApi
}
