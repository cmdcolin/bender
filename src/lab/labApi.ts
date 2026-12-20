// The lab for a script running in the page, beside `window.bender`: an agent
// or a console reads the stage on screen and plays it the way the page's own
// buttons do. Each verb takes a stage by id or by name and falls back to the
// one on screen.

import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { formatValue, fromPos, toPos } from '../ui/slider-scale.ts'
import { THROWS } from '../ui/throws.ts'
import {
  EXPERIMENTS,
  isOn,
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
  switchStage,
} from './open.ts'

import type { ControlKey, Controls } from '../controls.ts'

export const LAB_PREFACE = 'This page is the lab: read benderLab.help as well.'

const HELP = `window.benderLab plays the bender lab, one stage of the board at a time. window.bender works here too, on the same board.
- stages() lists every stage with its id, shelf and whether it is on. stage() describes the one on screen: its pad's two knobs with their values and places, its throws and its presets. stage('wraith') describes another.
- open('crusher') puts a stage on screen and brings it in. on('comb') and off('comb') switch a stage without opening it; off() switches the one on screen. allOff() leaves the beat and the tune.
- pad(0.2, 0.9) puts the pad's puck there, each axis 0 to 1 along its knob's travel; pad(0.2, 0.9, 4) glides there over 4 seconds.
- hold('spin', 2000) holds a throw for 2 seconds and lets go; hold('without') plays the board with the stage out.
- preset('name') loads one of the stage's presets, startOver() puts its knobs back, play() starts the beat and link() returns the address of the stage and its board.`

const WITHOUT = 'without'
const HOLD_MS = [100, 8000] as const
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

const on = (e: Experiment, c: Controls) => e.bed === true || isOn(e, c)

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
    openExperiment(e)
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
    const patch = {
      [xKey]: fromPos(sliderFor(xKey), place(x, 'x')),
      [yKey]: fromPos(sliderFor(yKey), place(y, 'y')),
    }
    const glide = Number(seconds)
    engine.armStep()
    if (glide > 0) engine.morphTo({ ...engine.controls.get(), ...patch }, glide)
    else engine.patch(patch)
    const c = { ...engine.controls.get(), ...patch }
    return { x: axis(xKey, c), y: axis(yKey, c), glide: glide > 0 ? glide : 0 }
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
