import { DEFAULT_CONTROLS, isControlKey, type Controls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { coerceControl } from '../ui/coerce.ts'
import { BEND_SLOT_KEYS, groupKeys } from '../ui/controls/index.ts'
import { readSession, writeSession } from '../ui/persist.ts'
import { layBench, sounding } from '../ui/quiet.ts'
import { boardFrom, boardFromUrl, boardHash } from '../ui/share.ts'
import { view } from '../ui/view.ts'
import {
  ENTRIES,
  findEntry,
  isWild,
  stagesOf,
  wildById,
  type Entry,
} from './entries.ts'
import {
  EXPERIMENTS,
  LAB_BOARD,
  bumps,
  isOn,
  missingNeeds,
  slotFor,
  startOverPatch,
  switchPatch,
  type Experiment,
} from './experiments.ts'
import {
  freeKnobs,
  loopStates,
  movesText,
  playMoves,
  stopAllLoops,
  sweep,
} from './padLoops.ts'
import { wildBoard, type Wild } from './wild/wild.ts'

const HASH_KEY = 'e'
const MOVES_KEY = 'm'

export const experimentHash = (id: string) => `#${HASH_KEY}=${id}`

const askedId = (hash: string) =>
  new URLSearchParams(hash.replace(/^#/, '')).get(HASH_KEY)

export const entryFromHash = (hash: string): Entry =>
  findEntry(askedId(hash)) ?? EXPERIMENTS[0]!

/** The address for a stage or a combination with the board and the playing moves beside it,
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

/** What the address asks for, with the address rewritten when it named
    one the lab does not have. */
export function settleHash(): Entry {
  const e = entryFromHash(location.hash)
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
    const next = labHash(entryFromHash(location.hash).id)
    if (next !== location.hash) history.replaceState(null, '', next)
    if (wildUp.get()) writeSession(AT_KEY, location.hash)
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

/** The entry `step` places along the list, wrapping at the ends. */
export function stepFrom(e: Entry, step: number): Entry {
  const n = ENTRIES.length
  return ENTRIES[(ENTRIES.indexOf(e) + step + n) % n]!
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
  /** Stops the fade and puts the stage where it was going. */
  land: () => void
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
  f: Omit<Fade, 'stop' | 'land'>,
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
  const land = () => {
    stop()
    engine.patch({ [e.level]: to })
    done?.()
  }
  const own: Fade = { ...f, stop, land }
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

/** What the last switch took off the chain to make room, or where a board went,
    for a moment. */
export const note = createStore('')
const NOTE_MS = 6000
let noteTimer: ReturnType<typeof setTimeout> | undefined

function say(text: string) {
  clearTimeout(noteTimer)
  note.set(text)
  noteTimer = setTimeout(() => note.set(''), NOTE_MS)
}

function noteBump(e: Experiment, c: Controls) {
  const out = bumps(e, c)
  if (out === undefined) return
  say(
    `The chain holds ${BEND_SLOT_KEYS.length} bends, so ${e.group} replaced ${out}.`,
  )
}

function bringIn(e: Experiment, patch: Partial<Controls>) {
  const was = halt(e)
  const c = engine.controls.get()
  noteBump(e, c)
  const to = patch[e.level] ?? was?.level ?? c[e.level]
  const heard = isOn(e, c) && was?.out !== true
  if (!engine.running.get() || to <= 0 || (heard && !was)) {
    engine.patch(was ? { ...patch, [e.level]: to } : patch)
    return
  }
  engine.patch({ ...patch, [e.level]: was ? c[e.level] : 0 })
  fade(e, to, { level: to, out: false })
}

function takeOut(e: Experiment) {
  const was = halt(e)
  const c = engine.controls.get()
  // A stage with no bypass goes out by its level, which a move would hold up.
  if (e.level in switchPatch(e, c, false)) freeKnobs([e.level])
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

// A combination is a whole board, so opening one takes the shared board over.
// The board it replaced is kept as its lab address, stage and moves included,
// until `putBack` returns to it. Nothing else changes boards: a stage page
// opened from here, by its link or by any other way, shows the combination's
// board, going from one combination to another keeps the first board, and
// opening the same one again only looks. The tab's session holds the address,
// so a reload keeps it too.
export interface WildUp {
  id: string
  kept: string
}

const WILD_KEY = 'bender.lab.wild'
// The address the tab last stood at, which tells a reload from another link
// opened in the same tab.
const AT_KEY = 'bender.lab.wildAt'

/** The combination whose board is up, and the address of the one it took the
    place of. */
export const wildUp = createStore<WildUp | null>(null)

function setWildUp(up: WildUp | null) {
  wildUp.set(up)
  writeSession(WILD_KEY, up ? `${up.id} ${up.kept}` : '')
}

let lastStage = EXPERIMENTS[0]!.id
let padShows = lastStage

/** What the pad shows, or last showed. */
export const onPad = (): Entry => findEntry(padShows) ?? EXPERIMENTS[0]!

const plays = (e: Experiment, c: Controls) =>
  e.bed ? sounding(c, e.group) : isOn(e, c)

/** Turns the pad to something the board is playing: the combination that is up,
    else the stage open on the bench, else what the pad last showed, else the
    first stage heard. Turning it changes no sound. */
export function aimPad(open: string | null) {
  if (wildUp.get() && isWild(onPad())) return
  const c = engine.controls.get()
  const last = onPad()
  const e = [
    ...EXPERIMENTS.filter(x => x.group === open),
    ...(isWild(last) ? [] : [last]),
    ...EXPERIMENTS,
  ].find(x => plays(x, c))
  if (!e) return
  padShows = e.id
  lastStage = e.id
  opened.add(e.id)
}

const PLAIN = `#${boardHash(`${HASH_KEY}=${EXPERIMENTS[0]!.id}`, START)}`

/** Whether the board kept is only the one the lab starts on. */
export const keptIsPlain = (up: WildUp) =>
  up.kept.endsWith(boardHash('', START)) && movesFromHash(up.kept) === null

/** The combination's board as it opens, at the level the reader listens at. */
export function wildStart(w: Wild, c: Controls): Controls {
  const board = boardFrom(wildBoard(w), c)
  // On the steps a link keeps, so a reload finds it unmoved.
  for (const [key] of [...w.across.moves, ...w.up.moves])
    board[key] = coerceControl(key, board[key])
  return { ...board, outGain: c.outGain }
}

function begin(w: Wild) {
  stopAllLoops()
  const board = wildStart(w, engine.controls.get())
  engine.patch(board)
  if (w.move)
    sweep(
      w,
      w.move.places.map(([x, y]) => ({ x, y })),
      (w.move.bars * 4 * 60_000) / board.drumBpm,
    )
}

function landFades() {
  for (const f of fades.values()) f.land()
}

function openWild(w: Wild) {
  const up = wildUp.get()
  if (up?.id === w.id) return
  landFades()
  const kept = up?.kept ?? labHash(lastStage)
  engine.armStep()
  begin(w)
  setWildUp({ id: w.id, kept })
  if (!keptIsPlain({ id: w.id, kept }))
    say('Your board is kept. Put my board back returns to it.')
}

/** The board, the moves and the stage from before the combination, at the
    volume the reader has now. */
export function putBack() {
  const up = wildUp.get()
  if (!up) return
  landFades()
  stopAllLoops()
  engine.armStep()
  const now = engine.controls.get()
  engine.patch({
    ...boardFrom(boardFromUrl('', up.kept) ?? {}, now),
    outGain: now.outGain,
  })
  playMoves(movesFromHash(up.kept))
  setWildUp(null)
  const back = entryFromHash(up.kept)
  opened.add(back.id)
  padShows = back.id
  // The bench keeps its own address, and lays itself out for the board.
  if (view.get() === 'play') location.hash = up.kept
  else layBench(engine.controls.get())
}

/** On a reload of the bench: the combination's board is still up, and the one it
    replaced still kept. */
export function resumeKept() {
  const [id, kept] = readSession(WILD_KEY)?.split(' ') ?? []
  const w = wildById(id)
  if (!w || !kept) return
  wildUp.set({ id: w.id, kept })
  padShows = w.id
}

/** As the page loads: a combination's board that came in the address is the one
    up. On a reload the board kept beside it is still kept; on a link from
    elsewhere the lab's own takes its place. */
export function resumeWild(hash: string) {
  if (boardFromUrl('', hash) === null) {
    setWildUp(null)
    return
  }
  const stored = readSession(AT_KEY) === hash ? readSession(WILD_KEY) : null
  const [id, kept = PLAIN] = stored ? stored.split(' ') : []
  const shown = entryFromHash(hash)
  const moving = [...loopStates.get().keys()].find(k => wildById(k))
  const up = isWild(shown) ? shown.id : (moving ?? wildById(id)?.id)
  setWildUp(up === undefined ? null : { id: up, kept })
}

/** Whether the board up is a combination's and the stage is part of it. */
const inWild = (e: Experiment) => {
  const w = wildById(wildUp.get()?.id)
  return w !== undefined && stagesOf(w).includes(e) ? w : undefined
}

function startPatch(e: Entry, c: Controls): Partial<Controls> {
  if (isWild(e)) return wildStart(e, c)
  const w = inWild(e)
  if (!w) return startOverPatch(e)
  const board = wildStart(w, c)
  return {
    ...Object.fromEntries(groupKeys(e.group).map(k => [k, board[k]])),
    ...slotFor(e, c),
  }
}

/** Whether Start over would change anything. */
export const startOverMoves = (e: Entry, c: Controls) =>
  Object.entries(startPatch(e, c)).some(
    ([k, v]) => isControlKey(k) && c[k] !== v,
  ) ||
  (isWild(e) && e.move !== undefined && !loopStates.get().has(e.id))

/** A stage's knobs back where the lab started them, or where the combination
    that is up did; a combination's whole board and its move. */
export function startOver(e: Entry) {
  engine.armStep()
  if (isWild(e)) {
    landFades()
    begin(e)
  } else engine.patch(startPatch(e, engine.controls.get()))
}

/** Whether every knob the stage owns still sits where the lab started it. */
const untouched = (e: Experiment, c: Controls) =>
  groupKeys(e.group).every(k => c[k] === START[k])

/** Opens the stage. The first time, a stage nobody has set up is brought in,
    so opening it is enough to hear it. After that, and for a stage that was
    set up or switched off, opening only looks: the sound stays as it was.
    `bring` brings it in regardless. A combination puts its board up. */
export function openEntry(e: Entry, bring = false) {
  padShows = e.id
  if (isWild(e)) {
    openWild(e)
    return
  }
  lastStage = e.id
  const c = engine.controls.get()
  const fresh = !opened.has(e.id) && untouched(e, c) && !inWild(e)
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
  clearTimeout(noteTimer)
  note.set('')
  wildUp.set(null)
  writeSession(WILD_KEY, '')
  lastStage = EXPERIMENTS[0]!.id
  padShows = lastStage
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

/** What `without` takes out: the stage, or every effect a combination runs. */
export const withoutOf = (e: Entry): readonly Experiment[] =>
  isWild(e) ? stagesOf(e).filter(s => s.shelf !== 'Sound sources') : [e]

/** The board with that switched out for as long as it is held. */
export function holdWithout(e: Entry) {
  const c = engine.controls.get()
  const patch: Partial<Controls> = {}
  for (const s of withoutOf(e)) Object.assign(patch, switchPatch(s, c, false))
  engine.holdThrow(WITHOUT, patch)
}

export const letGoWithout = () => engine.letGoThrow(WITHOUT)

// Run stops whatever is running. From silence it starts the toy's tune and the
// kit together, the kit brought up if the board has it down.
export function play() {
  if (engine.songPlaying.get() || engine.drumsPlaying.get()) {
    engine.toggleRun()
    return
  }
  engine.start().catch(() => {})
  // A combination's board has the kit where it means to.
  if (engine.controls.get().drumLevel === 0 && !wildUp.get()) {
    engine.armStep()
    engine.set('drumLevel', 0.7)
  }
  engine.runAll()
}
