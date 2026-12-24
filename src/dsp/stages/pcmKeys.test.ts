import { expect, test } from 'vitest'

import { DEFAULT_CONTROLS, type Controls } from '../../controls.ts'
import { packParams } from '../../engine/params.ts'
import { tune } from '../../ui/presets/write.ts'
import { buildBender, type BuiltChain } from '../build.ts'
import { FAULT } from '../bus.ts'
import { DEST } from '../modbus.ts'
import { spectrum } from '../spectrum.ts'
import { BLOCK } from '../stage.ts'
import { bin, makeIo, rms, sine, SR, tail } from '../testRender.ts'
import { CHORD_GATE_CHOICES } from '../trigbus.ts'
import { FELT_BANK, PIANO_BANK } from './pcmPiano.ts'
import {
  PCM_ROM,
  noteHz,
  PCM_VOICE_NAMES,
  rateReg,
  regHz,
  SAMPLED,
} from './pcmRom.ts'

const voice = (name: string) => PCM_VOICE_NAMES.indexOf(name)
const ORGAN = 1

// The keyboard on its own: nothing else in the mix, so what comes out of the
// board is what came out of this chip.
const ALONE: Partial<Controls> = {
  pcmLevel: 0.9,
  pcmVoice: voice('flute'),
  pcmEnv: ORGAN,
  chipLevel: 0,
  drumLevel: 0,
}

function play(
  overrides: Partial<Controls>,
  seconds: number,
  script?: (b: BuiltChain) => void,
) {
  const built = buildBender(SR)
  script?.(built)
  const p = packParams({ ...DEFAULT_CONTROLS, ...overrides })
  const io = makeIo()
  const blocks = Math.ceil((seconds * SR) / BLOCK)
  const out = new Float32Array(blocks * BLOCK)
  for (let b = 0; b < blocks; b++) {
    built.chain.process(io, p)
    out.set(io.l.subarray(0, BLOCK), b * BLOCK)
  }
  return { out, built }
}

const held = (overrides: Partial<Controls>, note = 12, seconds = 0.4) =>
  play({ ...ALONE, ...overrides }, seconds, b => b.pcmKeys.noteOn(note)).out

/** Where the strongest partial sits across a stretch of the spectrum. */
function peakIn(x: Float32Array, lo: number, hi: number, step = 0.5): number {
  let best = 0
  let at = lo
  for (let hz = lo; hz <= hi; hz += step) {
    const v = bin(x, hz)
    if (v > best) {
      best = v
      at = hz
    }
  }
  return at
}

const peakNear = (x: Float32Array, want: number) =>
  peakIn(x, want * 0.88, want * 1.12)

// The register is a divider rather than a frequency, which is the whole of why
// a keyboard like this is dead in tune at the bottom and sharp at the top: a
// step of one is worth a fraction of a cent down where the number is four
// thousand and a sixth of a semitone up where it is under a hundred.
test('the rate register quantises the top of the keyboard and not the bottom', () => {
  const cents = (note: number) => {
    const reg = rateReg(noteHz(note))
    return Math.abs(1200 * Math.log2(regHz(reg) / noteHz(note)))
  }
  const worst = (from: number, to: number) => {
    let most = 0
    for (let n = from; n <= to; n++) most = Math.max(most, cents(n))
    return most
  }
  expect(worst(-24, -13)).toBeLessThan(1)
  expect(worst(36, 47)).toBeGreaterThan(3)
  // And still a keyboard: nowhere on it is a note out by a quarter tone.
  expect(worst(-24, 47)).toBeLessThan(50)
})

test('a held note comes out where its rate register puts it', () => {
  const note = 12
  const want = regHz(rateReg(noteHz(note)))
  const x = tail(held({}, note, 0.6), 0.4)
  // The bin's own resolution over the window, which is coarser than anything
  // the register does at this end of the board.
  expect(Math.abs(peakNear(x, want) - want)).toBeLessThan(4)
})

// The seam is what makes a ROM voice hold rather than tick once a lap. Every
// partial runs a whole number of cycles over the loop, so the word after the
// last one in it is the first one in it — which means the step across the seam
// can be no bigger than the biggest step inside the loop.
test('every voice in the ROM loops without a step in it', () => {
  for (const wave of PCM_ROM) {
    let inside = 0
    for (let i = wave.loopStart + 1; i < wave.loopEnd; i++) {
      inside = Math.max(inside, Math.abs(wave.data[i]! - wave.data[i - 1]!))
    }
    const seam = Math.abs(
      wave.data[wave.loopStart]! - wave.data[wave.loopEnd - 1]!,
    )
    expect(seam, wave.name).toBeLessThanOrEqual(inside)
    // And a loop worth having: a run of identical words is a voice that was
    // cut wrong rather than one that holds still.
    expect(inside, wave.name).toBeGreaterThan(0)
  }
})

test('a fifth note steals the oldest of the four', () => {
  const out = new Int16Array(8)
  const { built } = play(ALONE, 0.1, b => {
    for (const note of [0, 4, 7, 11, 14]) b.pcmKeys.noteOn(note)
  })
  const n = built.pcmKeys.soundingNotes(out)
  expect(n).toBe(4)
  expect([...out.subarray(0, n)].toSorted((a, b) => a - b)).toEqual([
    4, 7, 11, 14,
  ])
})

test('a key up in the same block as its key down still lets go', () => {
  const out = new Int16Array(8)
  const { out: x, built } = play({ ...ALONE, pcmRelease: 0.05 }, 1, b => {
    b.pcmKeys.noteOn(12)
    b.pcmKeys.noteOff(12)
  })
  expect(rms(x.subarray(0, Math.round(0.1 * SR)))).toBeGreaterThan(0.01)
  expect(built.pcmKeys.soundingNotes(out)).toBe(0)
})

test('the toy’s key-up leaves a note on the chip’s own keys alone', () => {
  const out = new Int16Array(8)
  const built = buildBender(SR)
  built.pcmKeys.noteOn(0)
  built.toyChip.noteOn(0)
  const p = packParams({ ...DEFAULT_CONTROLS, ...ALONE, pcmKeyGate: 1 })
  const io = makeIo()
  for (let b = 0; b < 300; b++) {
    if (b === 20) built.noteOff(0)
    built.chain.process(io, p)
  }
  expect(built.pcmKeys.soundingNotes(out)).toBe(1)
})

test('a held piano note frees its voice once it has decayed away', () => {
  const out = new Int16Array(8)
  const { built } = play({ ...ALONE, pcmEnv: 0 }, 14, b => b.pcmKeys.noteOn(12))
  expect(built.pcmKeys.soundingNotes(out)).toBe(0)
})

test('the chord button fills the part from one key', () => {
  const out = new Int16Array(8)
  const { built } = play({ ...ALONE, pcmChord: 1 }, 0.1, b =>
    b.pcmKeys.noteOn(0),
  )
  // maj7 is four notes and the chip has four voices, so one key is the whole
  // instrument.
  expect(built.pcmKeys.soundingNotes(out)).toBe(4)
  expect([...out.subarray(0, 4)].toSorted((a, b) => a - b)).toEqual([
    0, 4, 7, 11,
  ])
})

// The counter clocks off the divider everything else on this board does, so a
// supply the toy is pulling down takes the keyboard with it.
test('a starving rail drags the keyboard down with the toy', () => {
  const note = 12
  const want = regHz(rateReg(noteHz(note)))
  const fed = tail(held({ chipLevel: 0.6 }, note, 0.6), 0.3)
  const starved = tail(
    held({ chipLevel: 0.6, chipStarve: 0.5 }, note, 0.6),
    0.3,
  )
  expect(peakIn(fed, want * 0.5, want * 1.1, 1)).toBeCloseTo(want, -1)
  // A fifth of the way down, not a cent: the counter is the pitch on this part.
  expect(peakIn(starved, want * 0.5, want * 1.1, 1)).toBeLessThan(want * 0.8)
})

test('a starving rail stretches the envelopes with the pitch', () => {
  const ring = (o: Partial<Controls>) => {
    const x = held({ pcmEnv: 0, chipLevel: 0.6, ...o }, 12, 1.2)
    return (
      rms(x.subarray(Math.round(0.9 * SR))) /
      rms(x.subarray(Math.round(0.05 * SR), Math.round(0.2 * SR)))
    )
  }
  expect(ring({ chipStarve: 0.5 })).toBeGreaterThan(1.3 * ring({}))
})

test('a data line on the rail changes every word, and a trace that still conducts changes none', () => {
  const plain = held({}, 12, 0.3)
  const faulted = held({ pcmDataLine: 7, pcmDataFault: FAULT.supply }, 12, 0.3)
  expect(rms(plain.map((v, i) => v - faulted[i]!))).toBeGreaterThan(
    0.05 * rms(plain),
  )
  // Cut all the way through is a pin nobody drives; cut none of the way is a
  // trace, and a trace reads what it always read.
  const whole = held(
    { pcmDataLine: 7, pcmDataFault: FAULT.cut, pcmBusCut: 0 },
    12,
    0.3,
  )
  expect(whole).toEqual(plain)
})

test('an address fault folds the voice without moving the note', () => {
  const plain = held({ pcmVoice: voice('strings') }, 12, 0.3)
  const folded = held(
    {
      pcmVoice: voice('strings'),
      pcmAddrLine: 12,
      pcmAddrFault: FAULT.ground,
    },
    12,
    0.3,
  )
  expect(rms(plain.map((v, i) => v - folded[i]!))).toBeGreaterThan(
    0.05 * rms(plain),
  )
})

// A crossed pair loses no bit: a low address pair reorders samples inside a
// few words of each other, and a data pair bends every word the same way, so
// neither moves the note while the shape of every lap changes.
test('a low crossed pair reshapes the voice and keeps the note', () => {
  const note = 12
  const want = regHz(rateReg(noteHz(note)))
  const plain = tail(held({}, note, 0.6), 0.4)
  for (const crossed of [{ pcmAddrCross: 3 }, { pcmDataCross: 7 }]) {
    const x = tail(held(crossed, note, 0.6), 0.4)
    const name = JSON.stringify(crossed)
    expect(rms(plain.map((v, i) => v - x[i]!)), name).toBeGreaterThan(
      0.05 * rms(plain),
    )
    expect(Math.abs(peakNear(x, want) - want), name).toBeLessThan(4)
  }
})

test('the sampled voice plays the reel, and nothing at all without one', () => {
  const bare = held({ pcmVoice: SAMPLED }, 0, 0.3)
  expect(rms(bare)).toBeLessThan(1e-6)
  const loaded = play({ ...ALONE, pcmVoice: SAMPLED }, 0.3, b => {
    b.sampler.setBuffer(sine(300, 2))
    b.pcmKeys.noteOn(0)
  }).out
  expect(rms(loaded)).toBeGreaterThan(0.01)
})

// The jumper, which is why the keyboard makes a sound on a board nobody has
// touched: the toy's gate line is soldered onto its key input the same way it
// is onto the FM chip's.
test('the toy gate plays the keyboard, and cutting it stops', () => {
  const song: Partial<Controls> = {
    ...ALONE,
    chipLevel: 0,
    pcmEnv: 0,
    chipClockX: 4,
  }
  const run = (over: Partial<Controls>) =>
    play({ ...song, ...over }, 0.5, b => {
      b.transport.tune = true
    }).out
  const soldered = run({})
  const cut = run({ pcmKeyGate: 1 })
  expect(rms(soldered)).toBeGreaterThan(0.01)
  expect(rms(cut)).toBeLessThan(1e-6)
})

test('stopping the song lets go of the keys its gate struck', () => {
  const after = (stop: (b: BuiltChain) => void) => {
    const built = buildBender(SR)
    built.transport.tune = true
    const p = packParams({ ...DEFAULT_CONTROLS, ...ALONE, pcmEnv: 0 })
    const io = makeIo()
    const blocks = (seconds: number) => Math.ceil((seconds * SR) / BLOCK)
    for (let b = 0; b < blocks(1); b++) built.chain.process(io, p)
    stop(built)
    const out = new Float32Array(blocks(1.5) * BLOCK)
    for (let b = 0; b < blocks(1.5); b++) {
      built.chain.process(io, p)
      out.set(io.l.subarray(0, BLOCK), b * BLOCK)
    }
    return rms(out.subarray(out.length / 2))
  }
  const rings = after(b => {
    b.transport.tune = false
  })
  expect(rings).toBeGreaterThan(1e-3)
  expect(after(b => b.runTransport(false, false))).toBeLessThan(rings / 5)
})

test('note length holds the song’s keys down', () => {
  const run = (over: Partial<Controls>) =>
    rms(
      play({ ...ALONE, pcmRelease: 0.05, ...over }, 2, b => {
        b.transport.tune = true
      }).out,
    )
  expect(run({ pcmLength: 0.4 })).toBeGreaterThan(run({}) * 2)
  expect(run({ pcmEnv: 0, pcmLength: 0.03 })).toBeLessThan(
    run({ pcmEnv: 0 }) / 2,
  )
})

test('nothing on the keyboard can be made to put out something that is not a number', () => {
  const knobs: (keyof Controls)[] = [
    'pcmLevel',
    'pcmVoice',
    'pcmEnv',
    'pcmRelease',
    'pcmTone',
    'pcmVibrato',
    'pcmChord',
    'pcmClockX',
    'pcmStruck',
    'pcmKeyGate',
    'pcmAddrLine',
    'pcmAddrFault',
    'pcmDataLine',
    'pcmDataFault',
    'pcmBusCut',
    'pcmRunOn',
    'pcmWrite',
    'pcmSignDir',
    'pcmLatch',
    'pcmRunaway',
    'pcmCpuBus',
  ]
  for (const key of knobs) {
    for (const at of [0, 1]) {
      const over: Partial<Controls> = {
        ...ALONE,
        pcmClockX: 16,
        [key]: at === 0 ? 0 : 16,
      }
      const x = held(over, 24, 0.12)
      expect(x.every(Number.isFinite), `${key} at ${at}`).toBe(true)
    }
  }
})

const differs = (a: Float32Array, b: Float32Array) =>
  rms(a.map((v, i) => v - b[i]!)) / rms(a)

test('an overrunning loop runs on through the rest of the ROM', () => {
  const plain = tail(held({}, 12, 1.5), 0.6)
  const overrun = tail(held({ pcmRunOn: 1 }, 12, 1.5), 0.6)
  expect(differs(plain, overrun)).toBeGreaterThan(0.3)
  expect(rms(overrun)).toBeGreaterThan(0.01)
})

const LANE_A = 12

const SILENT_LANE_ON_WRITE = {
  mod0Src: LANE_A,
  mod0Dest: DEST.pcmWrite,
  mod0Depth: 1,
}

test.each([
  ['the knob', {}],
  ['a wire', SILENT_LANE_ON_WRITE],
])(
  'the write strobe rewrites a chord, and clean memory comes back when %s brings it to zero',
  (_, back) => {
    const chord = { pcmChord: 1, pcmEnv: ORGAN }
    const run = (write: number) =>
      play({ ...ALONE, ...chord, pcmWrite: write }, 0.6, b =>
        b.pcmKeys.noteOn(12),
      )
    const plain = run(0)
    const written = run(1)
    expect(
      differs(tail(plain.out, 0.3), tail(written.out, 0.3)),
    ).toBeGreaterThan(0.05)
    const p = packParams({ ...DEFAULT_CONTROLS, ...ALONE, ...chord, ...back })
    const io = makeIo()
    const after = (b: BuiltChain) => {
      b.chain.process(io, p)
      return io.l.slice(0, BLOCK)
    }
    for (let b = 0; b < 40; b++) after(written.built)
    const healed = after(written.built)
    for (let b = 0; b < 40; b++) after(plain.built)
    const clean = after(plain.built)
    expect(
      Math.max(...healed.map((v, i) => Math.abs(v - clean[i]!))),
    ).toBeLessThan(0.01)
  },
)

test('the write strobe at full keeps a held chord sounding', () => {
  const { out } = play(
    { ...ALONE, pcmChord: 1, pcmEnv: ORGAN, pcmWrite: 1 },
    8,
    b => b.pcmKeys.noteOn(12),
  )
  const win = 0.05 * SR
  let quiet = 0
  for (let at = 2 * SR; at + win <= out.length; at += win)
    if (rms(out.subarray(at, at + win)) < 0.01) quiet++
  expect(quiet).toBe(0)
})

test('the write strobe writes a lone voice back unchanged', () => {
  const plain = tail(held({}, 12, 1.5), 0.6)
  const written = tail(held({ pcmWrite: 1 }, 12, 1.5), 0.6)
  expect(differs(plain, written)).toBeLessThan(0.01)
})

test('the sign bit on the up/down pin rocks a voice back and forth', () => {
  const plain = tail(held({}, 12, 0.6), 0.3)
  const rocked = tail(held({ pcmSignDir: 1 }, 12, 0.6), 0.3)
  expect(differs(plain, rocked)).toBeGreaterThan(0.3)
  expect(rms(rocked)).toBeGreaterThan(0.005)
})

test('a fast note rocking in a tight loop stays inside it, written or not', () => {
  for (const pcmWrite of [0, 1]) {
    const { out } = play(
      {
        ...ALONE,
        pcmVoice: SAMPLED,
        pcmSignDir: 1,
        pcmWrite,
        pcmClockX: 4,
        loopIn: 0.5,
        loopOut: 0.5,
      },
      1,
      b => {
        b.sampler.setBuffer(sine(300, 2))
        b.pcmKeys.noteOn(24)
      },
    )
    expect(out.every(Number.isFinite), `write ${pcmWrite}`).toBe(true)
    expect(rms(tail(out, 0.3)), `write ${pcmWrite}`).toBeGreaterThan(0.001)
  }
})

test('a shared latch reads each voice of a chord from its neighbour’s place', () => {
  const chord = { pcmChord: 1 }
  const plain = tail(held(chord, 12, 0.6), 0.3)
  const latched = tail(held({ ...chord, pcmLatch: 0.6 }, 12, 0.6), 0.3)
  const lone = tail(held({ pcmLatch: 1 }, 12, 0.6), 0.3)
  expect(differs(plain, latched)).toBeGreaterThan(0.3)
  expect(rms(latched)).toBeGreaterThan(0.005)
  expect(differs(tail(held({}, 12, 0.6), 0.3), lone)).toBeLessThan(0.15)
})

test('Glint on the bus plays Glint’s register file as the wave', () => {
  const run = (pcmGlint: number, fmLevel: number) =>
    tail(
      play({ ...ALONE, pcmGlint, fmLevel }, 1.2, b => {
        b.transport.tune = true
        b.pcmKeys.noteOn(12)
      }).out,
      0.6,
    )
  const bridged = run(8, 0.001)
  expect(rms(bridged)).toBeGreaterThan(0.01)
  expect(differs(run(0, 0.001), bridged)).toBeGreaterThan(0.3)
  expect(rms(run(8, 0))).toBeLessThan(rms(bridged) / 20)
})

test('a wire that turns Glint up reads the registers with the knob at zero', () => {
  const run = (wire: Partial<Controls>) =>
    tail(
      play({ ...ALONE, fmLevel: 0.001, ...wire }, 1.2, b => {
        b.transport.tune = true
        b.pcmKeys.noteOn(12)
      }).out,
      0.6,
    )
  const knob = run({ pcmGlint: 8 })
  const wired = run({
    bodyX: 1,
    mod0Src: 5,
    mod0Dest: DEST.pcmGlint,
    mod0Depth: 0.9,
  })
  expect(differs(knob, wired)).toBeLessThan(0.05)
})

const chordFor = (o: Partial<Controls>, seconds: number) =>
  play({ ...ALONE, pcmChord: 6, pcmEnv: ORGAN, ...o }, seconds, b =>
    b.pcmKeys.noteOn(0),
  ).out

const peakOf = (x: Float32Array) =>
  x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

test.each([
  ['pcmRunaway', 14],
  ['pcmCpuBus', 2],
  ['pcmSlot', 2],
  ['pcmWordRate', 2],
  ['pcmRot', 3],
] as const)(
  '%s at full stays bounded and changes a held chord over %d s',
  (key, seconds) => {
    const clean = chordFor({}, seconds)
    const bent = chordFor({ [key]: 1 }, seconds)
    expect(bent.every(Number.isFinite)).toBe(true)
    expect(peakOf(bent)).toBeLessThanOrEqual(peakOf(clean) * 1.5)
    expect(differs(clean, bent)).toBeGreaterThan(0.3)
  },
)

test('the processor on the bus turns a held chord into broadband noise', () => {
  const clean = spectrum(chordFor({}, 2), SR).flatness
  const cpu = spectrum(chordFor({ pcmCpuBus: 0.6 }, 2), SR).flatness
  expect(cpu).toBeGreaterThan(0.08)
  expect(cpu).toBeGreaterThan(clean * 20)
})

test('thermal runaway cuts the chip out and it plays again', () => {
  const x = chordFor({ pcmRunaway: 1 }, 40)
  const win = 0.01 * SR
  const gaps: number[] = []
  let run = 0
  for (let at = 0; at + win <= x.length; at += win) {
    if (rms(x.subarray(at, at + win)) < 1e-3) run++
    else {
      if (run > 0) gaps.push((run * win) / SR)
      run = 0
    }
  }
  const cutouts = gaps.filter(g => g >= 0.02)
  expect(cutouts.length).toBeGreaterThanOrEqual(2)
  expect(Math.max(...cutouts)).toBeLessThan(0.6)
  expect(rms(x.subarray(x.length - 5 * SR))).toBeGreaterThan(0.02)
})

test('thermal runaway stays clean until the die warms', () => {
  const clean = chordFor({}, 4)
  const warming = chordFor({ pcmRunaway: 1 }, 4)
  expect(differs(clean, warming)).toBeLessThan(1e-6)
})

const quietShare = (x: Float32Array, floor: number) => {
  const win = 0.005 * SR
  let quiet = 0
  let all = 0
  for (let at = 0; at + win <= x.length; at += win, all++)
    if (rms(x.subarray(at, at + win)) < floor) quiet++
  return quiet / all
}

test('a slow slot clock sounds a lone note one slot in four', () => {
  const x = tail(held({ pcmSlot: 1 }, 12, 4), 3)
  expect(quietShare(x, 1e-3)).toBeGreaterThan(0.65)
  expect(quietShare(x, 1e-3)).toBeLessThan(0.8)
  expect(quietShare(tail(held({}, 12, 4), 3), 1e-3)).toBe(0)
})

test('a slow slot clock plays a chord one voice at a time', () => {
  const x = tail(chordFor({ pcmChord: 1, pcmSlot: 1 }, 4), 3)
  expect(quietShare(x, 1e-3)).toBeLessThan(0.05)
  const turn = 0.125 * SR
  const peaks = new Set<number>()
  for (let at = 0; at + turn <= x.length; at += turn) {
    const part = x.subarray(at + turn / 4, at + (3 * turn) / 4)
    peaks.add(Math.round(peakIn(part, 150, 1200, 2) / 20))
  }
  expect(peaks.size).toBeGreaterThanOrEqual(3)
})

test('the word on the bus bends each voice’s rate without stalling it', () => {
  const lone = tail(held({ pcmWordRate: 1 }, 12, 1), 0.5)
  expect(differs(tail(held({}, 12, 1), 0.5), lone)).toBeGreaterThan(0.3)
  expect(rms(lone)).toBeGreaterThan(0.02)
  const chord = spectrum(chordFor({ pcmWordRate: 1 }, 2), SR).flatness
  expect(chord).toBeGreaterThan(0.05)
})

test('refresh rots a held note toward silence', () => {
  const clean = held({}, 12, 6)
  const rotting = held({ pcmRot: 1 }, 12, 6)
  const early = rotting.subarray(0.2 * SR, 0.4 * SR)
  expect(rms(early)).toBeGreaterThan(
    rms(clean.subarray(0.2 * SR, 0.4 * SR)) / 2,
  )
  expect(rms(tail(rotting, 1))).toBeLessThan(rms(tail(clean, 1)) / 10)
})

test('refresh rots the sampled voice too', () => {
  const run = (pcmRot: number) =>
    play(
      { ...ALONE, pcmVoice: SAMPLED, loopIn: 0.2, loopOut: 0.8, pcmRot },
      4,
      b => {
        b.sampler.setBuffer(sine(300, 2))
        b.pcmKeys.noteOn(24)
      },
    ).out
  expect(rms(tail(run(1), 1))).toBeLessThan(rms(tail(run(0), 1)) / 10)
})

const PAD: Partial<Controls> = {
  ...ALONE,
  pcmVoice: voice('strings'),
  pcmEnv: 2,
  pcmRelease: 4,
  pcmKeyGate: 1,
}

/** One chord held into the next, and how far the level fell at the change. */
function dipAtChange(over: Partial<Controls>) {
  const built = buildBender(SR)
  const p = packParams({ ...DEFAULT_CONTROLS, ...PAD, ...over })
  const io = makeIo()
  const swap = Math.round((2 * SR) / BLOCK)
  const out = new Float32Array(swap * 2 * BLOCK)
  const chord = (notes: number[], down: boolean) => {
    for (const n of notes)
      if (down) built.pcmKeys.noteOn(n)
      else built.pcmKeys.noteOff(n)
  }
  chord([3, 6, 10, 13], true)
  for (let b = 0; b < swap * 2; b++) {
    if (b === swap) {
      chord([3, 6, 10, 13], false)
      chord([-1, 3, 6, 10], true)
    }
    built.chain.process(io, p)
    out.set(io.l.subarray(0, BLOCK), b * BLOCK)
  }
  const at = swap * BLOCK
  const after = rms(out.subarray(at, at + 0.05 * SR))
  return after / rms(out.subarray(at - 0.5 * SR, at))
}

test('eight voices carry a pad across a chord change that four drop out on', () => {
  expect(dipAtChange({ pcmPoly: 0 })).toBeLessThan(0.2)
  expect(dipAtChange({ pcmPoly: 1 })).toBeGreaterThan(0.8)
})

test('going back to four voices lets the other four ring out', () => {
  const out = new Int16Array(8)
  const { built } = play({ ...PAD, pcmPoly: 1 }, 0.1, b => {
    for (const n of [0, 2, 4, 5, 7, 9]) b.pcmKeys.noteOn(n)
  })
  const count = () => built.pcmKeys.soundingNotes(out)
  expect(count()).toBe(4)
  const p = packParams({ ...DEFAULT_CONTROLS, ...PAD, pcmPoly: 1 })
  const io = makeIo()
  for (const n of [11, 12]) built.pcmKeys.noteOn(n)
  built.chain.process(io, p)
  expect(count()).toBe(6)
  p.set(packParams({ ...DEFAULT_CONTROLS, ...PAD, pcmRelease: 0.05 }))
  for (const n of [4, 5, 7, 9, 11, 12]) built.pcmKeys.noteOff(n)
  for (let b = 0; b < SR / BLOCK; b++) built.chain.process(io, p)
  expect(count()).toBe(0)
})

const TIED: Partial<Controls> = {
  ...PAD,
  ...tune(
    'C4' + ' ~'.repeat(15),
    'D#4' + ' ~'.repeat(15),
    'G4' + ' ~'.repeat(7) + ' .'.repeat(8),
  ),
  pcmRelease: 0.05,
  pcmKeyGate: CHORD_GATE_CHOICES.indexOf('all lanes'),
  drumBpm: 60,
}
const notesAt = (over: Partial<Controls>, seconds: number) => {
  const out = new Int16Array(8)
  const { built } = play({ ...TIED, ...over }, seconds, b =>
    b.runTransport(true, true),
  )
  return built.pcmKeys.soundingNotes(out)
}

test('all lanes brings a chord in the memory across whole', () => {
  expect(notesAt({ pcmEnds: 1 }, 1)).toBe(3)
  expect(notesAt({ pcmEnds: 1, pcmKeyGate: 0 }, 1)).toBe(1)
})

test('a note that ends as written lasts as long as its ties', () => {
  expect(notesAt({}, 3.2)).toBe(0)
  expect(notesAt({ pcmEnds: 1 }, 3.2)).toBe(2)
})

test('attack swells a note slower than its button does', () => {
  const early = (pcmAttack: number) =>
    rms(held({ ...PAD, pcmAttack }, 12, 0.6).subarray(0.3 * SR))
  expect(early(3)).toBeLessThan(early(0) / 2)
  expect(held({ ...PAD, pcmAttack: 0.2 })).toEqual(held(PAD))
})

test('every piano zone loops without a step in it', () => {
  for (const { data, zones } of [PIANO_BANK, FELT_BANK])
    for (const z of zones) {
      const at = (n: number) => data[z.base + n]!
      let inside = 0
      for (let n = z.loopStart + 1; n < z.loopEnd; n++)
        inside = Math.max(inside, Math.abs(at(n) - at(n - 1)))
      expect(
        Math.abs(at(z.loopStart) - at(z.loopEnd - 1)),
        `${z.rootHz} Hz`,
      ).toBeLessThanOrEqual(inside)
      expect(z.length).toBeLessThanOrEqual(1 << 14)
    }
})

test('the piano plays in tune across the notes where it changes recording', () => {
  for (const name of ['piano', 'felt piano'])
    for (const note of [-12, -7, -5, 3, 5, 7, 12, 17, 19]) {
      const want = noteHz(note)
      const x = tail(held({ pcmVoice: voice(name) }, note, 0.8), 0.5)
      expect(Math.abs(1200 * Math.log2(peakNear(x, want) / want))).toBeLessThan(
        15,
      )
    }
})

test('the felt takes the top off the piano', () => {
  const top = (name: string) => {
    const x = held({ pcmVoice: voice(name), pcmTone: 8000 }, 3, 0.3)
    return bin(x, noteHz(3) * 6) / bin(x, noteHz(3))
  }
  expect(top('felt piano')).toBeLessThan(top('piano') / 2)
})

test('a tied note is let go of when the board stops asking for ties', () => {
  const built = buildBender(SR)
  built.runTransport(true, true)
  const io = makeIo()
  const go = (over: Partial<Controls>, seconds: number) => {
    const p = packParams({ ...DEFAULT_CONTROLS, ...TIED, ...over })
    for (let b = 0; b < (seconds * SR) / BLOCK; b++) built.chain.process(io, p)
    return built.pcmKeys.soundingNotes(new Int16Array(8))
  }
  expect(go({ pcmEnds: 1 }, 1)).toBe(3)
  expect(go({ pcmEnds: 0, pcmKeyGate: 1 }, 5)).toBe(0)
})

test('a key tapped on a note the memory holds leaves it held', () => {
  const built = buildBender(SR)
  built.runTransport(true, true)
  const io = makeIo()
  const p = packParams({ ...DEFAULT_CONTROLS, ...TIED, pcmEnds: 1, pcmPoly: 1 })
  const go = (seconds: number) => {
    for (let b = 0; b < (seconds * SR) / BLOCK; b++) built.chain.process(io, p)
    return built.pcmKeys.soundingNotes(new Int16Array(8))
  }
  expect(go(0.5)).toBe(3)
  for (const tap of [built.toyChip, built.pcmKeys]) {
    tap.noteOn(3)
    expect(go(0.2)).toBe(4)
    built.noteOff(3)
    built.pcmKeys.noteOff(3)
    expect(go(0.5)).toBe(3)
  }
  built.runTransport(false, false)
  expect(go(1)).toBe(0)
})
