import {
  CONTROL_KEYS,
  DEFAULT_CONTROLS,
  isControlKey,
  type ControlKey,
  type Controls,
} from '../controls.ts'
import { DRUM_MOVES, echoWake, masksOf } from '../drum-moves.ts'
import {
  PATTERN_KEYS,
  asCond,
  asEventEvery,
  asStepCond,
  CELL_ROWS,
  COND_KEYS,
  CONDS,
  CYCLE,
  DRUM_VOICES,
  EVENT_EVERY,
  GRID_ROWS,
  parseCells,
  parseRow,
  RATCHET_KEYS,
  RATCHETS,
  rowText,
  STEP_COND_KEYS,
  STEP_CONDS,
  STEPS,
  THROW_ROW,
  voiceBit,
  type CellRow,
} from '../drums.ts'
import {
  DEST_LAW,
  destAt,
  destFor,
  lawText,
  wireLaw,
  type Law,
  type LiveDest,
} from '../dsp/destLaw.ts'
import { DEST } from '../dsp/modbus.ts'
import { BLOCK, METER_EVERY } from '../dsp/stage.ts'
import { YOURS } from '../dsp/stages/roms.ts'
import { followsGate, gateLane, SEQ_TO_LEAD } from '../dsp/trigbus.ts'
import { mulberry32 } from '../dsp/util/rng.ts'
import { strayNames } from '../dsp/wander.ts'
import { POOLS } from '../engine/archive.ts'
import { engine, SOUND_FLOOR } from '../engine/engine.ts'
import { BAND_ROWS, IDX } from '../engine/params.ts'
import { hasYtdlp } from '../engine/ytdlp.ts'
import { errorText } from '../errorText.ts'
import { INTO_ALIAS, JACK_KEYS, linesFromJack } from '../jacks.ts'
import { MACHINES } from '../machines.ts'
import { semitoneName } from '../notes.ts'
import { PEDALS } from '../pedals.ts'
import { phraseControls, phraseOf, phraseText } from '../prattle.ts'
import {
  asTuneLen,
  isNote,
  laneSteps,
  laneText,
  parseLane,
  parseSeqFlags,
  REST,
  seqFlagBit,
  seqFlagsText,
  TUNE_LANE_KEYS,
  TUNE_LANES,
} from '../tune.ts'
import { recorded } from './activity.ts'
import { compareReadings, type Reading } from './agentCompare.ts'
import {
  heldNow,
  holding,
  release,
  startHold,
  type HoldSpan,
} from './agentHold.ts'
import { OWN_DEPTH, soldered, spare, SRC_OFF, WIRES } from './bayWire.ts'
import { CARDS, keyOf, type CardStage } from './cards.ts'
import { coerceControl } from './coerce.ts'
import {
  ALL_SLIDERS,
  BENDS,
  CHANNELS,
  EDITOR_KEYS,
  GROUP_BY_KEY,
  GROUPS,
  SLIDER_BY_KEY,
  type SliderDef,
} from './controls/index.ts'
import { linesText, parseLines } from './controls/jacks.ts'
import { farBoard } from './farBoard.ts'
import { BandTally, MASK_DB } from './masking.ts'
import { applyPreset, PRESETS, presetNameFor } from './presets/index.ts'
import { layBench } from './quiet.ts'
import { bundlesOf, masterRun } from './routes.ts'
import { boardHash } from './share.ts'
import { formatValue } from './slider-scale.ts'
import { STRUCK_HOME, strike, type Struck } from './strikes.ts'
import { THROWS } from './throws.ts'

// The Claude in Chrome extension cuts a returned string at 1000 characters and
// blocks some longer ones outright, so each text an agent reads stays under
// GUIDE_MAX_CHARS.
export const GUIDE_MAX_CHARS = 900

const GUIDE = {
  read: `Reading the board. bender.summary() reports whether audio is running, what is playing, the preset, how many controls differ from their defaults, and the undo depth. bender.board() lists each changed control as a row with its key, value, group and default, plus the melody lanes and drum rows as text. Search before guessing keys. bender.find('delay feedback') ranks controls by key, label, group and help text and returns up to 8 rows with ranges; find('tape delay', 20) returns more, and find() with no argument lists the groups. A row marked mix or level belongs to the control that makes its stage audible, and the stage adds nothing while that control is at 0. bender.describe('chipStarve') returns one control's range, step, unit, choices and help. await bender.heard() lists what the arc or a cue holds off the board and each bay wire's push. bender.guide('route') puts effects on machines.`,
  change: `Changing controls. bender.set({ chipStarve: 0.8, chipTone: 'reed' }), or set('chipStarve', 0.8) for one, accepts numbers, choice names and unique prefixes of them, and returns four lists. applied names what changed, adjusted lists values clamped to the range or rounded to the step, unknown lists unknown keys with the closest real ones, and failed lists values set could not read; set leaves those controls unchanged. Seconds as a second argument, or { bars: 8 } at the kit's tempo, glide the controls there; set returns at once, so listen in a later call. Each call adds one undo step, and bender.undo() and bender.redo() walk them. bender.presets('word') lists presets, bender.load('dying toy') loads one, and bender.reset() restores the starting board; load and reset glide the same way. bender.say('the kick drops') labels the changes the page lists for a listener.`,
  music: `Writing music. bender.tune('C4 E4 G4 ~ . C5') writes the melody memory, one token a step, up to 32: a note name from C2 to C#7, a dot for a rest, or a tilde to hold. It also switches the chip to the memory, at tuneRate steps a second. An array of up to three strings writes one lane each. Glint, Parlor, Growler and Howler follow it on fm-, pcm-, mono- and leadKeyGate; 'lane 1' to 'lane 3' follow one lane, and tuneLift keeps lanes off Plinky. bender.drums({ kick: 'x...x...', hat: '..x...x.' }) writes the named rows: kick, snare, hat, clap, tom, bell, open hat, cymbal and accent. x is a hit, ? a hit with probability drumChance, . a rest. Each character is a sixteenth, so a beat is four. A row's length sets its loop, an empty string clears it, and rows left out keep theirs. bpm: 130 sets the tempo. bender.guide('drums') covers Euclid rows, ratchets, nudges, faults and bar conditions.`,
  drums: `More drums. In a row, a g is a ghost, a hit struck soft. x(3,8) is a Euclidean row of 3 hits over 8 steps (x(3,8,2) turns it by 2), and [xxx] strikes one step three times as a ratchet on that column. The rows ratchet ('..3...2.'), nudge (twelfths late, '....6...'), retrig (1 to 9: roll, growl, scream, 20 to 960 Hz: '....3...') and event (c cut, d drop, b brake, f freeze, r reboot: '............bbbb') take one character a column. 'event every': '4:4' fires the event row on the fourth bar of every four, and 'snare bars': '!4:4' plays a voice row on every bar but the fourth; the conditions are ${CONDS.join(', ')}, and '' or 'off' means every bar. bender.board().drums reads all of these back in the same form. drumWander from 0 to 1 strays the kit off the grid for a bar now and then, and the wander field of bender.listen names the strays it played.`,
  perform: `Performing the kit. bender.drums({ mute: 'kick, open hat' }) silences rows, keeping their steps; mute: '' brings them back. set({ drumHatLevel: 0.5 }) trims one voice; a bay wire on 'hat level' rides it. echo: '............x...' sends hits on those steps into Wraith, the tape delay, turning it up if off. fill: 'on' holds the fill key down. 'step bars' conditions each column, one token apiece: '. . . . . . . . . . . . fill fill fill fill' plays the last beat only while fill is on. A dot plays every bar; the rest are ${STEP_CONDS.slice(1).join(', ')}, and pre plays when the last column with an A:B before it played. bender.move('vary') rewrites the pattern like the panel's buttons: ${DRUM_MOVES.map(m => m.name).join(', ')}. { back: true } shifts backwards and { seed: 7 } repeats a roll. Inside bender.queue these land on the bar.`,
  line: `The bassline. bender.line('. A3 A3 A4 . A3 A3 A3', { accent: '...x', slide: '' }) writes a second 32-step memory, one token a step as in tune, and turns it on. It steps with the kit's sixteenths while the kit runs; sync: 'eighths' or 'off' changes that, and off runs with the toy's song at monoSeqRate. It plays on Growler, whose stock 32′ range sounds each note two octaves down: write A3 for a 55 Hz A1, as sounds in the result shows. on: 'Glint' or 'Parlor' moves it. accent and slide take x and . a step: an accent hits harder and opens the filter, a slide glides into the next note. Left out, they keep theirs. The target's KeyGate jumper also plays the tune: 'no, cut' drops it, 'lane 1' keeps one lane. The result warns about anything keeping it silent. Growler's sound is monoCutoff, monoEmph, monoContour, monoFD and monoGate. The techno and acid techno presets load a groove to riff on.`,
  lead: `Howler, the lead: a second build of Growler's card with a 32-step memory of its own, so a lead plays over the bassline. bender.line('. . C5 ~ . C5 . D#5', { on: 'Howler', accent: '..x....x', slide: '...x' }) writes Howler's memory and leaves Growler's alone, with the same tokens, accent, slide and sync as the bassline. monoSeqTo: 'Howler' plays the bassline's memory on Howler too, beside its own. Howler's stock 8′ sounds the notes as written. Its level starts at 0: set leadLevel (0.9 is loud) and leadKeyGate: 'no, cut' to keep the toy's tune off it. Its sound is leadCutoff, leadEmph (near 1 it screams), leadSweep, leadFold, leadGate and leadAccent. The hard techno howl preset loads a 150 bpm groove with a lead to riff on, and howler torn tears the lead into noise.`,
  rot: `Memory faults, on Growler's memory as monoSeq* and Howler's as leadSeq*, all off by default. SeqAddrLine and SeqAddrFault fault a wire from the counter: { monoSeqAddrLine: 'A0', monoSeqAddrFault: 'to ground' } plays every step twice. SeqAddrCross plays the steps out of order and SeqCarry: 'wraps at 8' folds the line into its first 8 steps. SeqDataLine and SeqDataFault fault a wire out: D0 to D5 move notes by 1 to 32 semitones, the same wrong notes every lap; D6 is the accent and D7 the slide. SeqLeak (0 to 1) writes each note into the next step, so the line smears into repeats; SeqRot ('every bar') leaks one bit a bar, so notes sink and accents drop out. Those two change the memory itself and the damage stays when they are cleared: line and board show what it holds as ram, and bender.restore(), or restore('Howler'), writes the line back, as bender.line does.`,
  hit: `Hitting things. bender.hit('sheet') strikes the steel sheet once and bender.hit('bottle') taps the glass bottle; bender.hit('kick') or hit(['kick', 'open hat']) strikes kit voices by hand. { x: 0.2, y: 0.8 } picks the spot on the sheet or the bottle, 0 to 1 across and down its face, which changes the modes that ring, and { gain: 0.5 } hits softer. A hit plays at once; inside bender.queue it waits for the queue's bar and lands within about 20 ms of it. The sheet and the bottle start at Level 0, and hit warns while sheetLevel or bottleLevel is 0. To keep them ringing between calls, sheetStrikes and bottleStrikes hit at random so many times a second, and sheetStruckBy and bottleStruckBy name a kit voice, any hit or a key that strikes them too. Shake feeds the board's sound back in and howls turned well up; bottleFill pours in water, lower and duller.`,
  speak: `Prattle, a talking toy's speech chip. bender.speak('kill the bass') loads the phrase and says it once; speak('kill the bass', { struck: 'open hat' }) speaks the next syllable on each open hat hit, so words land on the grid, and { repeat: true } says it round and round. It knows numbers and techno words (bass, kick, drop, noise, acid, machine, error, reboot, again…) and sounds out the rest. Level starts at 0, so speak brings talkLevel up to 0.8. Bends: talkClock, talkFrameDiv ('stopped' drones), talkLock (frame clock off the kit), talkLoopBit and talkLoopSlip (a stuttering loop), talkDataLine/talkDataFault (D10 'to +V' howls), talkPitchLine/Fault, talkVoicing, talkLeak, talkStackSlip, talkOvershoot and talkSingFrom ('Plinky' sings the toy's tune). The mic jack 'Prattle in' talks through its mouth. Presets: robot chant, lattice howl.`,
  clock: `The kit's clock. bender.position() returns the kit's counter as bar, beat 0 to 3 and step 0 to 15, the bpm it runs at, and the bars queued changes wait for. Bars count as 'snare bars': '4:4' counts them. await bender.next() resolves within about 16 ms after the next downbeat, next(4) after the next bar divisible by 4, and next('beat') after the next beat. bender.queue(() => { bender.drums({ kick: 'x.x.x.x.' }); bender.set({ dlyFb: 0.9 }) }, 4) lands the set, load, reset, tune, line and drums writes made inside the function on the next bar divisible by 4, exactly on the kit's step; queue(fn, { bar: 32 }) names the bar. A glide inside starts on that bar. queue returns a promise of where the writes landed, and the writes' own results describe the board before the bar. While the kit is stopped, queue lands at once, and stop lands everything waiting. bender.unqueue() drops it.`,
  bay: `The patch bay: four wires, each from a source onto a target. bender.wire('lfo', 'filtHz', { octaves: 1 }) patches a free wire that takes the cutoff an octave up at the LFO's peak and an octave down at its trough. An amount is the push at the source's full swing: -1 to 1 for the LFO, 0 to 1 for an envelope, the mic or a hit, so a quiet one pushes less. { settings: 2 } steps a selector two settings, { by: 0.3 } adds 0.3 to the knob, and a number is the raw depth, -2 to 2. The target is a control key or a bay label such as 'filt cut'; describe(key).wire says how a wire moves it. Wiring a destination again reuses its wire; { wire: 2 } picks one. describe('mod0Src') lists the sources. The LFO is modLfoHz, modLfoShape and modLfoSync, the lanes modLaneA0 to A15, the phrase modPhraseBars and modPhraseShape. bender.unwire(1) or unwire('filtHz') frees a wire; heard() reads each wire's push.`,
  route: `Routing effects. Each bend and pedal runs on master, the whole mix after the summing amp, or on a set of lines, machines and the mic, before the mix bus. bender.route({ Ricochet: ['Clatter', 'Plinky'], Boing: ['Sheet'] }) puts the echo on the kit and the toy and the reverb on Sheet; 'master' or [] puts a unit back. Names ignore case. Units on the same set run in rack order. A set inside a wider one runs first and the wider set hears its output, so echo on Clatter + Plinky then reverb on Clatter + Plinky + Sheet reverbs the echo; sets that only overlap run side by side. route() reads back each unit's lines, its place in the chain, bypass, mix and heard (its return in the last meter), and each machine's own units and the shared ones on its line. listen(ms) lists each heard effect's return peak as effects, and set({ echoLines: 'Clatter+Plinky' }) also works.`,
  tape: `Spool, the tape loop. await bender.tape('78s') rolls a random tape off a shelf; bender.tape() lists the shelves and says whether links work. Any other words search archive.org and load the first of the top hits that has an mp3: tape('moon landing'). A link, tape('https://youtube.com/watch?v=…'), is fetched with yt-dlp, but only on a dev server with yt-dlp installed. It resolves once the tape is on the reel, with its name as tape, or with problem saying what went wrong. Spool keeps the front of a long recording. Loading brings sampleLevel to 0.7 if it was 0. find('spool') lists its controls: sampleSpeed, sampleMode, loopIn, loopOut, loopWear and more.`,
  sound: `Sound. Audio waits for a click: await bender.start() returns running or says to click an empty area. bender.play() starts the kit, bassline and tune; play('song') a demo song, play('drums') the kit alone; stop() stops all. A screenshot measures no sound. await bender.listen(1500) reads the meters that many ms, at most 20000: meters arrived against due, peak dBFS, limiter reduction, lowest toy rail (1 is full), reboots, sources, sourcePeaks, notes, drumHits. bands is each source's dBFS in sub <90 Hz, low, mid 350-1.4k, presence 1.4-5.6k and air; owners is each band's share by source. masked gives each lead the share of its energy under the rest by ${MASK_DB} dB, its top masker and band. Over 0.3 the lead is buried: raise it, cut the masker, patch a unit onto it alone (filtLines, ampLines), or duck it: set({ noiseDuck: 0.8 }), any …Duck. link() returns a URL to this board.`,
  wild: `Calm to wild, and momentary glitches. The arc carries the board toward a wild twin and back over bars, leaving the written board alone: bender.set({ arcDepth: 1, arcShape: 'swell', arcBars: 8 }). Shapes: hold, rise (builds, then snaps back), snap, swell, spikes, weather. arcSeed rolls another twin. A preset keeps the arc running; arcDepth 0 ends it. bender.hold(values or a throw name, span) pushes controls, then lets go by itself, with no undo step: hold('stutter', 500), hold({ glitchMix: 1, glitchProb: 1 }, { bars: 1 }) for the next bar, or { bars: 1, every: 8 } for every eighth bar until bender.release(). Throws: ${THROWS.map(t => t.name).join(', ')}. To tell what changed, listen(2000), act, then listen(2000, { vs: 'last' }).`,
}

const HELP = `window.bender controls bender, a circuit-bent toy keyboard and drum machine on Web Audio. Each call reads or changes what the panel shows, and a person can move a control between your calls. Return arrays and objects as they are: the browser tool cuts a returned string at 1000 characters. Start with bender.summary(). bender.guide(topic) has the rest, in ${Object.keys(GUIDE).length} topics: 'read' board, find, describe; 'change' set, presets, load, undo; 'wild' calm-to-wild arcs and self-undoing glitches; 'route' effects; 'bay' wires; 'music' tune and drums; 'drums' more of the kit; 'perform' mutes, fills, echo, pattern moves; 'line' bassline; 'lead' Howler; 'rot' memory faults; 'sound' start, play, listen, link; 'hit' strikes; 'speak' Prattle; 'tape' Spool; 'clock' position, next, queue.`

type Topic = keyof typeof GUIDE

const isTopic = (topic: string): topic is Topic => Object.hasOwn(GUIDE, topic)

const toUnit = (v: number) => (v >= 0 ? Math.min(v, 1) : 0)

const isStruck = (name: string): name is Struck =>
  Object.hasOwn(STRUCK_HOME, name)

const MAX_LISTEN_MS = 20000
type Amount =
  | number
  | { octaves: number }
  | { settings: number }
  | { by: number }

const refuse = (message: string): never => {
  throw new Error(message)
}

function choiceMatches(choices: readonly string[], asked: string) {
  const lower = asked.toLowerCase()
  const exact = choices.findIndex(c => c.toLowerCase() === lower)
  return exact >= 0
    ? [exact]
    : choices.flatMap((c, i) => (c.toLowerCase().startsWith(lower) ? [i] : []))
}

const wordsOf = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s_.-]+/)
    .filter(Boolean)

// Bay labels sharing a word, or part of one, with what was asked, as 'reverb'
// finds 'verb decay'.
function noDestination(into: string) {
  const def = isControlKey(into) ? SLIDER_BY_KEY.get(into) : undefined
  const words = [...wordsOf(into), ...wordsOf(def?.label ?? '')]
  const near = (SLIDER_BY_KEY.get('mod0Dest')?.choices ?? [])
    .filter(
      label =>
        !label.startsWith('retired') &&
        wordsOf(label).some(l =>
          words.some(
            w =>
              l.length > 2 && w.length > 2 && (w.includes(l) || l.includes(w)),
          ),
        ),
    )
    .slice(0, 6)
  return [
    `no bay destination '${into}'`,
    def &&
      `the bay cannot push ${into}; move it with set, a glide or bender.hold`,
    near.length > 0 && `nearest destinations: ${near.join(', ')}`,
    `give a control key such as filtHz or srHz, or a bay label such as 'filt cut'; describe('mod0Dest').choices lists every label`,
  ]
    .filter(Boolean)
    .join('; ')
}

function destNamed(into: string) {
  const def = SLIDER_BY_KEY.get('mod0Dest')
  const labels = def?.choices ? choiceMatches(def.choices, into) : []
  const byLabel =
    def && labels.length === 1 ? destAt(def.min + labels[0]!) : undefined
  return (
    destFor(into) ??
    byLabel ??
    refuse(
      labels.length > 1
        ? `'${into}' starts more than one bay label: ${labels.map(i => def?.choices?.[i]).join(', ')}`
        : noDestination(into),
    )
  )
}

const AMOUNT_USAGE =
  'an amount is a raw depth from -2 to 2, { octaves: n }, { settings: n } or { by: n }'

const amountText = (amount: unknown) =>
  typeof amount === 'number' ? `${amount}` : JSON.stringify(amount)

const isAmount = (amount: unknown): amount is Amount =>
  typeof amount === 'number' ||
  (typeof amount === 'object' &&
    amount !== null &&
    ['octaves', 'settings', 'by'].some(unit => unit in amount))

function depthFor(dest: LiveDest, amount: unknown) {
  const law: Law = DEST_LAW[dest]
  const wrong = (unit: string) =>
    refuse(`${dest} does not move in ${unit}. ${lawText(dest)}`)
  const unusable = () =>
    refuse(`${amountText(amount)} is no amount; ${AMOUNT_USAGE}`)
  const depth = !isAmount(amount)
    ? unusable()
    : typeof amount === 'number'
      ? amount
      : 'octaves' in amount
        ? law.law === 'oct'
          ? amount.octaves / law.span
          : wrong('octaves')
        : 'settings' in amount
          ? law.law === 'hop'
            ? amount.settings / law.choices
            : wrong('settings')
          : law.law === 'add'
            ? amount.by / (law.scale ?? 1)
            : wrong('knob amounts')
  return Number.isFinite(depth) ? depth : unusable()
}

function inRangeFor(key: ControlKey, asked: Value) {
  const n = numberFor(key, asked)
  const def = SLIDER_BY_KEY.get(key)
  return coerceControl(key, n) === n
    ? n
    : refuse(
        `${key} takes ${def ? `${def.min} to ${def.max} or ${range(def)}` : 'other values'}, not ${asked}`,
      )
}

const slotIndex = (slot: number) =>
  Number.isInteger(slot) && slot >= 1 && slot <= WIRES.length
    ? slot - 1
    : refuse(`wire is 1 to ${WIRES.length}, not ${slot}`)

function wireOn(c: Controls, dest: LiveDest, slot?: number) {
  const id = DEST[dest]
  const at =
    slot !== undefined
      ? slotIndex(slot)
      : ((soldered(c, id) ?? spare(c, id))?.at ??
        refuse(
          `all ${WIRES.length} wires are in use; pass { wire: 1 } to ${WIRES.length} to repatch one, or bender.unwire(n) first`,
        ))
  return OWN_DEPTH[at] === id
    ? refuse(`wire ${at + 1} cannot push its own depth; use another wire`)
    : at
}

const SPEAK_LEVEL = 0.8

const talk = () => engine.talk()

const isLink = (text: string) => /^https?:\/\//i.test(text)

const tapeProblem = () =>
  engine.archiveStep.get() ?? (engine.sampleError.get() || undefined)

const SEARCH_TRIES = 4

const firstThatLoads = async (
  hits: readonly { id: string; title: string }[],
  problem: string | undefined,
): Promise<string | undefined> => {
  const [hit, ...rest] = hits
  const now =
    hit === undefined
      ? problem
      : await engine.loadArchive(hit).then(tapeProblem)
  return hit === undefined || now === undefined
    ? now
    : firstThatLoads(rest, now)
}

const searchOnto = async (words: string) => {
  const hits = await engine.searchArchive(words)
  return firstThatLoads(
    hits.slice(0, SEARCH_TRIES),
    `nothing on archive.org for ${words}`,
  )
}
const BACKLOG = 1.25
const START_WAIT_MS = 1000
const CHOICES_SHOWN = 4
const ROW_HELP_CHARS = 90

declare global {
  interface Window {
    bender?: BenderApi
  }
}

type Value = number | string

interface SetReport {
  applied: Record<string, string>
  adjusted: string[]
  unknown: string[]
  failed: string[]
}

const RACK = [
  ...BENDS.map(b => ({
    group: b.group,
    into: b.into,
    mix: b.mix,
    mute: b.mute,
  })),
  ...PEDALS.map(p => ({
    group: p.group,
    into: p.into,
    mix: p.mix,
    mute: p.mute,
  })),
]

const RACK_BY_NAME = new Map(
  RACK.flatMap(u => [
    [u.group.toLowerCase(), u] as const,
    [u.into.toLowerCase(), u] as const,
  ]),
)

function unitNamed(name: string) {
  const unit = RACK_BY_NAME.get(name.trim().toLowerCase())
  if (!unit)
    throw new Error(
      `no effect named '${name}'; the effects are ${RACK.map(u => u.group).join(', ')}`,
    )
  return unit
}

type Lines = string | readonly string[]

function linesAsked(name: string, asked: Lines) {
  if (typeof asked === 'string') return parseLines(asked)
  if (Array.isArray(asked) && asked.every(a => typeof a === 'string'))
    return asked.length === 0 ? 0 : parseLines(asked.join('+'))
  throw new Error(
    `${name}: give machine names, as ['Clatter', 'Plinky'], or 'master'`,
  )
}

function routeOf(c: Controls) {
  const bundles = bundlesOf(c)
  const order = [...bundles.flatMap(b => b.units), ...masterRun(c)]
  const { returns } = engine.meter.get()
  const machines: Record<string, { own: string[]; shared: string[] }> = {}
  for (const b of bundles)
    for (const name of b.names) {
      const row = (machines[name] ??= { own: [], shared: [] })
      if (b.names.length === 1) row.own.push(...b.units)
      else
        row.shared.push(...b.units.map(u => `${u} on ${b.names.join(' + ')}`))
    }
  return {
    units: Object.fromEntries(
      order.map((stage, i) => {
        const unit = unitNamed(stage)
        return [
          stage,
          {
            lines: linesText(c[unit.into]),
            order: i + 1,
            bypassed: c[unit.mute] > 0.5,
            mix: show(unit.mix, c[unit.mix]),
            heard: (returns[RACK.indexOf(unit)] ?? 0) > SOUND_FLOOR,
          },
        ]
      }),
    ),
    machines,
  }
}

const groupOf = (key: ControlKey) => GROUP_BY_KEY.get(key) ?? 'board'

const show = (key: ControlKey, value: number) => {
  const def = SLIDER_BY_KEY.get(key)
  return def ? formatValue(def, value) : String(value)
}

function firstSentence(text: string) {
  const sentence = /^.*?[.!?](\s|$)/.exec(text)?.[0].trim() ?? text
  return sentence.length > ROW_HELP_CHARS
    ? `${sentence.slice(0, ROW_HELP_CHARS).replace(/\s+\S*$/, '')}…`
    : sentence
}

function range(def: SliderDef) {
  if (def.choices) {
    const more = def.choices.length - CHOICES_SHOWN
    const listed = def.choices.slice(0, CHOICES_SHOWN).join(' | ')
    return `choices ${listed}${more > 0 ? ` | and ${more} more` : ''}`
  }
  const unit = def.unit ? ` ${def.unit}` : ''
  const normal = def.normal ? `, normal ${def.normal[0]}..${def.normal[1]}` : ''
  return `${def.min}..${def.max}${unit}${normal}`
}

function score(def: SliderDef, word: string): number {
  const key = def.key.toLowerCase()
  const label = def.label.toLowerCase()
  if (key === word || label === word) return 100
  if (key.includes(word) || label.includes(word)) return 50
  if (groupOf(def.key).toLowerCase().includes(word)) return 20
  if (def.choices?.some(c => c.toLowerCase().includes(word))) return 15
  return def.help.toLowerCase().includes(word) ? 5 : 0
}

// A query naming a group or a label as a phrase ranks that group's controls
// above controls that match its words one at a time, so 'tape delay' lists the
// Tape delay controls before tapeMix.
function search(query: string, limit: number) {
  const phrase = query.toLowerCase().trim()
  const words = phrase.split(/\s+/).filter(Boolean)
  const some =
    words.length > 1 &&
    !ALL_SLIDERS.some(def => words.every(w => score(def, w) > 0))
  return ALL_SLIDERS.map(def => {
    const scores = words.map(w => score(def, w))
    // With no control matching every word, rank those matching some.
    if (!some && scores.includes(0)) return { def, score: 0 }
    const named = `${groupOf(def.key)} ${def.label}`.toLowerCase()
    return {
      def,
      score:
        scores.reduce((a, b) => a + b, 0) +
        (words.length > 1 && named.includes(phrase) ? 100 : 0) +
        (def.role && scores.some(n => n > 0) ? 5 : 0),
    }
  })
    .filter(hit => hit.score > 0)
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(hit => hit.def)
}

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    row = next
  }
  return row[b.length]!
}

// How the control keys shorten words a guess spells out.
const KEY_ABBREVIATIONS = new Map([
  ['delay', 'dly'],
  ['reverb', 'rev'],
  ['feedback', 'fb'],
])

function unknownKey(name: string) {
  const lower = name.toLowerCase()
  const near = CONTROL_KEYS.map(key => ({
    key,
    d: distance(lower, key.toLowerCase()),
  }))
    .filter(k => k.d <= Math.max(2, Math.floor(name.length / 4)))
    .toSorted((a, b) => a.d - b.d)
    .slice(0, 3)
  if (near.length > 0)
    return `${name}: no control has this key; closest keys: ${near.map(k => k.key).join(', ')}`
  const words = wordsOf(name)
  const short = words.map(w => KEY_ABBREVIATIONS.get(w) ?? w)
  const meant = [
    ...new Set([...search(short.join(' '), 2), ...search(words.join(' '), 2)]),
  ].map(def => `${def.key} (${groupOf(def.key)}: ${def.label})`)
  return `${name}: no control has this key; ${meant.length > 0 ? `did you mean ${meant.join(', ')}? ` : ''}bender.find(words) searches the controls`
}

// Choices that are bar counts, where a number means bars rather than a position
// in the list.
const BAR_COUNTS: ReadonlySet<ControlKey> = new Set([
  'arcBars',
  'modPhraseBars',
])

// A number outside a selector's positions can still name a choice by the number
// it is labelled with, as 8 names the 8′ range.
function labelled(key: ControlKey, n: number) {
  const def = SLIDER_BY_KEY.get(key)
  const counted = BAR_COUNTS.has(key)
  if (!def?.choices || (!counted && n >= def.min && n <= def.max))
    return undefined
  const found = def.choices.flatMap((c, i) =>
    Number.parseFloat(c) === n ? [i] : [],
  )
  if (found.length === 1) return def.min + found[0]!
  if (counted) throw new Error(`no choice is ${n}; ${range(def)}`)
  return undefined
}

function numberFor(key: ControlKey, asked: Value): number {
  if (typeof asked === 'number') {
    if (!Number.isFinite(asked)) throw new Error('not a finite number')
    return labelled(key, asked) ?? asked
  }
  if (JACK_KEYS.has(key)) return parseLines(asked)
  const def = SLIDER_BY_KEY.get(key)
  if (!def?.choices) {
    const n = Number(asked)
    if (asked.trim() === '' || !Number.isFinite(n))
      throw new Error(`'${asked}' is not a number`)
    return n
  }
  const found = choiceMatches(def.choices, asked)
  if (found.length !== 1)
    throw new Error(
      `${found.length > 1 ? `'${asked}' matches more than one choice` : `no choice matches '${asked}'`}; ${range(def)}`,
    )
  return def.min + found[0]!
}

interface Queued {
  cut: Partial<Controls>
  glide: Partial<Controls>
  glides: Map<ControlKey, Length>
  force: Set<ControlKey>
  hits: (() => void)[]
}

let queueing: Queued | null = null

const queuedBoard = () => ({ ...engine.controls.get(), ...queueing?.cut })

function land(
  patch: Partial<Controls>,
  glide: unknown,
  force?: ReadonlySet<ControlKey>,
  spans?: ReadonlyMap<ControlKey, number>,
) {
  const length = lengthOf(glide)
  const board = engine.controls.get()
  const seconds = secondsAt(
    length,
    patch.drumBpm === board.drumBpm ? undefined : patch.drumBpm,
  )
  if (queueing && seconds > 0) {
    Object.assign(queueing.glide, patch)
    for (const key of CONTROL_KEYS)
      if (patch[key] !== undefined) queueing.glides.set(key, length)
    for (const key of force ?? []) queueing.force.add(key)
  } else if (queueing) {
    Object.assign(queueing.cut, patch)
  } else if (
    CONTROL_KEYS.some(k => patch[k] !== undefined && patch[k] !== board[k])
  ) {
    engine.morphNow({ ...board, ...patch }, seconds, force, spans)
    engine.flush()
  }
}

const BEAT = 4
// A change aimed nearer its downbeat than this goes to the next one, since the
// meter it was aimed from is up to one meter period old.
const CUE_LEAD_MS = 25

type Bars = number | 'bar' | 'beat'

type Glide = number | { bars: Bars }

function runOf(bars: unknown) {
  const steps = Math.round(
    (bars === 'bar' ? 1 : bars === 'beat' ? 1 / BEAT : Number(bars)) * STEPS,
  )
  if (!(steps >= 1))
    throw new Error(
      `'${String(bars)}' is not a count of bars; use 'bar', 'beat', or a number such as 4, 0.25 for a beat or 1/16 for a step`,
    )
  return steps
}

function lengthOf(glide: unknown) {
  const seconds = Number(glide ?? 0)
  return typeof glide === 'object' && glide !== null && 'bars' in glide
    ? { steps: runOf(glide.bars) }
    : Number.isFinite(seconds)
      ? { seconds: Math.max(seconds, 0) }
      : refuse(
          `'${typeof glide === 'string' || typeof glide === 'number' ? String(glide) : JSON.stringify(glide)}' is not a glide; give seconds such as 4, or bars as { bars: 8 }`,
        )
}

type Length = ReturnType<typeof lengthOf>

function stepMs(bpm: number | undefined) {
  const metered = engine.meter.get().drumStepMs
  return bpm === undefined && engine.running.get() && metered > 0
    ? metered
    : 15000 / Math.max(bpm ?? engine.controls.get().drumBpm, 1)
}

const secondsAt = (length: Length, bpm?: number) =>
  length.steps === undefined
    ? length.seconds
    : (length.steps * stepMs(bpm)) / 1000

const counting = () => engine.drumsPlaying.get() && engine.running.get()

function kitState() {
  return counting()
    ? 'running'
    : engine.drumsPlaying.get()
      ? audioState()
      : 'stopped: bender.play() starts the counter'
}

function position() {
  const m = engine.meter.get()
  const step = m.tick % STEPS
  return {
    bar: Math.floor(m.tick / STEPS),
    beat: Math.floor(step / BEAT),
    step,
    bpm: m.drumStepMs > 0 ? Number((15000 / m.drumStepMs).toFixed(1)) : 0,
    kit: kitState(),
    waiting: engine.cueTicks().map(t => `bar ${Math.floor(t / STEPS)}`),
  }
}

function nextDownbeat(bars: Bars = 1) {
  const run = runOf(bars)
  if (!counting()) throw new Error(`the kit is ${kitState()}`)
  const from = Math.floor(engine.meter.get().tick / run)
  return new Promise<ReturnType<typeof position>>((resolve, reject) => {
    const done = () => {
      offMeter()
      offRun()
      offAudio()
    }
    const offMeter = engine.meter.subscribe(() => {
      if (Math.floor(engine.meter.get().tick / run) !== from) {
        done()
        resolve(position())
      }
    })
    const offRun = engine.drumsPlaying.subscribe(() => {
      if (!engine.drumsPlaying.get()) {
        done()
        reject(new Error('the kit stopped before the downbeat'))
      }
    })
    const offAudio = engine.running.subscribe(() => {
      if (!engine.running.get()) {
        done()
        reject(
          new Error(`the audio stopped before the downbeat: ${audioState()}`),
        )
      }
    })
  })
}

function cueAt(when: Bars | { bar: number }) {
  const tick = engine.meter.get().tick
  if (typeof when === 'object') {
    const at = Math.round(when.bar) * STEPS
    if (!(at >= 0 && at < CYCLE))
      throw new Error(`{ bar: ${when.bar} } is not a bar of the counter`)
    if (at <= tick && counting())
      throw new Error(
        `bar ${when.bar} has begun or passed; the counter is on bar ${Math.floor(tick / STEPS)}`,
      )
    return { at, every: 0 }
  }
  const every = runOf(when)
  const first = (Math.floor(tick / every) + 1) * every
  const at = engine.msUntil(first) < CUE_LEAD_MS ? first + every : first
  return { at: at % CYCLE, every }
}

function queue(write: () => unknown, when: Bars | { bar: number } = 1) {
  if (queueing) throw new Error('queue cannot run inside another queue')
  if (typeof write !== 'function')
    throw new Error(
      "queue takes a function that writes, as bender.queue(() => bender.drums({ kick: 'x...' }), 4)",
    )
  const { at, every } = cueAt(when)
  const taken: Queued = {
    cut: {},
    glide: {},
    glides: new Map(),
    force: new Set(),
    hits: [],
  }
  queueing = taken
  try {
    if (write() instanceof Promise)
      throw new Error(
        'queue takes a plain function; writes after an await are not queued',
      )
  } finally {
    queueing = null
  }
  const now = !counting()
  return engine.cue(taken.cut, at, every).then(tick => {
    if (tick !== null) {
      const seconds = new Map(
        [...taken.glides].map(
          ([key, length]) =>
            [key, secondsAt(length, taken.cut.drumBpm)] as const,
        ),
      )
      const longest = Math.max(0, ...seconds.values())
      const spans = new Map(
        [...seconds].map(([key, s]) => [key, s / longest] as const),
      )
      land(taken.glide, longest, taken.force, spans)
      for (const fire of taken.hits) fire()
    }
    return {
      landed:
        tick === null
          ? 'dropped by unqueue'
          : now
            ? 'at once, as the kit is not running'
            : `on bar ${Math.floor(tick / STEPS)}`,
      ...position(),
    }
  })
}

function changed(c: Controls) {
  return ALL_SLIDERS.filter(
    def =>
      !EDITOR_KEYS.has(def.key) && c[def.key] !== DEFAULT_CONTROLS[def.key],
  )
}

function tuneLines(c: Controls) {
  const len = asTuneLen(c.tuneLen)
  return TUNE_LANE_KEYS.map((_, lane) => laneSteps(c, lane).slice(0, len))
    .filter((steps, lane) => lane === 0 || steps.some(isNote))
    .map(laneText)
}

const LINE_TARGETS = [
  {
    name: 'Growler',
    level: 'monoLevel',
    mute: 'monoMute',
    gate: 'monoKeyGate',
  },
  { name: 'Glint', level: 'fmLevel', mute: 'fmMute', gate: 'fmKeyGate' },
  { name: 'Parlor', level: 'pcmLevel', mute: 'pcmMute', gate: 'pcmKeyGate' },
  { name: 'Howler', level: 'leadLevel', mute: 'leadMute', gate: 'leadKeyGate' },
] as const satisfies readonly {
  name: string
  level: ControlKey
  mute: ControlKey
  gate: ControlKey
}[]

function playedBy(c: Controls) {
  return Object.fromEntries(
    LINE_TARGETS.filter(
      t => c[t.level] > 0 && c[t.mute] === 0 && followsGate(c[t.gate]),
    ).map(t => [
      t.name,
      gateLane(c[t.gate]) < 0 ? 'every lane' : show(t.gate, c[t.gate]),
    ]),
  )
}

// A card's footage moves every note it plays, and an agent hears none of it:
// listen names the written notes. Growler's stock 32′ puts a line written at A2
// down at 27 Hz; Howler's 8′ plays it as written.
function sounds(c: Controls, steps: readonly number[], stage: CardStage) {
  const notes = steps.filter(isNote)
  const elsewhere = stage === 'Growler' && Math.round(c.monoSeqTo) !== 0
  if (notes.length === 0 || elsewhere) return undefined
  const footage = keyOf(stage, 'Range1')
  const shift = 12 * Math.round(c[footage])
  const lo = semitoneName(Math.min(...notes) + shift)
  const hi = semitoneName(Math.max(...notes) + shift)
  return `${lo} to ${hi}, at ${stage}'s ${show(footage, c[footage])} osc 1 range`
}

// What a fault left in the RAM, where it no longer holds what was written.
function ramOf(stage: CardStage, len: number) {
  const m = engine.meter.get()
  const card = CARDS[stage]
  const damage = m[card.damage]
  return damage === 0
    ? undefined
    : {
        line: laneText(Array.from(m[card.ram].subarray(0, len))),
        accent: seqFlagsText(...flagWords(m[card.flags], 1), len),
        slide: seqFlagsText(...flagWords(m[card.flags], 2), len),
      }
}

function flagWords(flags: Uint8Array, bit: number): [number, number] {
  const words: [number, number] = [0, 0]
  for (const [s, f] of flags.entries())
    if (f & bit) words[s < 16 ? 0 : 1] |= seqFlagBit(s)
  return words
}

function lineOf(c: Controls, stage: CardStage = 'Growler') {
  const card = CARDS[stage]
  const [on, sync] = [keyOf(stage, 'SeqOn'), keyOf(stage, 'SeqSync')]
  const len = asTuneLen(c[keyOf(stage, 'SeqLen')])
  const flags = (keys: readonly [ControlKey, ControlKey]) =>
    seqFlagsText(c[keys[0]], c[keys[1]], len)
  const steps = card.steps.slice(0, len).map(k => c[k])
  const ram = ramOf(stage, len)
  return {
    line: laneText(steps),
    sounds: sounds(c, steps, stage),
    accent: flags(card.accents),
    slide: flags(card.slides),
    on: show(on, c[on]),
    ...(stage === 'Growler' && {
      'plays on': show('monoSeqTo', c.monoSeqTo),
    }),
    sync: show(sync, c[sync]),
    ...(ram && { ram }),
  }
}

function restoreLine(stage: CardStage) {
  const fire = () => engine.restoreLine(CARDS[stage].prefix)
  if (queueing) queueing.hits.push(fire)
  else fire()
}

const lineRuns = (c: Controls, stage: CardStage) =>
  engine.lineRuns(c, c[keyOf(stage, 'SeqSync')])

// What stands between the line and the speaker, in the words of the controls
// that fix it.
function lineWarnings(c: Controls, stage: CardStage = 'Growler') {
  const target =
    stage === 'Howler'
      ? LINE_TARGETS[SEQ_TO_LEAD]
      : (LINE_TARGETS[Math.round(c.monoSeqTo)] ?? LINE_TARGETS[0])
  const notes: string[] = []
  if (c[target.level] === 0)
    notes.push(`${target.level} is 0, so ${target.name} is silent`)
  if (c[target.mute] !== 0)
    notes.push(`${target.mute} is on, so ${target.name} is muted`)
  if (followsGate(c[target.gate]) && engine.songPlaying.get())
    notes.push(
      `${target.name} also plays the toy's tune; set ${target.gate}: 'no, cut' to hear the line alone`,
    )
  if (!lineRuns(c, stage))
    notes.push(
      c[keyOf(stage, 'SeqSync')] === 0
        ? "unsynced, the line runs with the toy's song, which is stopped; bender.play('song') starts both"
        : 'the kit clocks the line and is stopped; bender.play() starts both',
    )
  return notes
}

const lineState = (c: Controls, stage: CardStage) =>
  `${lineRuns(c, stage) ? 'playing' : 'stopped'} on ${stage === 'Howler' ? 'Howler' : show('monoSeqTo', c.monoSeqTo)}`

const targetOf = (on: Value | undefined) =>
  on === undefined ? undefined : inRangeFor('monoSeqTo', on)

const stageOf = (target: number | undefined): CardStage =>
  target === SEQ_TO_LEAD ? 'Howler' : 'Growler'

const barsText = (bars: number) => `${bars}:${bars}`

const PANEL_ROWS = [...GRID_ROWS, THROW_ROW]

function drumLines(c: Controls) {
  const rows: Record<string, string> = {}
  for (const row of PANEL_ROWS) {
    const maybe = row.maybe ? c[row.maybe] : 0
    const ghost = row.ghost ? c[row.ghost] : 0
    if (c[row.key] === 0 && maybe === 0 && ghost === 0) continue
    rows[row.label] = rowText(c[row.key], maybe, c[row.len], ghost)
  }
  for (const [v, key] of COND_KEYS.entries())
    if (c[key] !== 0)
      rows[`${DRUM_VOICES[v]!.label} bars`] = CONDS[asCond(c[key])]!
  for (const [name, row] of Object.entries(CELL_ROWS))
    if (row.keys.some(k => c[k] !== 0))
      rows[name] = row.keys.map(k => row.write(c[k])).join('')
  if (c.drumEventEvery !== 0)
    rows['event every'] = barsText(EVENT_EVERY[asEventEvery(c.drumEventEvery)]!)
  if (STEP_COND_KEYS.some(k => c[k] !== 0))
    rows['step bars'] = STEP_COND_KEYS.map(k => stepCondText(c[k])).join(' ')
  if (c.drumRowMute !== 0)
    rows.mute = DRUM_VOICES.filter((_, v) => c.drumRowMute & voiceBit(v))
      .map(v => v.label)
      .join(', ')
  if (c.drumFill > 0.5) rows.fill = 'on'
  return rows
}

const stepCondText = (v: number) => {
  const c = asStepCond(v)
  return c === 0 ? '.' : STEP_CONDS[c]!
}

function parseStepConds(text: string) {
  const trimmed = text.trim()
  const tokens = trimmed === 'off' || trimmed === '' ? [] : trimmed.split(/\s+/)
  if (tokens.length > STEPS)
    throw new Error(`${tokens.length} columns; the maximum is ${STEPS}`)
  return Array.from({ length: STEPS }, (_, s) => {
    const token = tokens[s] ?? '.'
    const at =
      token === '.' ? 0 : (STEP_CONDS as readonly string[]).indexOf(token)
    if (at < 0)
      throw new Error(
        `'${token}' is not a step condition; use . or one of ${STEP_CONDS.join(', ')}`,
      )
    return at
  })
}

function parseMute(text: string) {
  const names = text
    .split(',')
    .map(squash)
    .filter(n => n !== '' && n !== 'none' && n !== 'off')
  return names.reduce((mask, name) => {
    const v = DRUM_VOICES.findIndex(d => squash(d.label) === name)
    if (v < 0)
      throw new Error(
        `mute takes kit voices separated by commas: ${DRUM_VOICES.map(d => d.label).join(', ')}`,
      )
    return mask | voiceBit(v)
  }, 0)
}

const ON_WORDS = ['on', '1', 'true', 'x']
const OFF_WORDS = ['off', '0', 'false', '.', '']

function parseSwitch(name: string, text: string) {
  const word = text.trim().toLowerCase()
  if (!ON_WORDS.includes(word) && !OFF_WORDS.includes(word))
    throw new Error(`${name} takes on or off`)
  return ON_WORDS.includes(word) ? 1 : 0
}

const squash = (name: string) => name.toLowerCase().replace(/\s/g, '')
const isCellRow = (name: string): name is CellRow =>
  Object.hasOwn(CELL_ROWS, name)

const audioState = () =>
  engine.running.get()
    ? 'running'
    : 'suspended: click an empty area of the page, then call bender.start() again'

const presetName = (c: Controls) =>
  presetNameFor(c) ??
  (CONTROL_KEYS.every(k => c[k] === DEFAULT_CONTROLS[k]) ? 'stock' : 'modified')

const noteNames = (notes: Set<number>) =>
  [...notes].toSorted((a, b) => a - b).map(semitoneName)

const decibels = (x: number) =>
  x > 1e-5 ? `${(20 * Math.log10(x)).toFixed(1)} dBFS` : 'silent'

function link() {
  const { origin, pathname } = window.location
  return `${origin}${pathname}#${boardHash('#set=', engine.controls.get(), farBoard.get())}`
}

function summary() {
  const c = engine.controls.get()
  const h = engine.history.get()
  const busy = [
    engine.morphProgress.get() !== null && 'gliding',
    engine.hunting.get() && 'hunting',
    engine.drifting.get() && 'drifting',
    engine.recording.get() && 'recording',
    ...holding().map(held => `holding ${held}`),
  ].filter(Boolean)
  return {
    audio: audioState(),
    song: engine.songPlaying.get()
      ? `playing ${show('chipTune', c.chipTune)}${c.chipLevel === 0 ? ', silent at chipLevel 0' : ''}`
      : 'stopped',
    line: c.monoSeqOn === 0 ? 'off' : lineState(c, 'Growler'),
    lead: c.leadSeqOn === 0 ? 'off' : lineState(c, 'Howler'),
    drums: engine.drumsPlaying.get()
      ? `playing at ${show('drumBpm', c.drumBpm)}`
      : 'stopped',
    preset: presetName(c),
    changed: changed(c).length,
    busy: busy.length > 0 ? busy.join(', ') : 'idle',
    undo: h.past.length,
    redo: h.future.length,
  }
}

const PLAYERS = MACHINES.flatMap(m =>
  'keybed' in m ? [{ name: m.name, notes: engine.notesOn[m.keybed] }] : [],
)

let lastReading: Reading | undefined

async function listen(ms: Value = 1500, opts: { vs?: string } = {}) {
  const was = lastReading
  if (opts.vs !== undefined && opts.vs !== 'last')
    throw new Error(`listen compares with { vs: 'last' }, the reading before`)
  const asked = typeof ms === 'string' && ms.trim() === '' ? NaN : Number(ms)
  if (Number.isNaN(asked))
    throw new Error(
      `listen takes milliseconds, as listen(1500); '${ms}' is not a number`,
    )
  if (!engine.running.get()) return { audio: audioState() }
  const span = Math.min(Math.max(asked, 100), MAX_LISTEN_MS)
  const start = engine.meter.get()
  const perSecond = engine.sampleRate() / BLOCK / METER_EVERY
  let meters = 0
  let peak = 0
  let duck = 0
  let rail = 1
  let arc = 0
  let hits = 0
  let sounding = 0
  const loudest = CHANNELS.map(() => 0)
  const effectPeaks = RACK.map(() => 0)
  const strays = new Set<string>()
  const played = PLAYERS.map(() => new Set<number>())
  const tally = new BandTally(BAND_ROWS)
  // Each meter message carries peaks since the previous one, so the first
  // message after subscribing covers audio from before this call.
  let first = true
  const pushed = new Set(heldNow())
  const off = engine.meter.subscribe(() => {
    for (const name of heldNow()) pushed.add(name)
    if (first) {
      first = false
      return
    }
    const m = engine.meter.get()
    meters++
    peak = Math.max(peak, m.peak)
    duck = Math.max(duck, m.duck)
    rail = Math.min(rail, m.rail)
    arc = Math.max(arc, m.arc)
    hits |= m.hits
    for (const name of strayNames(m.strays)) strays.add(name)
    for (const [i, channel] of CHANNELS.entries()) {
      const tap = m.taps[channel.tap] ?? 0
      if (tap > SOUND_FLOOR) sounding |= 1 << i
      loudest[i] = Math.max(loudest[i]!, tap)
    }
    for (let u = 0; u < effectPeaks.length; u++)
      effectPeaks[u] = Math.max(effectPeaks[u]!, m.returns[u] ?? 0)
    for (const [i, player] of PLAYERS.entries())
      for (const n of player.notes.get()) played[i]!.add(n)
    tally.add(m.bands)
  })
  engine.watchBands(true)
  await new Promise(resolve => setTimeout(resolve, span))
  off()
  engine.watchBands(false)
  if (meters === 0)
    return {
      audio: audioState(),
      meters: 'no meter messages arrived from the audio worklet',
    }
  const heard = CHANNELS.flatMap((c, i) =>
    sounding & (1 << i)
      ? [{ name: c.name, row: c.tap, peak: loudest[i]! }]
      : [],
  )
  const sources = heard.map(c => c.name)
  // A machine at level 0 still runs its tune, and its notes would read as
  // music nobody can hear.
  const notes = Object.fromEntries(
    PLAYERS.flatMap((player, i) =>
      sources.includes(player.name) && played[i]!.size > 0
        ? [[player.name, noteNames(played[i]!)]]
        : [],
    ),
  )
  const reading = {
    seconds: span / 1000,
    // What the worklet actually delivered, against what it owes. It posts one
    // meter every METER_EVERY blocks from inside its render, so the rate is the
    // one reading on the board that says whether the audio thread is keeping
    // up: short of its own budget means blocks went unrendered, which is a hole
    // in the sound rather than anything the panel did. Over budget means the
    // page's own thread stalled and then took a backlog at once, which an agent
    // otherwise reads as the meters being broken.
    meters: `${meters} in ${(span / 1000).toFixed(1)}s, ${perSecond.toFixed(1)}/s expected${meters > perSecond * (span / 1000) * BACKLOG ? '; more than due, so the page lagged and delivered a backlog, and the readings span more time than asked' : ''}`,
    peak: decibels(peak),
    limiter: `${(-20 * Math.log10(1 - duck)).toFixed(2)} dB gain reduction`,
    rail: Number(rail.toFixed(2)),
    reboots: engine.meter.get().reboots - start.reboots,
    sources,
    sourcePeaks: Object.fromEntries(heard.map(c => [c.name, decibels(c.peak)])),
    notes,
    bands: tally.bands(heard),
    owners: tally.owners(heard),
    masked: tally.masking(
      heard.filter(c => c.name === 'Prattle' || Object.hasOwn(notes, c.name)),
      heard,
    ),
    drumHits: DRUM_VOICES.filter((_, v) => hits & (1 << v)).map(v => v.label),
    wander: [...strays],
    effects: Object.fromEntries(
      RACK.flatMap((u, i) =>
        effectPeaks[i]! > SOUND_FLOOR
          ? [[u.group, decibels(effectPeaks[i]!)]]
          : [],
      ),
    ),
    arc: Number(arc.toFixed(2)),
    ...(pushed.size > 0 && { held: [...pushed] }),
  }
  lastReading = reading
  return opts.vs === undefined
    ? reading
    : was
      ? {
          changed: compareReadings(was, reading),
          ...(reading.held && { held: reading.held }),
        }
      : { ...reading, changed: ['no earlier reading to compare with'] }
}

function patchFor(changes: Record<string, Value>) {
  const applied: Record<string, string> = {}
  const adjusted: string[] = []
  const unknown: string[] = []
  const failed: string[] = []
  const patch: Partial<Controls> = {}
  const named = new Set<ControlKey>()
  for (const [asName, asked] of Object.entries(changes)) {
    const into = INTO_ALIAS.get(asName)
    const name = into ?? asName
    if (!isControlKey(name)) {
      unknown.push(unknownKey(name))
      continue
    }
    try {
      const want =
        into && typeof asked === 'number'
          ? linesFromJack(asked)
          : numberFor(name, asked)
      const got = coerceControl(name, want)
      if (got !== want)
        adjusted.push(`${name}: asked ${asked}, set ${show(name, got)}`)
      patch[name] = got
      named.add(name)
      applied[name] = show(name, got)
    } catch (e) {
      failed.push(`${name}: ${errorText(e)}`)
    }
  }
  return { patch, named, applied, adjusted, unknown, failed }
}

const isPlainObject = (v: unknown) =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function rawBenderApi(start: Partial<Controls>) {
  return {
    help: HELP,

    guide(topic = '') {
      if (!isTopic(topic))
        throw new Error(
          `no guide topic '${topic}'; topics: ${Object.keys(GUIDE).join(', ')}`,
        )
      return GUIDE[topic]
    },

    summary,

    route(changes?: Record<string, Lines>) {
      if (changes !== undefined) {
        if (!isPlainObject(changes))
          throw new Error(
            "route takes an object of effects and their lines, as route({ Boing: ['Sheet'] })",
          )
        const patch: Partial<Controls> = {}
        for (const [name, asked] of Object.entries(changes)) {
          const unit = unitNamed(name)
          patch[unit.into] = linesAsked(name, asked)
        }
        land(patch, 0)
      }
      return routeOf(engine.controls.get())
    },

    async heard() {
      if (!engine.running.get()) return { audio: audioState() }
      const probed = await engine.probe()
      if (!probed)
        return {
          audio: audioState(),
          heard: 'the audio worklet did not answer',
        }
      const c = engine.controls.get()
      const moved = ALL_SLIDERS.flatMap(def => {
        const at = probed.heard[IDX[def.key]]!
        return EDITOR_KEYS.has(def.key) ||
          Math.abs(at - c[def.key]) <= Math.max(def.step, 1e-6) / 2
          ? []
          : [
              `${def.key} = ${formatValue(def, at)}  (written ${formatValue(def, c[def.key])})`,
            ]
      })
      const wires = WIRES.flatMap(({ src, dest }, w) => {
        const push = probed.wires[w]!
        const srcDef = SLIDER_BY_KEY.get(src)
        const destDef = SLIDER_BY_KEY.get(dest)
        return Number.isNaN(push) || !srcDef || !destDef
          ? []
          : [
              `wire ${w + 1}: ${formatValue(srcDef, c[src])} into ${formatValue(destDef, c[dest])}, pushing ${push.toFixed(2)}`,
            ]
      })
      return { moved, wires }
    },

    board() {
      const c = engine.controls.get()
      return {
        preset: presetName(c),
        controls: changed(c).map(
          def =>
            `${def.key} = ${formatValue(def, c[def.key])}  (${groupOf(def.key)}: ${def.label}, default ${formatValue(def, DEFAULT_CONTROLS[def.key])})`,
        ),
        song: show('chipTune', c.chipTune),
        tune: tuneLines(c),
        drums: drumLines(c),
        ...(c.monoSeqOn !== 0 && { line: lineOf(c) }),
        ...(c.leadSeqOn !== 0 && { lead: lineOf(c, 'Howler') }),
      }
    },

    find(query = '', limit = 8) {
      if (query.trim() === '')
        return GROUPS.map(g => `${g.name} (${g.sliders.length} controls)`)
      const c = engine.controls.get()
      return search(query, limit).map(
        def =>
          `${def.key} = ${formatValue(def, c[def.key])}  ${groupOf(def.key)}: ${def.label}${def.role ? ` (${def.role})` : ''}, ${range(def)}. ${firstSentence(def.help)}`,
      )
    },

    wire(
      from: Value,
      into: string,
      amount: Amount = 0.5,
      { wire: slot }: { wire?: number } = {},
    ) {
      const src = inRangeFor('mod0Src', from)
      const dest = destNamed(into)
      const at =
        src === SRC_OFF
          ? refuse(`'${from}' is no source; bender.unwire(n) frees a wire`)
          : wireOn(queuedBoard(), dest, slot)
      const { src: srcKey, dest: destKey, depth: depthKey } = WIRES[at]!
      const depth = depthFor(dest, amount)
      const got = coerceControl(depthKey, depth)
      const patch: Partial<Controls> = {}
      patch[srcKey] = src
      patch[destKey] = DEST[dest]
      patch[depthKey] = got
      land(patch, 0, new Set([srcKey, destKey, depthKey]))
      return {
        wire: at + 1,
        from: show(srcKey, src),
        into: show(destKey, DEST[dest]),
        depth: show(depthKey, got),
        ...(Math.abs(got - depth) > 1e-9 && {
          adjusted: `asked depth ${Math.round(depth * 1000) / 1000}, set ${show(depthKey, got)}`,
        }),
        law: lawText(dest),
      }
    },

    unwire(which: number | string) {
      const at =
        typeof which === 'number'
          ? slotIndex(which)
          : (soldered(queuedBoard(), DEST[destNamed(which)])?.at ??
            refuse(`no wire is patched into '${which}'`))
      const { src } = WIRES[at]!
      const patch: Partial<Controls> = {}
      patch[src] = SRC_OFF
      land(patch, 0, new Set([src]))
      return { unwired: at + 1 }
    },

    describe(key: string) {
      const def = isControlKey(key) ? SLIDER_BY_KEY.get(key) : undefined
      if (!def) {
        const group = GROUPS.find(
          g => g.name.toLowerCase() === key.toLowerCase(),
        )
        throw new Error(
          group
            ? `'${key}' is a group; bender.find('${group.name}') lists its controls`
            : unknownKey(key),
        )
      }
      const c = engine.controls.get()
      return {
        key: def.key,
        group: groupOf(def.key),
        label: def.label,
        value: formatValue(def, c[def.key]),
        default: formatValue(def, DEFAULT_CONTROLS[def.key]),
        range: def.choices ? undefined : range(def),
        step: def.step,
        choices: def.choices?.join(' | '),
        help: def.help,
        wire: wireLaw(def.key),
      }
    },

    set(
      changes: Record<string, Value> | string,
      ...rest: [glide?: Glide] | [value: Value, glide?: Glide]
    ): SetReport {
      if (typeof changes === 'string')
        return this.set(
          {
            [changes]:
              typeof rest[0] === 'object'
                ? JSON.stringify(rest[0])
                : (rest[0] ?? ''),
          },
          rest[1] ?? 0,
        )
      const { patch, named, ...report } = patchFor(changes)
      land(patch, rest[0], named)
      return report
    },

    presets(query = '') {
      const lower = query.toLowerCase()
      const rows = PRESETS.filter(
        p =>
          p.name.toLowerCase().includes(lower) ||
          p.blurb.toLowerCase().includes(lower),
      ).map(p => `${p.name}: ${p.blurb}`)
      return rows.length > 0
        ? rows
        : [
            `no preset name or blurb says '${query}'; try one word, such as drone, noise, acid or techno, or presets() for all`,
          ]
    },

    hold(what: string | Record<string, Value>, span?: HoldSpan) {
      if (queueing)
        throw new Error(
          'hold times itself; call it outside queue, as hold(values, { bars: 1 })',
        )
      if (typeof what === 'string') {
        const found = THROWS.find(t => t.name === squash(what))
        if (!found)
          throw new Error(
            `no throw named '${what}'; throws: ${THROWS.map(t => t.name).join(', ')}; or give values, as hold({ glitchMix: 1 }, 500)`,
          )
        const when = startHold(
          found.name,
          () => found.push(engine.controls.get()),
          span,
        )
        return {
          held: found.name,
          when,
          does: found.blurb,
          warnings: engine.running.get() ? [] : [audioState()],
        }
      }
      if (!isPlainObject(what))
        throw new Error(
          "hold takes values or a throw name, as hold({ glitchMix: 1 }, 500) or hold('stutter', 500)",
        )
      const { patch, applied, adjusted, unknown, failed } = patchFor(what)
      const bad = [...unknown, ...failed]
      if (bad.length > 0) throw new Error(`nothing held. ${bad.join('; ')}`)
      const name = Object.keys(patch).join('+')
      if (name === '') throw new Error('nothing to hold')
      const when = startHold(name, () => patch, span)
      return {
        held: name,
        when,
        values: applied,
        ...(adjusted.length > 0 && { adjusted }),
        warnings: engine.running.get() ? [] : [audioState()],
      }
    },

    release,

    load(name: string, glide: Glide = 0) {
      const lower = name.toLowerCase()
      if (lower === '')
        throw new Error('name a preset; bender.presets() lists them')
      const preset =
        PRESETS.find(p => p.name.toLowerCase() === lower) ??
        PRESETS.find(p => p.name.toLowerCase().startsWith(lower))
      if (!preset)
        throw new Error(
          `no preset named '${name}'; bender.presets() lists all ${PRESETS.length}`,
        )
      release()
      const board = applyPreset(preset, engine.controls.get())
      land(board, glide)
      layBench(board)
      if (preset.shelf) void engine.fillFromShelf(preset.shelf)
      return { loaded: preset.name, blurb: preset.blurb, ...summary() }
    },

    reset(glide: Glide = 0) {
      release()
      // Its bypasses are forced, since a morph leaves those as they are.
      land(
        { ...DEFAULT_CONTROLS, ...start },
        glide,
        new Set(Object.keys(start).filter(isControlKey)),
      )
      layBench({ ...DEFAULT_CONTROLS, ...start })
      return summary()
    },

    undo() {
      engine.undo(0)
      engine.flush()
      return summary()
    },

    redo() {
      engine.redo(0)
      engine.flush()
      return summary()
    },

    tune(lanes: string | string[]) {
      const texts = typeof lanes === 'string' ? [lanes] : lanes
      if (texts.length === 0 || texts.length > TUNE_LANES)
        throw new Error(`tune accepts 1 to ${TUNE_LANES} strings`)
      const parsed = texts.map((text, lane) => {
        try {
          return parseLane(text)
        } catch (e) {
          throw new Error(`lane ${lane + 1}: ${errorText(e)}`, { cause: e })
        }
      })
      const len = Math.max(...parsed.map(steps => steps.length))
      if (len === 0) throw new Error('the tune is empty')
      const patch: Partial<Controls> = { chipTune: YOURS, tuneLen: len }
      for (const [lane, keys] of TUNE_LANE_KEYS.entries())
        for (const [i, key] of keys.entries())
          patch[key] = parsed[lane]?.[i] ?? REST
      if (parsed.length > 1) patch.tunePoly = 1
      land(patch, 0)
      const c = engine.controls.get()
      const players = playedBy(c)
      const toy = c.chipLevel > 0 && c.chipMute === 0
      return {
        tune: tuneLines(c),
        rate: show('tuneRate', c.tuneRate),
        lifted: show('tuneLift', c.tuneLift),
        'played by': players,
        ...(!toy &&
          Object.keys(players).length === 0 && {
            warnings: [
              'nothing plays this tune: Plinky is at chipLevel 0 or muted, and no other machine follows it; set chipLevel, or a level and its …KeyGate',
            ],
          }),
      }
    },

    line(
      text: string,
      opts: { accent?: string; slide?: string; sync?: Value; on?: Value } = {},
    ) {
      const target = targetOf(opts.on)
      const stage = stageOf(target)
      const card = CARDS[stage]
      let steps: number[]
      try {
        steps = parseLane(text)
      } catch (e) {
        const low =
          stage === 'Growler' && errorText(e).includes('outside the range')
        throw new Error(
          low
            ? `${errorText(e)}; the line names keys, and Growler's stock 32′ range sounds each two octaves lower, so A3 sounds A1`
            : errorText(e),
          { cause: e },
        )
      }
      if (steps.length === 0) throw new Error('the line is empty')
      const sync = keyOf(stage, 'SeqSync')
      const patch: Partial<Controls> = {}
      patch[keyOf(stage, 'SeqOn')] = 1
      patch[keyOf(stage, 'SeqLen')] = steps.length
      for (const [i, key] of card.steps.entries()) patch[key] = steps[i] ?? REST
      for (const [name, keys] of [
        ['accent', card.accents],
        ['slide', card.slides],
      ] as const) {
        const flags = opts[name]
        if (flags === undefined) continue
        try {
          ;[patch[keys[0]], patch[keys[1]]] = parseSeqFlags(flags)
        } catch (e) {
          throw new Error(`${name}: ${errorText(e)}`, { cause: e })
        }
      }
      const c = engine.controls.get()
      const synced = opts.sync ?? (c[sync] === 0 ? 'sixteenths' : null)
      if (synced !== null)
        patch[sync] = coerceControl(sync, numberFor(sync, synced))
      if (target !== undefined && stage === 'Growler') patch.monoSeqTo = target
      land(patch, 0)
      restoreLine(stage)
      const now = engine.controls.get()
      return { ...lineOf(now, stage), warnings: lineWarnings(now, stage) }
    },

    restore(on?: Value) {
      const stage = stageOf(targetOf(on))
      restoreLine(stage)
      return lineOf(engine.controls.get(), stage)
    },

    drums(rows: Record<string, string | number>) {
      const patch: Partial<Controls> = {}
      const cells: [CellRow, string][] = []
      for (const [name, value] of Object.entries(rows)) {
        const wanted = squash(name)
        // Agents reach for the tempo here more often than not.
        if (wanted === 'bpm' || wanted === 'drumbpm') {
          patch.drumBpm = coerceControl('drumBpm', numberFor('drumBpm', value))
          continue
        }
        const text = String(value)
        if (isCellRow(wanted)) {
          cells.push([wanted, text])
          continue
        }
        if (wanted === 'stepbars') {
          for (const [s, at] of parseStepConds(text).entries())
            patch[STEP_COND_KEYS[s]!] = at
          continue
        }
        if (wanted === 'mute') {
          patch.drumRowMute = parseMute(text)
          continue
        }
        if (wanted === 'fill') {
          patch.drumFill = parseSwitch('fill', text)
          continue
        }
        const everyBar = text.trim() === '' || text.trim() === 'off'
        if (wanted === 'eventevery') {
          const at = everyBar
            ? 0
            : EVENT_EVERY.findIndex(b => barsText(b) === text.trim())
          if (at < 0)
            throw new Error(
              `event every takes ${EVENT_EVERY.map(barsText).join(', ')}`,
            )
          patch.drumEventEvery = at
          continue
        }
        if (wanted.endsWith('bars')) {
          const v = DRUM_VOICES.findIndex(
            d => squash(d.label) === wanted.slice(0, -4),
          )
          const at = everyBar
            ? 0
            : (CONDS as readonly string[]).indexOf(text.trim())
          if (v < 0 || at < 0)
            throw new Error(
              `'${name}' takes a voice and one of ${CONDS.join(', ')}, as { 'snare bars': '!4:4' }`,
            )
          patch[COND_KEYS[v]!] = at
          continue
        }
        const row = PANEL_ROWS.find(r => squash(r.label) === wanted)
        if (!row)
          throw new Error(
            `no drum row named '${name}'; rows: ${PANEL_ROWS.map(r => r.label).join(', ')}, ${Object.keys(CELL_ROWS).join(', ')}, step bars, mute, fill, event every, and a voice's bars`,
          )
        const { mask, maybe, ghost, len, ratchets } = parseRow(text)
        if ((maybe | ghost) !== 0 && !row.maybe)
          throw new Error(`the ${row.label} row accepts only 'x' and '.'`)
        patch[row.key] = mask
        if (row.maybe) patch[row.maybe] = maybe
        if (row.ghost) patch[row.ghost] = ghost
        patch[row.len] = len
        for (const [s, count] of Object.entries(ratchets))
          patch[RATCHET_KEYS[Number(s)]!] = RATCHETS.indexOf(count)
      }
      for (const [row, text] of cells) {
        const values = parseCells(row, text)
        for (const [s, key] of CELL_ROWS[row].keys.entries())
          patch[key] = values[s]!
      }
      const board = queuedBoard()
      land(
        {
          ...patch,
          ...(patch.drumThrow !== undefined &&
            patch.drumThrow !== 0 &&
            echoWake(board)),
        },
        0,
      )
      return { drums: drumLines(engine.controls.get()) }
    },

    move(name: string, opts: { back?: boolean; seed?: number } = {}) {
      const extra = Object.keys(opts).filter(k => k !== 'back' && k !== 'seed')
      if (extra.length > 0)
        throw new Error(
          `move takes back and seed, not ${extra.join(', ')}; it rewrites once. For a beat that varies by itself set drumWander or drumChance, or give rows 'bars' conditions`,
        )
      const move = DRUM_MOVES.find(m => squash(m.name) === squash(name))
      if (!move)
        throw new Error(
          `no drum move named '${name}'; moves: ${DRUM_MOVES.map(m => m.name).join(', ')}`,
        )
      const board = queuedBoard()
      const written = move.play({
        masks: masksOf(board),
        lens: board,
        rand: opts.seed === undefined ? Math.random : mulberry32(opts.seed),
        back: opts.back ?? false,
      })
      land(written, 0)
      return { move: move.name, drums: drumLines({ ...board, ...written }) }
    },

    hit(
      what: string | readonly string[],
      at: { x?: number; y?: number; gain?: number } = {},
    ) {
      const names = (typeof what === 'string' ? [what] : what).map(squash)
      const gain = toUnit(at.gain ?? 1)
      let bits = 0
      const struck: Struck[] = []
      for (const name of names) {
        const voice = DRUM_VOICES.findIndex(v => squash(v.label) === name)
        if (isStruck(name)) struck.push(name)
        else if (voice >= 0) bits |= 1 << voice
        else
          throw new Error(
            `nothing to hit named '${name}'; hit takes sheet, bottle or a kit voice: ${DRUM_VOICES.map(v => v.label).join(', ')}`,
          )
      }
      const fire = () => {
        for (const target of struck) {
          const home = STRUCK_HOME[target]
          strike(target, toUnit(at.x ?? home.x), toUnit(at.y ?? home.y), gain)
        }
        engine.drumHit(bits, gain)
      }
      if (queueing) queueing.hits.push(fire)
      else fire()
      const c = engine.controls.get()
      const silent = CHANNELS.filter(
        ch =>
          c[ch.key] === 0 &&
          (ch.key === 'drumLevel'
            ? bits !== 0
            : struck.some(t => t === squash(ch.name))),
      )
      return {
        hit: names,
        ...(queueing && {
          lands: 'when the queue lands, within about 20 ms of its bar',
        }),
        warnings: [
          ...(engine.running.get() ? [] : [audioState()]),
          ...silent.map(ch => `${ch.key} is 0, so ${ch.name} is silent`),
        ],
      }
    },

    speak(text: string, opts: { struck?: string; repeat?: boolean } = {}) {
      const struck =
        opts.struck === undefined
          ? undefined
          : ['off', ...DRUM_VOICES.map(v => v.label), 'any hit'].findIndex(
              v => squash(v) === squash(opts.struck ?? ''),
            )
      if (struck === -1)
        throw new Error(
          `speak's struck takes off, a kit voice or 'any hit': ${DRUM_VOICES.map(v => v.label).join(', ')}`,
        )
      const c = engine.controls.get()
      land(
        {
          ...phraseControls(text),
          ...(c.talkLevel === 0 && { talkLevel: SPEAK_LEVEL }),
          ...(struck !== undefined && { talkStruck: struck }),
          ...(opts.repeat !== undefined && { talkRepeat: opts.repeat ? 1 : 0 }),
        },
        0,
      )
      if (queueing) queueing.hits.push(talk)
      else talk()
      return {
        phrase: phraseText(phraseOf(engine.controls.get())),
        ...(queueing && { lands: 'when the queue lands' }),
        warnings: engine.running.get() ? [] : [audioState()],
      }
    },

    async tape(what?: string) {
      const asked = what?.trim() ?? ''
      const shelf = POOLS.find(
        p => squash(p.label) === squash(asked) || p.id === asked,
      )
      const problem =
        asked === ''
          ? undefined
          : isLink(asked)
            ? hasYtdlp
              ? await engine.loadLink(asked).then(tapeProblem)
              : 'links need the dev server with yt-dlp on PATH'
            : shelf
              ? await engine.rollSample(shelf).then(tapeProblem)
              : await searchOnto(asked)
      return {
        tape: engine.sampleName.get(),
        ...(problem && { problem }),
        ...(asked === '' && {
          shelves: POOLS.map(p => p.label),
          links: hasYtdlp,
        }),
        warnings:
          engine.controls.get().sampleLevel === 0
            ? ['sampleLevel is 0, so Spool is silent']
            : [],
      }
    },

    async start() {
      // AudioContext.resume() stays pending until the page gets a gesture.
      await Promise.race([
        engine.start(),
        new Promise(resolve => setTimeout(resolve, START_WAIT_MS)),
      ])
      return audioState()
    },

    play(which: 'both' | 'song' | 'drums' = 'both') {
      if (!['both', 'song', 'drums'].includes(which))
        throw new Error(`play accepts 'both', 'song' or 'drums'`)
      // A demo song starts only when asked for by name: play() is how an agent
      // starts a groove, and the toy's lullaby over it is never what was meant.
      const written = engine.controls.get().chipTune === YOURS
      if (which === 'song' || (which === 'both' && written))
        engine.setSongPlaying(true)
      if (which !== 'song') engine.setDrumsPlaying(true)
      const c = engine.controls.get()
      const empty =
        !engine.songPlaying.get() &&
        c.monoSeqOn === 0 &&
        c.leadSeqOn === 0 &&
        PATTERN_KEYS.every(k => c[k] === 0)
      return {
        ...summary(),
        ...(empty && {
          warnings: [
            "the drum rows are empty, so the kit runs silent; write some with bender.drums, or play('song') for the toy's tune",
          ],
        }),
      }
    },

    stop() {
      release()
      engine.setSongPlaying(false)
      engine.setDrumsPlaying(false)
      return summary()
    },

    listen,
    link,
    position,
    next: nextDownbeat,
    queue,

    unqueue() {
      return { dropped: engine.uncue() }
    },
  }
}

export type RawBenderApi = ReturnType<typeof rawBenderApi>

/** `start` is what the page's starting board has off stock, for `reset`. */
export const createBenderApi = (start: Partial<Controls> = {}) =>
  recorded(rawBenderApi(start))

export type BenderApi = ReturnType<typeof createBenderApi>

/** `preface` opens `help` on a page that has more to script than the board. */
export function exposeBenderApi(preface = '', start: Partial<Controls> = {}) {
  const api = createBenderApi(start)
  window.bender = preface ? { ...api, help: `${preface} ${api.help}` } : api
  console.info(
    'window.bender is a scripting API for this page: read bender.help, then call bender.summary()',
  )
}
