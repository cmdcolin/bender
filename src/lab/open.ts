import { DEFAULT_CONTROLS, isControlKey, type Controls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { groupKeys } from '../ui/controls/index.ts'
import { boardHash } from '../ui/share.ts'
import {
  EXPERIMENTS,
  LAB_BOARD,
  experimentById,
  isOn,
  missingNeeds,
  startOverPatch,
  switchPatch,
  type Experiment,
} from './experiments.ts'

const HASH_KEY = 'e'

export const experimentHash = (id: string) => `#${HASH_KEY}=${id}`

const askedId = (hash: string) =>
  new URLSearchParams(hash.replace(/^#/, '')).get(HASH_KEY)

export const experimentFromHash = (hash: string): Experiment =>
  experimentById(askedId(hash))

/** The address for a stage with the board beside it, in the app's own form,
    so a reload or a copied link brings back the sound as well as the page. */
export const labHash = (id: string) =>
  `#${boardHash(`${HASH_KEY}=${id}`, engine.controls.get())}`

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
  window.addEventListener('hashchange', write)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', onHide)
  write()
  return () => {
    off()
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

// A stage coming in rises to its level over a moment rather than landing at
// full on one sample. The rise is the board's own knob moving, and it lets go
// the moment anything else moves that knob.
function bringIn(e: Experiment, patch: Partial<Controls>) {
  const c = engine.controls.get()
  const to = patch[e.level] ?? c[e.level]
  if (!engine.running.get() || isOn(e, c) || to <= 0) {
    engine.patch(patch)
    return
  }
  let last = 0
  engine.patch({ ...patch, [e.level]: last })
  const started = performance.now()
  const step = () => {
    if (engine.controls.get()[e.level] !== last) return
    const k = Math.min(1, (performance.now() - started) / FADE_MS)
    last = k < 1 ? to * k : to
    engine.patch({ [e.level]: last })
    if (k < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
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
    ...(isOn(e, c) ? {} : switchPatch(e, c, true)),
  }
  if (Object.keys(patch).length > 0) bringIn(e, patch)
}

/** Forgets which stages have been opened, as a fresh page has. */
export const forgetOpened = () => opened.clear()

export function switchStage(e: Experiment, on: boolean) {
  engine.armStep()
  const patch = switchPatch(e, engine.controls.get(), on)
  if (on) bringIn(e, patch)
  else engine.patch(patch)
}

/** Every stage but the beat and the tune switched out, in one undo step. */
export function allOff() {
  const c = engine.controls.get()
  const patch: Partial<Controls> = {}
  for (const e of EXPERIMENTS)
    if (!e.bed && isOn(e, c)) Object.assign(patch, switchPatch(e, c, false))
  engine.armStep()
  engine.patch(patch)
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
