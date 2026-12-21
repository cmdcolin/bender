// The lab for a script running in the page, beside `window.bender`: an agent
// or a console reads the stage on screen and plays it the way the page's own
// buttons do. Each verb takes a stage by id or by name and falls back to the
// one on screen.

import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { formatValue, toPos } from '../ui/slider-scale.ts'
import { THROWS } from '../ui/throws.ts'
import {
  EXPERIMENTS,
  presetsFor,
  startOverPatch,
  type Experiment,
} from './experiments.ts'
import {
  allOff,
  experimentFromHash,
  holdWithout,
  labHash,
  letGoWithout,
  openExperiment,
  play,
  settle,
  switchStage,
  switchedOn,
} from './open.ts'
import {
  loopStates,
  padPatch,
  stopAllLoops,
  stopLoop,
  sweep,
} from './padLoops.ts'

import type { ControlKey, Controls } from '../controls.ts'

export const LAB_PREFACE = 'This page is the lab: read benderLab.help as well.'

const HELP = `window.benderLab plays the bender lab, one stage of the board at a time. window.bender works here too. Verbs take a stage id and default to the one on screen.
- stages() lists every stage and whether it is on. stage() describes one: its pad's two knobs with values and places, throws, presets and move.
- open('crusher') puts a stage on screen and brings it in. on('comb') and off('comb') switch one without opening it. allOff() leaves the beat and the tune.
- pad(0.2, 0.9) puts the puck there, each axis 0 to 1 along its knob; pad(0.2, 0.9, 4) glides for 4 s.
- sweep([[0.1, 0.2], [0.9, 0.8]], { bars: 2 }, 'wraith') plays the pad round those places every 2 bars, or every n seconds for a number, and keeps going. moves() lists them; still('wraith') stops one, still() all.
- hold('spin', 2000) holds a throw for 2 seconds; hold('without') takes the stage out.
- preset('name') loads a stage preset, startOver() resets its knobs, play() starts the beat, link() gives the address with the moves.`

const WITHOUT = 'without'
const HOLD_MS = [100, 8000] as const
const SWEEP_MS = [200, 120_000] as const
const PRESET_MORPH_S = 0.3

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

const onScreen = () => experimentFromHash(location.hash)

function stageNamed(name?: string): Experiment {
  if (name === undefined) return onScreen()
  const asked = squash(String(name))
  const e = EXPERIMENTS.find(x => x.id === asked || squash(x.group) === asked)
  if (!e)
    throw new Error(
      `no stage named '${name}'; stages: ${EXPERIMENTS.map(x => x.id).join(', ')}`,
    )
  return e
}

function axis(key: ControlKey, c: Controls) {
  const def = sliderFor(key)
  return {
    key,
    label: def.label,
    value: formatValue(def, c[key]),
    at: Math.round(toPos(def, c[key]) * 1000) / 1000,
  }
}

const on = (e: Experiment, c: Controls) => e.bed === true || switchedOn(e, c)

function describe(e: Experiment) {
  const c = engine.controls.get()
  const presets = presetsFor(e)
  return {
    id: e.id,
    name: e.group,
    kind: e.kind,
    shelf: e.shelf,
    does: e.blurb,
    onScreen: e === onScreen(),
    on: on(e, c),
    level: e.level,
    pad: { x: axis(e.pad[0], c), y: axis(e.pad[1], c) },
    throws: [...e.throws, WITHOUT],
    presets: presets.map(p => p.name),
    preset: presets.find(p => p.stands(c))?.name ?? '',
    move: loopStates.get().get(e.id) ?? 'idle',
  }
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
    return EXPERIMENTS.map(e => ({
      id: e.id,
      name: e.group,
      kind: e.kind,
      shelf: e.shelf,
      on: on(e, c),
      onScreen: e === shown,
    }))
  },

  stage(name?: string) {
    return describe(stageNamed(name))
  },

  open(name: string) {
    const e = stageNamed(name)
    // Brought in here as well as by the page's own hash handler, so what
    // comes back already describes the stage as it will stand.
    openExperiment(e, true)
    location.hash = labHash(e.id)
    return describe(e)
  },

  on(name?: string) {
    const e = stageNamed(name)
    unbedded(e, 'on')
    switchStage(e, true)
    return describe(e)
  },

  off(name?: string) {
    const e = stageNamed(name)
    unbedded(e, 'off')
    switchStage(e, false)
    return describe(e)
  },

  allOff() {
    allOff()
    return labApi.stages().filter(s => s.on)
  },

  pad(x: number, y: number, seconds = 0) {
    const e = onScreen()
    const [xKey, yKey] = e.pad
    const patch = padPatch(e, { x: place(x, 'x'), y: place(y, 'y') })
    // As a hand on the pad does, this takes the pad back from a move.
    stopLoop(e.id)
    const glide = Number(seconds)
    engine.armStep()
    if (glide > 0) engine.morphTo({ ...engine.controls.get(), ...patch }, glide)
    else engine.patch(patch)
    const c = { ...engine.controls.get(), ...patch }
    return { x: axis(xKey, c), y: axis(yKey, c), glide: glide > 0 ? glide : 0 }
  },

  sweep(
    places: readonly (readonly [number, number])[],
    every: number | { bars: number } = { bars: 1 },
    name?: string,
  ) {
    const e = stageNamed(name)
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
    else stopLoop(stageNamed(name).id)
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
    return { held: key, ms: span, does: t ? t.blurb : `${e.group} out` }
  },

  preset(name: string, stage?: string) {
    const e = stageNamed(stage)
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
    const e = stageNamed(name)
    engine.armStep()
    engine.patch(startOverPatch(e))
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
