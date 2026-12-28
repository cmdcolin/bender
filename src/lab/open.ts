import { DEFAULT_CONTROLS, isControlKey, type Controls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { createStore } from '../listeners.ts'
import { coerceControl } from '../ui/coerce.ts'
import { BEND_SLOT_KEYS, groupKeys } from '../ui/controls/index.ts'
import { farBoard } from '../ui/farBoard.ts'
import { readSession, writeSession } from '../ui/persist.ts'
import { isStarter, layBench, sounding } from '../ui/quiet.ts'
import { boardFrom, boardFromUrl, boardHash } from '../ui/share.ts'
import { view } from '../ui/view.ts'
import { carried, setCarried, withCarried } from './carried.ts'
import {
  findEntry,
  isStick,
  isWild,
  padPatch,
  padsOf,
  stagesOf,
  wildById,
  type Entry,
  type Pad,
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
  loopsFrom,
  movesText,
  showLoops,
  shownLoops,
  stopLoop,
  sweepLoop,
  type Loops,
} from './padLoops.ts'
import {
  cutShort,
  dropTurn,
  glideTo,
  hold,
  holding,
  landOn,
  type Side,
} from './turn.ts'
import { WILDS } from './wild/index.ts'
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
  return `#${boardHash(q.toString(), engine.controls.get(), farBoard.get())}`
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

/** The entry `step` places along its own list, wrapping at the ends: from a
    combination to the next combination, from a stage to the next stage. */
export function stepFrom(e: Entry, step: number): Entry {
  const list: readonly Entry[] = isWild(e) ? WILDS : EXPERIMENTS
  const n = list.length
  return list[(list.indexOf(e) + step + n) % n]!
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

/** Whether the board kept is only the one the lab or a new tab starts on. */
export const keptIsPlain = (up: WildUp) =>
  movesFromHash(up.kept) === null &&
  (up.kept.endsWith(boardHash('', START)) ||
    isStarter(
      boardFrom(boardFromUrl('', up.kept) ?? {}, engine.controls.get()),
    ))

/** Whether going to the pad has nothing of the reader's to show there: the first
    visit from a tab that has changed nothing and is playing nothing. */
export const nothingYet = () =>
  opened.size === 0 &&
  wildUp.get() === null &&
  loopStates.get().size === 0 &&
  !engine.songPlaying.get() &&
  !engine.drumsPlaying.get() &&
  isStarter(engine.controls.get())

/** The combination's board as it opens, at the level the reader listens at and
    with the stages they are carrying. */
// The volume and the calm-to-wild fader are a hand's place on the mixer rather
// than part of any board, so they stay where they are from one to the next.
const inHand = ({
  outGain,
  arcDepth,
  arcShape,
  arcBars,
  arcMoves,
  arcSeed,
}: Controls): Partial<Controls> => ({
  outGain,
  arcDepth,
  arcShape,
  arcBars,
  arcMoves,
  arcSeed,
})

export function wildStart(w: Wild, c: Controls): Controls {
  const board = boardFrom(wildBoard(w), c)
  // On the steps a link keeps, so a reload finds it unmoved.
  for (const [key] of [...w.across.moves, ...w.up.moves])
    board[key] = coerceControl(key, board[key])
  return withCarried({ ...board, ...inHand(c) }, c)
}

const barMs = (bpm: number) => (4 * 60_000) / Math.max(bpm, 1)

/** The move the combination's pad plays from the moment it opens. */
const movesOf = (w: Wild, board: Controls): Loops =>
  new Map(
    w.move
      ? [
          [
            w.id,
            sweepLoop(
              w.move.places.map(([x, y]) => ({ x, y })),
              w.move.bars * barMs(board.drumBpm),
            ),
          ],
        ]
      : [],
  )

function begin(w: Wild) {
  left.delete(w.id)
  const board = wildStart(w, engine.controls.get())
  engine.patch(board)
  showLoops(movesOf(w, board))
}

function landFades() {
  for (const f of fades.values()) f.land()
}

// Each combination as the reader left it, for as long as the tab lasts, so
// turning back to a page finds it the way it was.
const left = new Map<string, Side>()

/** The combination's page: as it was left, or as it starts. */
export function pageOf(w: Wild): Side {
  const c = engine.controls.get()
  const was = left.get(w.id)
  if (was)
    return {
      ...was,
      board: withCarried({ ...was.board, ...inHand(c) }, c),
    }
  const board = wildStart(w, c)
  return { e: w, board, loops: movesOf(w, board) }
}

/** The page that is up. */
export function pageUp(): Side {
  const w = wildById(wildUp.get()?.id)
  const board = engine.controls.get()
  const loops = shownLoops()
  return w
    ? { e: w, board, loops }
    : {
        e: findEntry(lastStage) ?? EXPERIMENTS[0]!,
        board,
        loops,
        yours: true,
      }
}

/** Keeps a combination's page as it stands, for the next time it is opened. */
export function leavePage(s: Side) {
  if (s.yours || s.passing) return
  for (const [id, l] of s.loops) if (l.state === 'recording') s.loops.delete(id)
  left.set(s.e.id, s)
}

/** Makes the nearer page the one that is up, in the address too when a turn by
    hand has left another combination there. */
export function settlePage(near: Side) {
  const up = wildUp.get()
  if (up && !near.yours) setWildUp({ ...up, id: near.e.id })
  padShows = near.e.id
  const shown = entryFromHash(location.hash)
  if (view.get() === 'play' && isWild(shown) && shown !== near.e)
    history.replaceState(null, '', labHash(near.e.id))
}

/** What happens as a turn lands. */
export function arrive(arrived: Side, gone: Side) {
  leavePage(gone)
  settlePage(arrived)
  if (!arrived.yours) return
  setWildUp(null)
  if (view.get() === 'bench') layBench(engine.controls.get())
}

/** How long a page takes to turn by itself, in seconds: a bar of the kit. */
const turnSeconds = () => barSeconds(1)

/** So many bars of the kit at its tempo now, in seconds. */
export const barSeconds = (bars: number) =>
  (bars * barMs(engine.controls.get().drumBpm)) / 1000

/** The page to set off from. One caught between two others keeps both of them
    as they stand and leaves from the board in between. */
function setOff(): Side {
  for (const s of holding() ?? []) leavePage(s)
  return cutShort() ?? pageUp()
}

/** Turns from one page to another, forwards or `back`. With no sound running
    there is nothing to hear on the way, so the page is there at once. */
function turnTo(from: Side, to: Side, back: boolean, seconds = turnSeconds()) {
  if (!engine.running.get()) {
    dropTurn()
    engine.patch(to.board)
    showLoops(to.loops)
    arrive(to, from)
    return
  }
  hold(back ? [to, from] : [from, to], back ? 1 : 0, arrive)
  glideTo(back ? 0 : 1, seconds)
}

/** Glides on to the page if the turn in hand has it on one side. */
function turnOnTo(is: (s: Side) => boolean, seconds?: number) {
  const at = holding()?.findIndex(is) ?? -1
  if (at < 0) return false
  glideTo(at === 0 ? 0 : 1, seconds ?? turnSeconds())
  return true
}

/** Whether `w` is behind the page that is up, the shorter way round. */
function isBehind(w: Wild) {
  const up = wildById(wildUp.get()?.id)
  if (!up) return false
  const n = WILDS.length
  return (WILDS.indexOf(w) - WILDS.indexOf(up) + n) % n > n / 2
}

/** Turns to a combination over `seconds`, or over a bar. */
export function openWild(w: Wild, seconds?: number) {
  const up = wildUp.get()
  if (turnOnTo(s => s.e === w && !s.yours && !s.passing, seconds)) return
  if (up?.id === w.id && !holding()) return
  landFades()
  const kept = up?.kept ?? labHash(lastStage)
  engine.armStep()
  const back = isBehind(w)
  const to = pageOf(w)
  // Read before the combination counts as up, or the reader's own board would
  // be taken for its page.
  const from = setOff()
  setWildUp({ id: w.id, kept })
  turnTo(from, to, back, seconds)
  if (!up && !keptIsPlain({ id: w.id, kept }))
    say('Your board is kept. Put my board back returns to it.')
}

/** The board, the moves and the stage from before the combination, at the
    volume the reader has now. */
export function putBack() {
  const up = wildUp.get()
  if (!up) return
  const back = entryFromHash(up.kept)
  if (!turnOnTo(s => s.yours === true)) {
    landFades()
    engine.armStep()
    const now = engine.controls.get()
    turnTo(
      setOff(),
      {
        e: back,
        yours: true,
        board: {
          ...boardFrom(boardFromUrl('', up.kept) ?? {}, now),
          ...inHand(now),
        },
        loops: loopsFrom(movesFromHash(up.kept)),
      },
      true,
    )
  }
  opened.add(back.id)
  padShows = back.id
  lastStage = back.id
  // The bench keeps its own address, and lays itself out for the board.
  if (view.get() === 'play') location.hash = up.kept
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
  // A carried stage is the reader's, and the combination has no start for it.
  const w = carried.get().has(e.id) ? undefined : inWild(e)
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
  (isWild(e)
    ? e.move !== undefined && !loopStates.get().has(e.id)
    : padsOf(e).some(p => loopStates.get().has(p.id)))

/** A stage's knobs back where the lab started them, or where the combination
    that is up did; a combination's whole board and its move. */
export function startOver(e: Entry) {
  engine.armStep()
  if (isWild(e)) {
    landFades()
    landOn(holding()?.[0].e === e ? 0 : 1)
    begin(e)
    return
  }
  for (const p of padsOf(e)) {
    stopLoop(p.id)
    given.delete(p.id)
  }
  engine.patch(startPatch(e, engine.controls.get()))
}

// The small pads whose needs a touch has put in, so a reader who then takes the
// stock tune back keeps it.
const given = new Set<string>()

/** The needs a touch on the pad put in and nothing has moved since. */
const givenKeys = (p: Pad, c: Controls) =>
  isStick(p) && given.has(p.id)
    ? Object.entries(p.needs ?? {}).flatMap(([k, v]) =>
        isControlKey(k) && c[k] === v ? [k] : [],
      )
    : []

/** The knobs of one pad on a stage's page, where Start over would put them. */
export function padStart(
  e: Experiment,
  p: Pad,
  c: Controls,
): Partial<Controls> {
  const start = startPatch(e, c)
  return Object.fromEntries(
    [...Object.keys(padPatch(p, { x: 0, y: 0 })), ...givenKeys(p, c)].flatMap(
      k => (isControlKey(k) && start[k] !== undefined ? [[k, start[k]]] : []),
    ),
  )
}

/** One pad's knobs back where they started, and its move stopped. */
export function resetPad(e: Experiment, p: Pad) {
  const patch = padStart(e, p, engine.controls.get())
  stopLoop(p.id)
  // A combination's move can have hold of them too.
  freeKnobs(Object.keys(patch))
  given.delete(p.id)
  engine.armStep()
  engine.patch(patch)
}

function giveNeeds(p: Pad) {
  if (!isStick(p) || !p.needs || given.has(p.id)) return
  const c = engine.controls.get()
  const lacks = Object.entries(p.needs).filter(
    ([k, v]) => isControlKey(k) && c[k] === DEFAULT_CONTROLS[k] && c[k] !== v,
  )
  if (lacks.length === 0) return
  given.add(p.id)
  engine.patch(Object.fromEntries(lacks))
  if (p.needsNote) say(p.needsNote)
}

// Growler plays the toy's tune, or its own memory where that is on, and the
// memory runs with the kit once it is synced to it.
function playLine({ group }: Experiment) {
  const c = engine.controls.get()
  if (group === 'Growler' && c.monoSeqOn > 0 && c.monoSeqTo === 0)
    engine.setLinePlaying(true)
  else if (group === 'Plinky' || group === 'Growler')
    engine.setSongPlaying(true)
}

/** What a hand on one of a stage's small pads needs to be heard: the stage
    switched in, and something playing it. The kit can be running with the line
    that plays the stage stopped, so that is started by itself. */
export function hearStage(e: Experiment, p: Pad) {
  // First, since `play` arms a step of its own, and what follows joins it.
  if (!engine.songPlaying.get() && !engine.drumsPlaying.get()) play()
  else playLine(e)
  const c = engine.controls.get()
  if (!switchedOn(e, c)) bringIn(e, switchPatch(e, c, true))
  giveNeeds(p)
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
  // The stage a tab opens on is part of the board it opens with.
  const first = opened.size === 0
  opened.add(e.id)
  if (!bring && !fresh) return
  const patch = {
    ...missingNeeds(e, c),
    ...(switchedOn(e, c) ? {} : switchPatch(e, c, true)),
  }
  if (Object.keys(patch).length > 0 || leaving.get().has(e.id)) {
    if (!first) engine.armStep()
    bringIn(e, patch)
  }
}

/** Forgets which stages have been opened and stops every fade, as a fresh
    page has. */
export function forgetOpened() {
  opened.clear()
  given.clear()
  dropTurn()
  left.clear()
  setCarried([])
  for (const f of fades.values()) f.stop()
  clearTimeout(noteTimer)
  note.set('')
  setWildUp(null)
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
