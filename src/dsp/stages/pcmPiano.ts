import { mulberry32 } from '../util/rng.ts'
import { ROM_HZ } from './pcmRom.ts'

// The piano card: two pianos on a memory chip of their own, so a fault that
// walks off the end of the wave ROM still lands where it always did. One
// recording stretched across a keyboard turns into a toy at the top, so each
// piano is cut once an octave and a note reads the nearest.
//
// The words carry how the tone changes and little of how it dies, because the
// envelope generator does the dying: eight bits spent on a level that is falling
// anyway are eight bits of hiss.

export interface PianoZone {
  /** The note the zone was cut at. */
  rootHz: number
  /** ROM words one cycle of that note takes. */
  perCycle: number
  /** Where the zone starts in its bank. */
  base: number
  length: number
  loopStart: number
  loopEnd: number
}

export interface PianoBank {
  data: Int8Array
  zones: readonly PianoZone[]
}

interface Touch {
  /** where the hammer's spectrum gives out, in hertz, at the bottom zone */
  hardHz: number
  /** how much further it reaches an octave up, the hammers being smaller */
  hardRise: number
  /** how long the hammer takes to leave the string */
  onsetMs: number
  /** the knock of the action through the case, against the strings */
  knock: number
  /** the hiss of felt on wire at the strike */
  brush: number
  /** what is left of the prompt sound once the strings fall out of step */
  after: number
  /** how far the strike was let into the converter's top */
  hot: number
}

const PIANO: Touch = {
  hardHz: 1150,
  hardRise: 1.35,
  onsetMs: 2,
  knock: 0.12,
  brush: 0.05,
  after: 0.45,
  hot: 1.5,
}

// A strip of cloth between the hammers and the strings: the top goes, the
// action underneath is left standing in the open, and more of the note is the
// slow part.
const FELT: Touch = {
  hardHz: 360,
  hardRise: 1.5,
  onsetMs: 7,
  knock: 0.3,
  brush: 0.09,
  after: 0.62,
  hot: 0.9,
}

const ROOTS = [110, 220, 440, 880]
// 14 address lines reach 16384 words, and a zone uses most of them.
const ATTACK_WORDS = 8800
const LOOP_WORDS = 7200
const TOP_HZ = 4700
const STRIKE_AT = 1 / 8
const FAN = 0.09
const FLATTEN = 0.7
const SILENT = 0.002
const KNOCK_HZ = [92, 148, 231]
const KNOCK_S = 0.045
const BRUSH_S = 0.018

/** Stiffness, which pushes the partials sharp: small in the bass and rising up
    the plain wire, inside the 0.00005 to 0.015 pianos measure. */
const stiffness = (hz: number) => 0.0002 * (hz / 110) ** 1.1

function cut(touch: Touch, rootHz: number, seed: number) {
  const total = ATTACK_WORDS + LOOP_WORDS
  const buf = new Float64Array(total)
  // The square of the level the partials should add up to, sample by sample.
  const power = new Float64Array(ATTACK_WORDS + 1)
  const octave = Math.log2(rootHz / ROOTS[0]!)
  const hard = touch.hardHz * touch.hardRise ** octave
  const b = stiffness(rootHz)
  // The strings fall out of step sooner the shorter they are.
  const promptS = 0.32 * 0.75 ** octave
  const loopHz = ROM_HZ / LOOP_WORDS

  // Every partial runs a whole number of cycles over the loop, so the loop has
  // no seam, and each one's level has stopped moving by the time it starts.
  const add = (
    hz: number,
    amp: number,
    phase: number,
    lifeS: number,
    after: number,
  ) => {
    const w = (2 * Math.PI * Math.round(hz / loopHz)) / LOOP_WORDS
    const turn = 2 * Math.cos(w)
    let y1 = Math.sin(phase - w)
    let y2 = Math.sin(phase - 2 * w)
    const life = Math.exp(-1 / (lifeS * ROM_HZ))
    const prompt = Math.exp(-1 / (promptS * ROM_HZ))
    let slow = 1
    let fast = 1
    for (let n = 0; n < total; n++) {
      const y = turn * y1 - y2
      y2 = y1
      y1 = y
      if (n < ATTACK_WORDS) {
        slow *= life
        fast *= prompt
      }
      const level = amp * slow * (after + (1 - after) * fast)
      buf[n]! += y * level
      if (n <= ATTACK_WORDS) power[n]! += level * level
    }
  }

  for (let n = 1; ; n++) {
    const hz = n * rootHz * Math.sqrt(1 + b * n * n)
    if (hz > TOP_HZ) break
    const comb = Math.abs(Math.sin(Math.PI * n * STRIKE_AT)) + 0.08
    const board = (hz * hz) / (hz * hz + 90 * 90)
    const amp = comb * board * Math.exp(-(hz - rootHz) / hard)
    if (amp < SILENT) continue
    // How much sooner this partial dies than the fundamental, whose own fall is
    // the envelope generator's job.
    const life = 1.4 / Math.max(((hz - rootHz) / 900) ** 1.1, 0.02)
    // Phases that fan out with the square of the partial, so the strike is a
    // chirp a few milliseconds long and not one word at full scale.
    const phase = -Math.PI * n * n * FAN
    add(hz, amp, phase, life, touch.after)
    // The other strings of the unison, one loop cycle sharp and all in step, so
    // the whole note leans in and out about 5 dB once a lap. Fanning their
    // phases out as well evens the fall to a line, and Colin heard that as notes
    // ending abruptly, and as a synthesizer: the lean is what sounds woozy.
    add(hz + loopHz, amp * 0.35, phase + 1, life, touch.after)
  }

  // Most of the fall comes back out, so the tail uses the top bits too. What is
  // left is the prompt sound giving way to the slow one.
  const top = power[0]!
  let level = 0
  for (let n = 0; n < total; n++) {
    buf[n]! *= (top / power[Math.min(n, ATTACK_WORDS)]!) ** (FLATTEN / 2)
    level = Math.max(level, Math.abs(buf[n]!))
  }

  const rng = mulberry32(seed)
  const onset = (touch.onsetMs / 1000) * ROM_HZ
  let hush = 0
  for (let n = 0; n < ATTACK_WORDS; n++) {
    const t = n / ROM_HZ
    const rise = n < onset ? 0.5 - 0.5 * Math.cos((Math.PI * n) / onset) : 1
    let x = buf[n]! * rise
    if (t < KNOCK_S * 12) {
      const thump = Math.exp(-t / KNOCK_S)
      for (const hz of KNOCK_HZ)
        x += level * touch.knock * thump * Math.sin(2 * Math.PI * hz * t)
      hush += 0.35 * (rng() * 2 - 1 - hush)
      x += level * touch.brush * Math.exp(-t / BRUSH_S) * rise * hush * 3
    }
    buf[n] = x
  }

  let peak = 0
  for (const v of buf) peak = Math.max(peak, Math.abs(v))
  // Cut hot, as a sampler with eight bits had to be: the strike leans on the
  // converter and the body of the note comes up under it.
  const data = new Int8Array(total)
  for (let n = 0; n < total; n++)
    data[n] = Math.round(
      (Math.tanh((touch.hot * buf[n]!) / peak) / Math.tanh(touch.hot)) * 127,
    )
  return data
}

function bank(touch: Touch, seed: number): PianoBank {
  const length = ATTACK_WORDS + LOOP_WORDS
  const data = new Int8Array(length * ROOTS.length)
  const zones = ROOTS.map((rootHz, i) => {
    const base = i * length
    data.set(cut(touch, rootHz, seed + i), base)
    return {
      rootHz,
      perCycle: ROM_HZ / rootHz,
      base,
      length,
      loopStart: ATTACK_WORDS,
      loopEnd: length,
    }
  })
  return { data, zones }
}

export const PIANO_BANK = bank(PIANO, 0x91a0)
export const FELT_BANK = bank(FELT, 0xfe17)

/** The zone cut nearest a pitch. */
export function zoneFor(zones: readonly PianoZone[], hz: number): PianoZone {
  let best = zones[0]!
  for (const z of zones)
    if (
      Math.abs(Math.log2(hz / z.rootHz)) < Math.abs(Math.log2(hz / best.rootHz))
    )
      best = z
  return best
}
