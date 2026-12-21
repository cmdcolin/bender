import { DEFAULT_CONTROLS, isControlKey, type Controls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { BEND_SLOT_KEYS, groupKeys } from '../ui/controls/index.ts'
import { boardHash } from '../ui/share.ts'
import {
  EXPERIMENTS,
  LAB_BOARD,
  bumps,
  experimentById,
  isOn,
  missingNeeds,
  startOverPatch,
  switchPatch,
  type Experiment,
} from './experiments.ts'
import { loopStates, movesText } from './padLoops.ts'

const HASH_KEY = 'e'
const MOVES_KEY = 'm'

export const experimentHash = (id: string) => `#${HASH_KEY}=${id}`

const askedId = (hash: string) =>
  new URLSearchParams(hash.replace(/^#/, '')).get(HASH_KEY)

export const experimentFromHash = (hash: string): Experiment =>
  experimentById(askedId(hash))

/** The address for a stage with the board and the playing moves beside it,
    the board in the app's own form, so a reload or a copied link brings back
    the sound as well as the page. */
export function labHash(id: string) {
  const q = new URLSearchParams({ [HASH_KEY]: id })
  const moves = movesText()
  if (moves !== '') q.set(MOVES_KEY, moves)
  return `#${boardHash(q.toString(), engine.controls.get())}`
}

/** The moves an address carries, as `movesText` wrote them. */
export const movesFromHash = (hash: string) =>
  new URLSearchParams(hash.replace(/^#/, '')).get(MOVES_KEY)

/** The stage the address asks for, with the address rewritten when it named
    one the lab does not have. */
export function settleHash(): Experiment {
  const e = experimentFromHash(location.hash)
  if (askedId(location.hash) !== e.id)
    history.replaceState(null, '', labHash(e.id))
  return e
}

const MIRROR_MS = 250

/** Keeps the board in the address as it changes, a quarter second behind, and
    at once when the tab goes away. */
export function mirrorBoard(): () => void {
  let id: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(id)
    const next = labHash(experimentFromHash(location.hash).id)
    if (next !== location.hash) history.replaceState(null, '', next)
  }
  const write = () => {
    clearTimeout(id)
    id = setTimeout(flush, MIRROR_MS)
  }
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush()
  }
  const off = engine.controls.subscribe(write)
  const offMoves = loopStates.subscribe(write)
  window.addEventListener('hashchange', write)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', onHide)
  write()
  return () => {
    off()
    offMoves()
    clearTimeout(id)
    window.removeEventListener('hashchange', write)
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', onHide)
  }
}

/** Whether Start over would change anything. */
export const startOverMoves = (e: Experiment, c: Controls) =>
  Object.entries(startOverPatch(e)).some(
    ([k, v]) => isControlKey(k) && c[k] !== v,
  )

/** The experiment `step` places along the list, wrapping at the ends. */
export function stepFrom(e: Experiment, step: number): Experiment {
  const n = EXPERIMENTS.length
  return EXPERIMENTS[(EXPERIMENTS.indexOf(e) + step + n) % n]!
}

const FADE_MS = 350
// A timer, so a fade finishes in a background tab, where animation frames
// stop.
const TICK_MS = 16

// A stage switched in rises to its level over FADE_MS, and one switched out
// falls to silence over the same time before its bypass goes in. The fade
// moves the stage's level knob and stops when anything else moves that knob.
// A later switch of the same stage stops it and starts from the level it
// reached.
interface Fade {
  stop: () => void
  /** The level the stage plays at once in, or played at before going out. */
  level: number
  /** Switched off, and falling. */
  out: boolean
}

const fades = new Map<string, Fade>()

/** The stages switched off whose level is still falling. */
export const leaving = createStore<ReadonlySet<string>>(new Set())

const markLeaving = () =>
  leaving.set(new Set([...fades].filter(([, f]) => f.out).map(([id]) => id)))

/** Whether the stage is on, counting one on its way out as off. */
export const switchedOn = (e: Experiment, c: Controls) =>
  isOn(e, c) && !leaving.get().has(e.id)

function halt(e: Experiment): Fade | undefined {
  const f = fades.get(e.id)
  f?.stop()
  return f
}

function fade(
  e: Experiment,
  to: number,
  f: Omit<Fade, 'stop'>,
  done?: () => void,
) {
  const from = engine.controls.get()[e.level]
  const started = performance.now()
  let last = from
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    if (fades.get(e.id) !== own) return
    fades.delete(e.id)
    markLeaving()
  }
  const own: Fade = { ...f, stop }
  const step = () => {
    if (engine.controls.get()[e.level] !== last) {
      stop()
      return
    }
    const k = Math.min(1, (performance.now() - started) / FADE_MS)
    last = k < 1 ? from + (to - from) * k : to
    engine.patch({ [e.level]: last })
    if (k < 1) timer = setTimeout(step, TICK_MS)
    else {
      stop()
      done?.()
    }
  }
  fades.set(e.id, own)
  markLeaving()
  timer = setTimeout(step, TICK_MS)
}

/** What the last switch took off the chain to make room, for a moment. */
export const bumped = createStore('')
const BUMPED_MS = 6000
let bumpedTimer: ReturnType<typeof setTimeout> | undefined

function noteBump(e: Experiment, c: Controls) {
  const out = bumps(e, c)
  if (out === undefined) return
  clearTimeout(bumpedTimer)
  bumped.set(
    `The chain holds ${BEND_SLOT_KEYS.length} bends, so ${e.group} replaced ${out}.`,
  )
  bumpedTimer = setTimeout(() => bumped.set(''), BUMPED_MS)
}

function bringIn(e: Experiment, patch: Partial<Controls>) {
  const was = halt(e)
  const c = engine.controls.get()
  noteBump(e, c)
  const to = patch[e.level] ?? was?.level ?? c[e.level]
  const sounding = isOn(e, c) && was?.out !== true
  if (!engine.running.get() || to <= 0 || (sounding && !was)) {
    engine.patch(was ? { ...patch, [e.level]: to } : patch)
    return
  }
  engine.patch({ ...patch, [e.level]: was ? c[e.level] : 0 })
  fade(e, to, { level: to, out: false })
}

function takeOut(e: Experiment) {
  const was = halt(e)
  const c = engine.controls.get()
  const level = was?.level ?? c[e.level]
  const now = () => ({
    [e.level]: level,
    ...switchPatch(e, engine.controls.get(), false),
  })
  if (!engine.running.get() || !isOn(e, c)) {
    engine.patch(now())
    return
  }
  fade(e, 0, { level, out: true }, () => engine.patch(now()))
}

/** Puts back a stage on its way out or in at the level it plays at, so a
    preset loaded over it lands on the stage as it stands. */
export function settle(e: Experiment) {
  const was = halt(e)
  if (was) engine.patch({ [e.level]: was.level })
}

const START: Controls = { ...DEFAULT_CONTROLS, ...LAB_BOARD }
const opened = new Set<string>()

/** Whether every knob the stage owns still sits where the lab started it. */
const untouched = (e: Experiment, c: Controls) =>
  groupKeys(e.group).every(k => c[k] === START[k])

/** Opens the stage. The first time, a stage nobody has set up is brought in,
    so opening it is enough to hear it. After that, and for a stage that was
    set up or switched off, opening only looks: the sound stays as it was.
    `bring` brings it in regardless. */
export function openExperiment(e: Experiment, bring = false) {
  const c = engine.controls.get()
  const fresh = !opened.has(e.id) && untouched(e, c)
  opened.add(e.id)
  if (!bring && !fresh) return
  const patch = {
    ...missingNeeds(e, c),
    ...(switchedOn(e, c) ? {} : switchPatch(e, c, true)),
  }
  if (Object.keys(patch).length > 0 || leaving.get().has(e.id))
    bringIn(e, patch)
}

/** Forgets which stages have been opened and stops every fade, as a fresh
    page has. */
export function forgetOpened() {
  opened.clear()
  for (const f of fades.values()) f.stop()
  clearTimeout(bumpedTimer)
  bumped.set('')
}

export function switchStage(e: Experiment, on: boolean) {
  engine.armStep()
  if (on) bringIn(e, switchPatch(e, engine.controls.get(), true))
  else takeOut(e)
}

/** Switches the stage the other way from how it stands. */
export const toggleStage = (e: Experiment) =>
  switchStage(e, !switchedOn(e, engine.controls.get()))

/** Every stage but the beat and the tune switched out, in one undo step. */
export function allOff() {
  const c = engine.controls.get()
  engine.armStep()
  for (const e of EXPERIMENTS) if (!e.bed && switchedOn(e, c)) takeOut(e)
}

// One name whatever the stage, so a hold that outlives its stage, as when ]
// steps on under a finger, is still the hold that letting go releases.
export const WITHOUT = 'lab: without'

/** The board with the stage switched out for as long as it is held. */
export const holdWithout = (e: Experiment) =>
  engine.holdThrow(WITHOUT, switchPatch(e, engine.controls.get(), false))

export const letGoWithout = () => engine.letGoThrow(WITHOUT)

// Run stops whatever is running. From silence it starts the toy's tune and the
// kit together, the kit brought up if the board has it down.
export function play() {
  if (engine.songPlaying.get() || engine.drumsPlaying.get()) {
    engine.toggleRun()
    return
  }
  engine.start().catch(() => {})
  if (engine.controls.get().drumLevel === 0) {
    engine.armStep()
    engine.set('drumLevel', 0.7)
  }
  engine.runAll()
}
