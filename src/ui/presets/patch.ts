import { DRUM_VOICES, N_DRUM_VOICES } from '../../drums.ts'
import { ECHO_MODE } from '../../dsp/stages/echo.ts'
import { RING_SHAPES } from '../../dsp/stages/ringmod.ts'
import { YOURS } from '../../dsp/stages/roms.ts'
import { SUPPLIED, SUPPLY } from '../../dsp/supplies.ts'
import { followsGate, GATE_ALL, gateLane } from '../../dsp/trigbus.ts'
import { LANE_KEYS, LANE_MAX } from '../../lanes.ts'
import { asTuneLen, isNote, laneSteps } from '../../tune.ts'
import { BENDS, choiceValue, sliderFor, snapToStep } from '../controls/index.ts'
import { bendRuns } from '../controls/jacks.ts'
import { fromPos, ordinary } from '../slider-scale.ts'
import { inTime } from './quantize.ts'

import type { ControlKey, Controls } from '../../controls.ts'
import type { DEST_CHOICES } from '../controls/patch.ts'

// A patch bay rolled at random hands back four wires that read as a patch and
// mostly aren't one: a wire onto a reverb that is dry, one off a mic nobody has
// turned on, one onto a wire whose own source is unplugged. Every row of the
// panel says something is happening and nothing is. What this file knows is the
// two halves of what makes a wire audible — where it picks up and what it lands
// on — so a roll can pick both ends together, turn up the stage it landed on,
// and leave a bay where every lead does something you can hear.

const WIRES = ([0, 1, 2, 3] as const).map(i => ({
  src: `mod${i}Src` as const,
  dest: `mod${i}Dest` as const,
  depth: `mod${i}Depth` as const,
}))

const SRC_OFF = choiceValue('mod0Src', 'off')
const DEPTH_DEST = WIRES.map((_, i) =>
  choiceValue('mod0Dest', `wire ${i + 1} depth`),
)

/** Which wire this destination is the depth of, or −1 for a stage. */
const depthTarget = (dest: number) => DEPTH_DEST.indexOf(Math.round(dest))

const isUp = (c: Controls, key: ControlKey) => c[key] > sliderFor(key).min

const runs = (c: Controls, label: string) =>
  BENDS.some(b => b.label === label && bendRuns(c, b.group))

// Where a wire can land, and what has to be up for landing there to be a sound
// rather than a row of text. `up` is everything that must be off its bottom
// stop; `oneOf` is several machines, any one of which running is enough;
// `rail` is a supply, heard while any machine on it is up. A bend also has to be in a slot or patched onto a machine — a
// stage that isn't in the chain is not in the chain however wet its mix says
// it is.
//
// `hands` is a stage only you can bring in: there is no sample under the
// sampler until you fetch one, so a roll never lands a wire there cold, and
// never pulls one out of a bay you built on a reel you loaded.
interface Landing {
  dest: number
  up: ControlKey[]
  oneOf?: ControlKey[]
  rail?: number
  bend?: string
  hands?: true
  played?: true
  needs?: (c: Controls) => boolean
}

const RAILED: { level: ControlKey; supply: ControlKey }[] = [
  ...SUPPLIED.map(m => ({ level: m.levels[0], supply: m.supply })),
  { level: 'distMix', supply: 'distSupply' },
]

const onRail = (c: Controls, rail: number) =>
  RAILED.filter(m => Math.round(c[m.supply]) === rail).map(m => m.level)

const echoAnalog = (c: Controls) => Math.round(c.echoMode) === ECHO_MODE.analog

const hasMaybes = (c: Controls) => DRUM_VOICES.some(v => c[v.maybe] !== 0)

const CHOP = RING_SHAPES.indexOf('chop')
const chopping = (c: Controls) => Math.round(c.ringShape) === CHOP

type Landed = Exclude<
  (typeof DEST_CHOICES)[number],
  `wire ${number} depth` | `retired ${number}`
>

const LANDED = {
  'filt cut': { up: ['filtMix'], bend: 'filt' },
  'ring car': { up: ['ringMix'], bend: 'ring' },
  'comb pitch': { up: ['combMix'], bend: 'comb' },
  'crush rate': { up: ['crushMix'], bend: 'crush' },
  'bit depth': { up: ['crushMix'], bend: 'crush' },
  glitch: { up: ['glitchMix'], bend: 'glitch' },
  'glitch ratchet': { up: ['glitchMix'], bend: 'glitch' },
  'glitch sled': { up: ['glitchMix'], bend: 'glitch' },
  'glitch damage': { up: ['glitchMix'], bend: 'glitch' },
  'glitch smear': { up: ['glitchMix'], bend: 'glitch' },
  'glitch address line': { up: ['glitchMix'], bend: 'glitch' },
  'shift Hz': { up: ['shiftMix'], bend: 'shift' },
  'chip clock': { up: ['chipLevel'] },
  starve: { up: [], rail: SUPPLY.shared },
  'drum tune': { up: ['drumLevel'] },
  'kit tempo': { up: ['drumLevel'] },
  'kit swing': { up: ['drumLevel'] },
  'kit chance': { up: ['drumLevel'], needs: hasMaybes },
  'kit decay': { up: ['drumLevel'] },
  'kit ring': { up: ['drumLevel'] },
  retrigger: { up: ['drumLevel', 'drumRetrigHz'] },
  'drum cross': { up: ['drumLevel', 'drumCross'] },
  'stomp drive': { up: ['stompMix'] },
  'verb decay': { up: ['revMix'] },
  'delay time': { up: ['dlyMix'] },
  'delay filt': { up: ['dlyMix', 'dlyLoopMode'] },
  'tape speed': { up: ['dlyMix'] },
  'echo time': { up: ['echoLevel'] },
  'echo pull': { up: ['echoLevel'], needs: echoAnalog },
  'echo sag': { up: ['echoLevel'], needs: echoAnalog },
  'fb amount': { up: [] },
  'tape loop speed': { up: ['sampleLevel'], hands: true },
  'loop slide': { up: ['sampleLevel'], hands: true },
  'loop span': { up: ['sampleLevel'], hands: true },
  'osc starve': { up: ['oscLevel'] },
  'osc pitch': { up: ['oscLevel'] },
  'toy level': { up: ['chipLevel'] },
  'kit level': { up: ['drumLevel'] },
  'FM level': { up: ['fmLevel'] },
  'osc level': { up: ['oscLevel'] },
  'noise level': { up: ['noiseLevel'] },
  'tape loop level': { up: ['sampleLevel'], hands: true },
  'filt res': { up: ['filtMix'], bend: 'filt' },
  'FM bright': { up: ['fmLevel'] },
  'fb time': { up: ['fbAmt'] },
  'toy data line': { up: ['chipLevel'] },
  'toy addr line': { up: ['chipLevel'] },
  'toy data fault': { up: ['chipLevel', 'chipDataLine'] },
  'toy addr fault': { up: ['chipLevel', 'chipAddrLine'] },
  'kit data line': { up: ['drumLevel'] },
  'kit addr line': { up: ['drumLevel'] },
  'kit data fault': { up: ['drumLevel', 'drumDataLine'] },
  'kit addr fault': { up: ['drumLevel', 'drumAddrLine'] },
  'FM data line': { up: ['fmLevel'] },
  'FM addr line': { up: ['fmLevel'] },
  'FM wave line': { up: ['fmLevel'] },
  'FM data fault': { up: ['fmLevel', 'fmDataLine'] },
  'FM addr fault': { up: ['fmLevel', 'fmAddrLine'] },
  'FM wave fault': { up: ['fmLevel', 'fmWaveLine'] },
  'mono level': { up: ['monoLevel'] },
  'mono cutoff': { up: ['monoLevel'] },
  'mono emphasis': { up: ['monoLevel'] },
  'mono pitch': { up: ['monoLevel'] },
  'toy crosstalk': { up: ['chipLevel'] },
  'toy scan': { up: ['chipLevel'], played: true },
  'toy PWM': { up: ['chipLevel'] },
  'toy short': { up: ['chipLevel'] },
  'toy env cap': { up: ['chipLevel'] },
  'toy ghosts': { up: ['chipLevel'], played: true },
  'toy loop wire': { up: ['chipLevel'] },
  'toy loop onto': { up: ['chipLevel', 'chipLoopFrom'] },
  'toy song line': { up: ['chipLevel'] },
  'toy song fault': { up: ['chipLevel', 'chipBankLine'] },
  'toy divider line': { up: ['chipLevel'] },
  'toy divider fault': { up: ['chipLevel', 'chipDivLine'] },
  'FM patch line': { up: ['fmLevel'] },
  'FM patch fault': { up: ['fmLevel', 'fmPatchLine'] },
  'FM patch data line': { up: ['fmLevel'] },
  'FM patch data fault': { up: ['fmLevel', 'fmPatchDataLine'] },
  'FM clock': { up: ['fmLevel'] },
  'FM CPU clock': { up: ['fmLevel'] },
  'verb warble': { up: ['revMix'] },
  'verb howl': { up: ['revMix'] },
  'kit DAC ref': { up: ['drumLevel', 'drumRef'] },
  'FM DAC slot': { up: ['fmLevel'] },
  'FM slot slip': { up: ['fmLevel'] },
  'FM bodge': { up: ['fmLevel'] },
  'FM bodge right': { up: ['fmLevel'] },
  'FM allocator': { up: ['fmLevel'] },
  'FM cold boot': { up: ['fmLevel'] },
  'FM log adder': { up: ['fmLevel'] },
  'FM register rot': { up: ['fmLevel'] },
  'FM heat': { up: ['fmLevel'] },
  'FM operator ring': { up: ['fmLevel'] },
  'FM exp line': { up: ['fmLevel'] },
  'FM exp fault': { up: ['fmLevel', 'fmExpLine'] },
  'FM increment line': { up: ['fmLevel'] },
  'FM increment fault': { up: ['fmLevel', 'fmIncLine'] },
  'FM carry': { up: ['fmLevel'] },
  'FM slot skew': { up: ['fmLevel'] },
  'FM mod into pitch': { up: ['fmLevel'] },
  'FM sign line': { up: ['fmLevel'] },
  'FM ground loop': { up: ['fmLevel'] },
  'FM Glint on bus': { up: ['fmLevel'] },
  'FM latch clock': { up: ['fmLevel'] },
  'sheet level': { up: ['sheetLevel'] },
  'bottle level': { up: ['bottleLevel'] },
  'FM cut depth': {
    up: ['fmLevel'],
    needs: c => sliderFor('fmBusCut').needs?.(c) ?? false,
  },
  'toy step tap': { up: ['chipLevel'] },
  'toy env relax': { up: ['chipLevel'] },
  'toy env on divider': { up: ['chipLevel'] },
  'toy out on addr': { up: ['chipLevel'] },
  'toy out on data': { up: ['chipLevel'] },
  'toy PWM tap': { up: ['chipLevel'] },
  'FM toy on bus': { up: ['fmLevel', 'chipLevel'] },
  'toy FM on clock': { up: ['chipLevel', 'fmLevel'] },
  'toy hold': { up: ['chipLevel'] },
  'toy bodge': { up: ['chipLevel'] },
  'toy bodge right': { up: ['chipLevel'] },
  'toy hard sync': { up: ['chipLevel'] },
  'toy voice XOR': { up: ['chipLevel'] },
  'toy envelope bits': { up: ['chipLevel'] },
  'toy duty on envelope': { up: ['chipLevel'] },
  'toy charge pump': { up: ['chipLevel'] },
  'toy crash': { up: ['chipLevel'] },
  'toy noise divider': { up: ['chipLevel'] },
  'keys loop overrun': { up: ['pcmLevel'] },
  'keys write strobe': { up: ['pcmLevel'] },
  'keys sign on up/down': { up: ['pcmLevel'] },
  'keys shared latch': { up: ['pcmLevel'] },
  'keys thermal runaway': { up: ['pcmLevel'] },
  'keys CPU on bus': { up: ['pcmLevel'] },
  'keys slot clock': { up: ['pcmLevel'] },
  'keys word on rate': { up: ['pcmLevel'] },
  'keys refresh': { up: ['pcmLevel'] },
  'crush data line': { up: ['crushMix'], bend: 'crush' },
  'crush data fault': { up: ['crushMix', 'crushDataLine'], bend: 'crush' },
  'crush cut depth': {
    up: ['crushMix', 'crushDataLine'],
    bend: 'crush',
    needs: c => c.crushDataFault === 0,
  },
  'crush ladder': { up: ['crushMix'], bend: 'crush' },
  'comb pump': { up: ['combMix', 'combChip'], bend: 'comb' },
  'comb rail': { up: ['combMix', 'combChip'], bend: 'comb' },
  'comb pluck': { up: ['combMix', 'combChip'], bend: 'comb' },
  'comb whistle': { up: ['combMix', 'combChip'], bend: 'comb' },
  'comb sag': { up: ['combMix', 'combChip', 'chipStarve'], bend: 'comb' },
  'comb pull': { up: ['combMix', 'combChip'], bend: 'comb' },
  'crush DAC ref': { up: ['crushMix', 'crushRef'], bend: 'crush' },
  'second cells starve': { up: [], rail: SUPPLY.second },
  'dist draw': { up: ['distMix'], bend: 'dist' },
  'dist pin gain': { up: ['distMix'], bend: 'dist' },
  'oct rate': { up: ['octMix'], bend: 'oct' },
  'oct chaos': { up: ['octMix'], bend: 'oct' },
  'codec rate': { up: ['codecMix'], bend: 'codec' },
  'codec errors': { up: ['codecMix'], bend: 'codec' },
  'codec smear': { up: ['codecMix'], bend: 'codec' },
  'codec climb': { up: ['codecMix', 'codecSmear'], bend: 'codec' },
  'codec sieve': { up: ['codecMix', 'codecSmear'], bend: 'codec' },
  'rack clock': { up: ['rackMix'], bend: 'verb' },
  'rack decay': { up: ['rackMix'], bend: 'verb' },
  'radio distance': { up: ['radioMix'], bend: 'radio' },
  'radio dial': { up: ['radioMix'], bend: 'radio' },
  'radio rival power': { up: ['radioMix', 'radioRival'], bend: 'radio' },
  'radio carriers apart': { up: ['radioMix', 'radioRival'], bend: 'radio' },
  'tv line rate': { up: ['tvMix'], bend: 'tv' },
  'tv hold': { up: ['tvMix'], bend: 'tv' },
  'shift drift': { up: ['shiftMix'], bend: 'shift' },
  'shift quadrature': { up: ['shiftMix'], bend: 'shift' },
  'mono out to pitch': { up: ['monoLevel'] },
  'mono out to gate': { up: ['monoLevel'] },
  'mono cord in': { up: ['monoLevel'] },
  'mono cord divider': { up: ['monoLevel', 'monoToyIn'] },
  'mono cord from': { up: ['monoLevel', 'monoToyIn'] },
  'mono regulator trip': { up: ['monoLevel'] },
  'lead level': { up: ['leadLevel'] },
  'talk level': { up: ['talkLevel'] },
  'lead cutoff': { up: ['leadLevel'] },
  'lead emphasis': { up: ['leadLevel'] },
  'lead pitch': { up: ['leadLevel'] },
  'lead out to pitch': { up: ['leadLevel'] },
  'lead out to gate': { up: ['leadLevel'] },
  'lead cord in': { up: ['leadLevel'] },
  'lead cord divider': { up: ['leadLevel', 'leadToyIn'] },
  'lead cord from': { up: ['leadLevel', 'leadToyIn'] },
  'lead regulator trip': { up: ['leadLevel'] },
  'kit motorboat': { up: ['drumLevel'] },
  'kit clock rush': { up: ['drumLevel'] },
  'kit pattern rot': { up: ['drumLevel'] },
  'kit out to address': { up: ['drumLevel'] },
  'kit touch': { up: ['drumLevel'] },
  'kit swoop leak': { up: ['drumLevel'] },
  'kit self fire': { up: ['drumLevel'] },
  'kit trigger bias': { up: ['drumLevel', 'drumTrigBias'] },
  'kick level': { up: ['drumLevel'] },
  'snare level': { up: ['drumLevel'] },
  'hat level': { up: ['drumLevel'] },
  'clap level': { up: ['drumLevel'] },
  'tom level': { up: ['drumLevel'] },
  'bell level': { up: ['drumLevel'] },
  'open hat level': { up: ['drumLevel'] },
  'cymbal level': { up: ['drumLevel'] },
  'kick decay': { up: ['drumLevel'] },
  'snare decay': { up: ['drumLevel'] },
  'hat decay': { up: ['drumLevel'] },
  'clap decay': { up: ['drumLevel'] },
  'tom decay': { up: ['drumLevel'] },
  'bell decay': { up: ['drumLevel'] },
  'open hat decay': { up: ['drumLevel'] },
  'cymbal decay': { up: ['drumLevel'] },
  'kit into kick': { up: ['drumLevel'] },
  'kit kick on amps': { up: ['drumLevel'] },
  'kit mix drive': { up: ['drumLevel'] },
  'kit snare metal': { up: ['drumLevel'] },
  'kit bank on tanks': { up: ['drumLevel'] },
  'kit hiss on tuning': { up: ['drumLevel'] },
  'kit tank fold': { up: ['drumLevel'] },
  'kit hiss latch': { up: ['drumLevel'] },
  'kit kick on bank': { up: ['drumLevel'] },
  'kit step tap': { up: ['drumLevel'] },
  'toy kit on addr': { up: ['chipLevel', 'drumLevel'] },
  'ground bounce': { up: [], oneOf: ['chipLevel', 'drumLevel'] },
  'keys Glint on bus': { up: ['pcmLevel', 'fmLevel'] },
  'toy out on keys': { up: ['chipLevel'] },
  'ring mix': { up: [], bend: 'ring' },
  'chop depth': { up: ['ringMix'], bend: 'ring', needs: chopping },
  'chop width': { up: ['ringMix', 'ringDepth'], bend: 'ring', needs: chopping },
  'chop wobble': {
    up: ['ringMix', 'ringDepth'],
    bend: 'ring',
    needs: chopping,
  },
  'kit wander': { up: ['drumLevel'] },
  'ens rate': { up: ['ensMix'] },
  'deck speed': { up: ['deckSpeed'] },
  'tape machine level': { up: ['tapeMix'] },
  'tape machine bias': { up: ['tapeMix'] },
  'tape machine dropouts': { up: ['tapeMix'] },
  'tape machine squeal': { up: ['tapeMix'] },
  'tape machine azimuth': { up: ['tapeMix'] },
  'FM wave data line': { up: ['fmLevel'] },
  'FM wave data fault': { up: ['fmLevel', 'fmWaveDataLine'] },
  'FM noise blob': { up: ['fmLevel'] },
  'keys level': { up: ['pcmLevel'] },
  'keys addr line': { up: ['pcmLevel'] },
  'keys addr fault': { up: ['pcmLevel', 'pcmAddrLine'] },
  'keys data line': { up: ['pcmLevel'] },
  'keys data fault': { up: ['pcmLevel', 'pcmDataLine'] },
  'four-track level': { up: ['fourLevel'], hands: true },
  'four-track pitch': { up: ['fourLevel'], hands: true },
  'four-track aux': { up: ['fourLevel', 'fourAux'], hands: true },
  'track 1 mid': { up: ['fourLevel'], hands: true },
} satisfies Record<Landed, Omit<Landing, 'dest'>>

const LANDINGS: Landing[] = Object.entries(LANDED).map(([name, l]) => ({
  dest: choiceValue('mod0Dest', name),
  ...l,
}))

const LANDING_AT = new Map(LANDINGS.map(l => [l.dest, l]))

export const landsOnStage = (dest: number) => LANDING_AT.has(Math.round(dest))

// The lane a wire can always land on: it opens the first feedback strip itself,
// from a fader all the way down, so there is no board on which it is dead. What
// a repair falls back to when nothing else on the board is running.
const FB_AMOUNT = choiceValue('mod0Dest', 'fb amount')

/** True when a wire landing here moves something you can hear right now. */
const heard = (c: Controls, l: Landing) =>
  l.up.every(k => isUp(c, k)) &&
  (!l.oneOf || l.oneOf.some(k => isUp(c, k))) &&
  (l.rail === undefined || onRail(c, l.rail).some(k => isUp(c, k))) &&
  (!l.bend || runs(c, l.bend)) &&
  (!l.needs || l.needs(c))

/** True when a roll is allowed to turn this landing on. */
const reachable = (c: Controls, l: Landing) =>
  !l.hands &&
  (l.rail === undefined || onRail(c, l.rail).length > 0) &&
  (!l.bend || runs(c, l.bend)) &&
  (!l.needs || l.needs(c))

// Where a wire can pick up, and what has to be running for it to be carrying
// anything.
//
// `hands` is a source that is yours rather than the board's — the contact pad
// under your finger, the mic in front of you — so a roll neither picks one cold
// nor unsolders one you patched, and never calls one dead: it is waiting for
// you, which is what it is for.
//
// `dull` is a source that moves too slowly to be the reason a board sounds
// different. The heat is minutes of playing rather than a shape you can hear,
// so a roll reaching for it lands on a wire that reads as patched and sits
// still — but a wire you soldered there yourself is a wire, and gets repaired
// like any other.
interface Tap {
  src: number
  up: ControlKey[]
  hands?: true
  dull?: true
  lane?: readonly ControlKey[]
}

const from = (
  name: string,
  up: ControlKey[],
  rest: Omit<Tap, 'src' | 'up'> = {},
): Tap => ({ src: choiceValue('mod0Src', name), up, ...rest })

const TAPS: Tap[] = [
  from('LFO', []),
  from('envelope', []),
  // The rail only sags with the starve knob up, so there is a droop to pick up
  // only while the toy is running on it.
  from('supply', ['chipLevel', 'chipStarve']),
  from('ROM step', ['chipLevel']),
  from('drum hit', ['drumLevel']),
  from('fb bus', ['fbAmt']),
  from('heat', ['heatAmt'], { dull: true }),
  from('mic', ['micLevel'], { hands: true }),
  from('body X', [], { hands: true }),
  from('body Y', [], { hands: true }),
  from('key hit', [], { hands: true }),
  from('lane A', ['drumLevel'], { lane: LANE_KEYS[0] }),
  from('lane B', ['drumLevel'], { lane: LANE_KEYS[1] }),
  from('phrase', []),
  from('ADSR', ['drumLevel', 'modEnvGate']),
]

const blank = (c: Controls, lane: readonly ControlKey[]) =>
  lane.every(k => c[k] === 0)

// A third of the steps left at zero, so the lane reads as locks on some steps
// rather than a second LFO.
function writeLane(
  next: Controls,
  lane: readonly ControlKey[],
  rand: () => number,
) {
  for (const k of lane)
    next[k] = rand() < 0.33 ? 0 : Math.round((rand() * 2 - 1) * LANE_MAX) || 0
}

const TAP_AT = new Map(TAPS.map(t => [t.src, t]))

const moving = (c: Controls, t: Tap) => t.up.every(k => isUp(c, k))

// Where a control this file turns up on your behalf lands. Most want to be
// heard, which is the top two thirds of the travel; a feedback amount wound
// that far is a squeal rather than a wire, and a retrigger is a roll before it
// is a scream.
const WAKE_POS: Partial<Record<ControlKey, [number, number]>> = {
  fbAmt: [0.2, 0.45],
  drumRetrigHz: [0.25, 0.6],
  heatAmt: [0.4, 0.8],
  drumTrigBias: [0.3, 0.45],
}

const WAKE_CHOICE: Partial<Record<ControlKey, string>> = {
  modEnvGate: 'any hit',
}

function turnUp(
  next: Controls,
  key: ControlKey,
  rand: () => number,
  woke: Set<ControlKey>,
) {
  if (isUp(next, key)) return
  const def = sliderFor(key)
  const choice = WAKE_CHOICE[key]
  if (choice) {
    next[key] = choiceValue(key, choice)
  } else if (def.choices) {
    next[key] = def.min + 1 + Math.floor(rand() * (def.choices.length - 1))
  } else {
    const [lo, hi] = WAKE_POS[key] ?? [0.35, 1]
    next[key] = snapToStep(def, fromPos(ordinary(def), lo + rand() * (hi - lo)))
  }
  woke.add(key)
}

function wakeLanding(
  next: Controls,
  l: Landing,
  rand: () => number,
  woke: Set<ControlKey>,
) {
  for (const key of l.up) turnUp(next, key, rand, woke)
  if (l.oneOf && !l.oneOf.some(k => isUp(next, k)))
    turnUp(next, l.oneOf[0]!, rand, woke)
  const railed = l.rail === undefined ? [] : onRail(next, l.rail)
  if (railed[0] && !railed.some(k => isUp(next, k)))
    turnUp(next, railed[0], rand, woke)
}

// How hard a wire pushes when the roll wants to hear it at all, and how hard it
// pushes when another wire is what opens it. A wire being driven sits at or near
// its own zero: what you hear then is the wire above it opening and closing it,
// rather than a depth that was already up with a wiggle on top.
const DEPTH = sliderFor('mod0Depth')
const sign = (rand: () => number) => (rand() < 0.5 ? -1 : 1)
const strong = (rand: () => number) =>
  snapToStep(DEPTH, sign(rand) * (0.45 + rand() * 0.55))
const gated = (rand: () => number) =>
  rand() < 0.5 ? 0 : snapToStep(DEPTH, sign(rand) * rand() * 0.3)

const cold = (t: Tap) => !t.hands && !t.dull

// A tap that is carrying something, preferring one the board is already running
// and one no other wire is already off — four wires off the same LFO is one
// wire drawn four times. Now and then it reaches for a tap that is asleep and
// turns it on instead: the feedback bus is a source nothing else would ever
// pick, since it does not exist until the loop is open.
const WAKE_TAP_ODDS = 0.2

function pickTap(
  next: Controls,
  rand: () => number,
  woke: Set<ControlKey>,
  avoid: ReadonlySet<number> = new Set(),
): number {
  const fresh = TAPS.filter(t => cold(t) && !avoid.has(t.src))
  const free = fresh.length > 0 ? fresh : TAPS.filter(cold)
  const live = free.filter(t => moving(next, t))
  const asleep = free.filter(t => !moving(next, t))
  const pool =
    asleep.length > 0 && (live.length === 0 || rand() < WAKE_TAP_ODDS)
      ? asleep
      : live
  const tap = pool[Math.floor(rand() * pool.length)] ?? TAPS[0]!
  for (const key of tap.up) turnUp(next, key, rand, woke)
  if (tap.lane && blank(next, tap.lane)) writeLane(next, tap.lane, rand)
  return tap.src
}

/** What the wires are already picking up, so the next one picked is another
    signal rather than the same one again. */
const bayTaps = (c: Controls) =>
  new Set(
    WIRES.filter(w => c[w.src] !== SRC_OFF).map(w => Math.round(c[w.src])),
  )

// A landing, and the stage under it turned up if it wasn't. Live ones first,
// because a roll that turns on four stages to hear its four wires has rebuilt
// the board rather than patched it — but not only live ones, or the bay could
// never reach a stage sitting dry, which is most of a stock board.
const WAKE_DEST_ODDS = 0.5

function landOn(
  next: Controls,
  rand: () => number,
  wake: boolean,
  woke: Set<ControlKey>,
  taken: Set<number> = new Set(),
): number {
  const free = LANDINGS.filter(l => !taken.has(l.dest) && !l.played)
  const live = free.filter(l => heard(next, l))
  const asleep = wake
    ? free.filter(l => !heard(next, l) && reachable(next, l))
    : []
  const pool =
    asleep.length > 0 && (live.length === 0 || rand() < WAKE_DEST_ODDS)
      ? asleep
      : live.length > 0
        ? live
        : LANDINGS.filter(l => heard(next, l))
  const l = pool[Math.floor(rand() * pool.length)]
  if (!l) return FB_AMOUNT
  wakeLanding(next, l, rand, woke)
  return l.dest
}

/** Whether some other wire is driving this one's depth, which is the one case
    a wire sitting at zero depth is doing its job. */
const driven = (c: Controls, wire: number) =>
  WIRES.some(
    (w, i) =>
      i !== wire && c[w.src] !== SRC_OFF && depthTarget(c[w.dest]) === wire,
  )

// What is dead about one wire, as a phrase the panel can print after its
// number. A wire off a mic nobody has turned on, a wire onto a reverb that is
// dry, a wire onto a wire that isn’t plugged in: each one reads as a patch and
// is a row of text.
//
// Where it lands comes before what it is pushing at, because the picture says
// the second one itself — a lead at zero depth is drawn dashed either way, and
// a lead onto a stage that isn’t there looks exactly like one that is.
export function wireFault(c: Controls, wire: number): string | null {
  const w = WIRES[wire]!
  if (c[w.src] === SRC_OFF) return null
  const tap = TAP_AT.get(Math.round(c[w.src]))
  if (!tap) return 'picks up nothing'
  if (!tap.hands && !moving(c, tap)) return 'is off a source that isn’t running'
  if (tap.lane && blank(c, tap.lane))
    return 'is off a lane with nothing written'
  const to = depthTarget(c[w.dest])
  if (to === wire) return 'is soldered to its own depth'
  if (to >= 0) {
    const t = WIRES[to]!
    if (c[t.src] === SRC_OFF) return `drives wire ${to + 1}, which is unplugged`
    if (depthTarget(c[t.dest]) >= 0)
      return `drives wire ${to + 1}, which reaches no stage`
  } else {
    const l = LANDING_AT.get(Math.round(c[w.dest]))
    if (!l || !heard(c, l)) return 'lands on a stage that isn’t running'
  }
  if (c[w.depth] === 0 && !driven(c, wire))
    return 'is at zero depth with nothing opening it'
  return null
}

/** Every fault in the bay, wire by wire. Empty is a bay where every lead does
    something you can hear. */
export const bayFaults = (c: Controls): string[] =>
  WIRES.flatMap((_, i) => {
    const fault = wireFault(c, i)
    return fault ? [`wire ${i + 1} ${fault}`] : []
  })

/** What the bay is already landing on, so a repair moves a wire onto something
    else rather than doubling up on a lane. */
const bayDests = (c: Controls) =>
  new Set(
    WIRES.filter(w => c[w.src] !== SRC_OFF).map(w => Math.round(c[w.dest])),
  )

interface CohereOpts {
  /** Whether a wire may turn its destination on, rather than move to a stage
      that is already running. The bay's own dice may; the blind board dice may
      not, since a stage they took off the board on purpose would come straight
      back on. */
  wake?: boolean
}

// The pass that makes a rolled bay a patch. Nothing here invents a wire or
// pulls one out: every wire that was plugged in stays plugged in, and what
// changes is the end of it that was pointing at nothing.
export function coherePatch(
  board: Controls,
  rand: () => number,
  { wake = true }: CohereOpts = {},
): Controls {
  const next = { ...board }
  const woke = new Set<ControlKey>()

  // Where each wire picks up, first: a wire off a dead tap carries nothing
  // whatever it is soldered to, and the two passes below both go looking for
  // sources that are running.
  for (const w of WIRES) {
    if (next[w.src] === SRC_OFF) continue
    const tap = TAP_AT.get(Math.round(next[w.src]))
    if (tap?.lane && blank(next, tap.lane)) writeLane(next, tap.lane, rand)
    if (!tap || tap.hands || moving(next, tap)) continue
    if (wake) for (const key of tap.up) turnUp(next, key, rand, woke)
    else next[w.src] = pickTap(next, rand, woke, bayTaps(next))
  }

  // Then the wires that land on another wire's depth, because what they ask of
  // that wire decides where it is allowed to land. A wire whose depth is being
  // driven has to be a wire in the first place: plugged in, and soldered to a
  // stage rather than to a third wire's depth, which the bus reads as nothing
  // at all.
  const opened = new Set<number>()
  for (const [i, w] of WIRES.entries()) {
    if (next[w.src] === SRC_OFF) continue
    let to = depthTarget(next[w.dest])
    if (to < 0) continue
    // Its own depth is the one lane a wire cannot drive — it is soldered to
    // itself and the push never reaches a stage. Send it to a neighbour.
    if (to === i) {
      to = (i + 1 + Math.floor(rand() * (WIRES.length - 1))) % WIRES.length
      next[w.dest] = DEPTH_DEST[to]!
    }
    const t = WIRES[to]!
    let invented = false
    if (next[t.src] === SRC_OFF) {
      next[t.src] = pickTap(next, rand, woke, bayTaps(next))
      invented = true
    }
    if (depthTarget(next[t.dest]) >= 0) {
      next[t.dest] = landOn(next, rand, wake, woke, bayDests(next))
      invented = true
    }
    // Only a wire this pass just made: one that was already landing somewhere
    // keeps the depth you gave it, since a push on top of a depth that is up is
    // a patch too — and a repair that re-rolled it would fight the hand that
    // set it every time a shake ran.
    if (invented) next[t.depth] = gated(rand)
    if (next[w.depth] === 0) next[w.depth] = strong(rand)
    opened.add(to)
  }

  // And last the wires that land on the board, each on something running by the
  // time this returns.
  for (const [i, w] of WIRES.entries()) {
    if (next[w.src] === SRC_OFF || depthTarget(next[w.dest]) >= 0) continue
    const l = LANDING_AT.get(Math.round(next[w.dest]))
    if (!l || !heard(next, l)) {
      if (l && wake && reachable(next, l)) wakeLanding(next, l, rand, woke)
      else next[w.dest] = landOn(next, rand, wake, woke, bayDests(next))
    }
    // A depth of zero is a wire that isn't carrying, unless the zero is the
    // point — a wire another one opens is meant to sit shut.
    if (!opened.has(i) && next[w.depth] === 0) next[w.depth] = strong(rand)
  }

  return inTime(cohereGates(next), key => woke.has(key))
}

// The chips that are played rather than run: each hears the toy's gate line
// through a jumper, its own keybed, and whichever kit line is clipped onto it.
// The FM chip has an effect ROM besides, and a leaky VCA sounds the mono synth
// with no key down. A roll that cuts the jumper on a
// chip nothing else strikes leaves the chip up in the mix and silent for ever,
// which a roll from a preset that is only the FM chip does every time.
// The jumper goes back on. Nothing here turns a stage up: the chip was already
// up, and a jumper is how it is wired rather than how loud it is.
const PLAYED = [
  { level: 'fmLevel', gate: 'fmKeyGate', struck: 'fmStruck', rom: 'fmEffect' },
  { level: 'pcmLevel', gate: 'pcmKeyGate', struck: 'pcmStruck' },
  {
    level: 'monoLevel',
    gate: 'monoKeyGate',
    struck: 'monoStruck',
    rom: 'monoLeak',
  },
] as const satisfies readonly {
  level: ControlKey
  gate: ControlKey
  struck: ControlKey
  /** what else sounds the chip with nothing striking it */
  rom?: ControlKey
}[]

const lanePlays = (board: Controls, choice: number) => {
  const lane = gateLane(choice)
  return (
    lane <= 0 ||
    (Math.round(board.chipTune) === YOURS &&
      Math.round(board.tunePoly) === 1 &&
      laneSteps(board, lane).slice(0, asTuneLen(board.tuneLen)).some(isNote))
  )
}

export function cohereGates(board: Controls): Controls {
  const next = { ...board }
  for (const chip of PLAYED) {
    const gate = next[chip.gate]
    if (!isUp(next, chip.level) || (followsGate(gate) && lanePlays(next, gate)))
      continue
    if (isUp(next, chip.struck)) continue
    if ('rom' in chip && isUp(next, chip.rom)) continue
    next[chip.gate] = GATE_ALL
  }
  return next
}

// The sources that sound with nothing patched to them.
const SELF_SOUNDING = [
  'chipLevel',
  'drumLevel',
  'oscLevel',
  'noiseLevel',
] as const

// A roll that turns a played chip up on a board with nothing else to sound
// hands back silence: a chip with its jumper soldered plays what the toy
// keyboard plays, and the toy keyboard is turned down. Turning the toy keyboard
// up gives the chip a player, and is the only roll step that raises a source
// after the thinning, so it acts only when the whole board would be quiet.
export function cohereVoices(board: Controls, rand: () => number): Controls {
  if (SELF_SOUNDING.some(key => isUp(board, key))) return board
  if (!PLAYED.some(chip => isUp(board, chip.level))) return board
  const next = { ...board }
  turnUp(next, 'chipLevel', rand, new Set())
  return next
}

// The board's other wires. Three controls rather than a bay, and the same two
// ways of being nothing: soldered onto a machine that is turned down, or onto a
// trigger line nothing ever strikes.

/** The mic wire only means anything with a mic open, and no roll can open one —
    the mic level is yours. A roll that solders it anyway hands you a wire off a
    microphone that isn't there better than half the time. */
export const micWired = (c: Controls) => isUp(c, 'micLevel')

// Whether the kit ever strikes the voice a bridge is listening to. A row with
// no steps on it is a trigger line that never fires — except under the
// cross-patch, where one voice's hit fires another's, and no row on its own
// says whether that reaches this one.
const strikes = (c: Controls, choice: number): boolean => {
  if (isUp(c, 'drumCross')) return true
  if (choice > N_DRUM_VOICES) return DRUM_VOICES.some(v => c[v.key] !== 0)
  const voice = DRUM_VOICES[choice - 1]
  return voice ? c[voice.key] !== 0 : false
}

const pickVoice = (c: Controls, rand: () => number): number => {
  const struck = [...DRUM_VOICES.keys()]
    .map(i => i + 1)
    .filter(choice => strikes(c, choice))
  if (struck.length === 0) return 0
  // The whole kit as well as any one voice of it: a bridge off every line is
  // the one that follows the pattern rather than one row of it.
  const pool = [...struck, N_DRUM_VOICES + 1]
  return pool[Math.floor(rand() * pool.length)]!
}

// The two trigger bridges, made to mean something. Which voice fires the keys
// is the half a roll gets wrong: the pattern is yours, so a bridge onto a row
// you never wrote a step on is a wire that waits for ever, and the roll cannot
// write one to fix it. It moves the bridge to a line the kit actually strikes.
export function cohereTriggers(
  board: Controls,
  rand: () => number,
  { wake = true }: CohereOpts = {},
): Controls {
  const next = { ...board }
  const woke = new Set<ControlKey>()
  if (Math.round(next.trigToKeys) > 0) {
    if (!strikes(next, Math.round(next.trigToKeys)))
      next.trigToKeys = pickVoice(next, rand)
    // The strike lands on the toy chip's key voice, which comes out at the
    // chip's own level: a bridge onto a machine turned down is silent.
    if (next.trigToKeys > 0 && !isUp(next, 'chipLevel')) {
      if (wake) turnUp(next, 'chipLevel', rand, woke)
      else next.trigToKeys = 0
    }
  }
  if (Math.round(next.trigToDrum) > 0 && !isUp(next, 'drumLevel')) {
    if (wake) turnUp(next, 'drumLevel', rand, woke)
    else next.trigToDrum = 0
  }
  return next
}

const clearBay = (next: Controls): Controls => {
  for (const w of WIRES) next[w.src] = SRC_OFF
  return next
}

// A rate you can hear as a rate. The bay's LFO runs to 400 Hz, and a roll that
// lands up there is an audio-rate carrier on whatever it is wired to — which is
// one sound, and not the one a patch is usually about. inTime lands it on the
// grid afterwards, so the sweep comes round with the pattern.
const rollLfo = (
  next: Controls,
  rand: () => number,
  lo: number,
  hi: number,
) => {
  const def = sliderFor('modLfoHz')
  next.modLfoHz = snapToStep(def, lo * Math.pow(hi / lo, rand()))
  const shape = sliderFor('modLfoShape')
  next.modLfoShape =
    shape.min + Math.floor(rand() * (shape.choices?.length ?? 1))
  inTime(next, key => key === 'modLfoHz')
}

// Two or three wires, each from a tap that is running onto a stage that is —
// and where the stage isn't, this turns it on. The bay as somebody would
// actually solder it, as against four rows of choices drawn from a hat.
export function solderBay(current: Controls, rand: () => number): Controls {
  const next = clearBay({ ...current })
  const woke = new Set<ControlKey>()
  const taken = new Set<number>()
  const count = 2 + Math.floor(rand() * 2)
  for (let i = 0; i < count; i++) {
    const w = WIRES[i]!
    next[w.src] = pickTap(next, rand, woke, bayTaps(next))
    next[w.dest] = landOn(next, rand, true, woke, taken)
    next[w.depth] = strong(rand)
    taken.add(Math.round(next[w.dest]))
  }
  rollLfo(next, rand, 0.15, 12)
  inTime(next, key => woke.has(key))
  return coherePatch(next, rand)
}

// The patch the bay is for and the panel can't tell you about: one wire soldered
// onto another wire's own depth, so what the second one does to the board is
// itself something moving. A wire opened by an envelope pushes only while a
// note is sounding; one opened by a slow LFO breathes in and out of the mix.
// Both ends are picked together — the wire underneath lands on something
// running, and sits near its own zero so the wire above it is what opens it.
export function solderCascade(current: Controls, rand: () => number): Controls {
  const next = clearBay({ ...current })
  const woke = new Set<ControlKey>()
  const taken = new Set<number>()
  const pairs = rand() < 0.5 ? 1 : 2
  for (let p = 0; p < pairs; p++) {
    const opener = WIRES[p * 2]!
    const under = WIRES[p * 2 + 1]!
    next[under.src] = pickTap(next, rand, woke, bayTaps(next))
    next[under.dest] = landOn(next, rand, true, woke, taken)
    next[under.depth] = gated(rand)
    taken.add(Math.round(next[under.dest]))
    next[opener.src] = pickTap(next, rand, woke, bayTaps(next))
    next[opener.dest] = DEPTH_DEST[p * 2 + 1]!
    next[opener.depth] = strong(rand)
  }
  // Slower than a bay roll: a wire that opens another one is a shape over
  // several bars, and at eight a second you hear the two multiplied rather than
  // one letting the other through.
  rollLfo(next, rand, 0.08, 3)
  inTime(next, key => woke.has(key))
  return coherePatch(next, rand)
}
