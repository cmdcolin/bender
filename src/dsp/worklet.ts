import { DEFAULT_CONTROLS } from '../controls.ts'
import { MAX_SOURCES, N_PARAMS, packParams } from '../engine/params.ts'
import { KEYBEDS } from '../machines.ts'
import { Arc } from './arc.ts'
import { buildBender, type BuiltChain, type KeyedChip } from './build.ts'
import { Cue } from './cue.ts'
import { Deck } from './deck.ts'
import { N_WIRES } from './modbus.ts'
import { ScopeTrace, SCOPE_RING_MASK } from './scopeTrace.ts'
import { pour, slab, type Tracks } from './slab.ts'
import { Smoother } from './smoother.ts'
import { BLOCK, METER_EVERY, type StereoBlock } from './stage.ts'

import type { MeterMsg, ToWorklet } from '../engine/messages.ts'

const REC_CHUNK = 1 << 15 // frames per posted slab (~0.7 s at 48 k)
const HEARD_CHUNK = 1024 // 21 ms, about a frame of a screen

class BenderProcessor extends AudioWorkletProcessor {
  private target = new Float32Array(N_PARAMS)
  private built: BuiltChain
  private deck: Deck
  private smoother: Smoother
  private arc = new Arc()
  private cue = new Cue(this.target)
  private io: StereoBlock
  private micMono = new Float32Array(BLOCK)
  private trace = new ScopeTrace()
  private meterCountdown = METER_EVERY
  private meterMsg: MeterMsg
  // Each keybed's note report, written into per meter post and handed over as
  // it stands. Slicing them to length would have been small arrays sixty times
  // a second on the thread that cannot afford a collection, so the counts ride
  // along instead and the reader takes that many.
  private keyChips: KeyedChip[]
  private keyNotes: Int16Array[]
  private keyNoteCounts: number[] = KEYBEDS.map(() => 0)
  private peak = 0
  private duck = 0
  private recording = false
  private take = slab(REC_CHUNK)
  private retro = slab(REC_CHUNK)
  private readonly takeFull = () => this.flushRec(false)
  private readonly retroFull = () => this.postRetro(false)
  private listening = false
  private heard = slab(HEARD_CHUNK)
  private readonly heardFull = () => {
    this.heard.fill = 0
    this.port.postMessage({
      kind: 'heard',
      l: this.heard.l,
      r: this.heard.r,
      travel: this.travel,
    })
  }
  // How far the page's loop had gone at each block of that slab.
  private readonly travel = new Float64Array(HEARD_CHUNK / BLOCK + 1)
  private recStems = false
  // The source tapes, one mono slab each, standing whether anybody ever
  // records stems or not. 1 MB of the worklet's heap sitting idle is the
  // price of never allocating them: the alternative is 1 MB drawn on the
  // audio thread the first time a stem take is armed, and a collector run on
  // this thread is a hole in the sound wherever it lands.
  private stemSlabs = Array.from(
    { length: MAX_SOURCES },
    () => new Float32Array(REC_CHUNK),
  )
  private stemTracks: Tracks

  constructor() {
    super()
    // Seeded off the clock, so the noise, the faults and the reboots are this
    // session's rather than the same stream every page load. A board is still a
    // board — what it does is reproducible — but a take is a take.
    this.built = buildBender(sampleRate, (Date.now() ^ 0x5bd1) >>> 0)
    // Around the chain rather than after it: the chain renders at its own rate
    // into the deck's rings and the deck reads them back at whatever the
    // varispeed is set to, so every rate on the board moves together.
    this.deck = new Deck(this.built.chain, sampleRate)
    this.stemTracks = {
      from: this.deck.stems,
      block: BLOCK,
      into: this.stemSlabs,
    }
    this.smoother = new Smoother(sampleRate, BLOCK)
    this.io = {
      l: new Float32Array(BLOCK),
      r: new Float32Array(BLOCK),
      n: BLOCK,
    }
    this.target.set(packParams(DEFAULT_CONTROLS))
    this.built.toyDrum.cue = this.cue
    const { keybeds } = this.built
    this.keyChips = KEYBEDS.map(d => keybeds[d].chip)
    this.keyNotes = KEYBEDS.map(d => new Int16Array(keybeds[d].voices))
    const { chain, sampler, fourTrack } = this.built
    this.meterMsg = {
      kind: 'meter',
      at: 0,
      peak: 0,
      scope: this.trace.out,
      tick: 0,
      drumClock: 0,
      drumStepMs: 0,
      cued: 0,
      hits: 0,
      laps: 0,
      lapSecs: 0,
      strays: 0,
      arc: 0,
      tunePos: 0,
      tuneFrac: 0,
      monoSeqPos: 0,
      monoSeqFrac: 0,
      monoSeqStepMs: 0,
      leadSeqPos: 0,
      leadSeqFrac: 0,
      leadSeqStepMs: 0,
      monoSeqRam: this.built.melody.notes,
      monoSeqFlags: this.built.melody.flags,
      monoSeqDamage: 0,
      leadSeqRam: this.built.leadMelody.notes,
      leadSeqFlags: this.built.leadMelody.flags,
      leadSeqDamage: 0,
      tuneStepMs: 0,
      duck: 0,
      rail: 1,
      reboots: 0,
      rail2: 1,
      reboots2: 0,
      faults: 0,
      faultStage: '',
      keyNotes: this.keyNotes,
      keyNoteCounts: this.keyNoteCounts,
      taps: chain.taps,
      ldr: chain.ldr,
      returns: chain.returns,
      bands: chain.bands.levels,
      walk: chain.walk,
      dropped: 0,
      sampleSecs: 0,
      samplePos: 0,
      samplePlaying: false,
      sampleTaking: false,
      sampleUndo: 0,
      samplePeaks: sampler.peaks,
      sampleIn: 0,
      sampleOut: 1,
      fourHeads: fourTrack.heads,
      fourLaps: fourTrack.laps,
      fourPeaks: fourTrack.peaks,
      fourShed: fourTrack.shed,
    }
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- assigning onmessage starts the port; a listener would need its own start()
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => {
      const msg = e.data
      switch (msg.kind) {
        case 'params':
          this.target.set(msg.pack)
          this.cue.hold()
          break
        case 'cue':
          this.cue.arm(msg.id, msg.at, msg.pack, msg.mask)
          break
        case 'uncue':
          this.cue.drop()
          break
        case 'sample':
          this.built.sampler.setBuffer(msg.mono, msg.peaks, msg.undo)
          break
        case 'seek':
          this.built.sampler.seek(msg.frac)
          break
        case 'closeTake':
          this.built.sampler.closeTake()
          break
        case 'undoTake':
          this.built.sampler.undo()
          break
        case 'fourBlank':
          this.built.fourTrack.blank()
          break
        case 'noteOn':
          this.built.chain.keyGate(msg.semitone, true)
          this.built.keybeds[msg.dest ?? 'toy'].chip.noteOn(
            msg.semitone,
            msg.gain,
          )
          break
        case 'noteOff':
          this.built.chain.keyGate(msg.semitone, false)
          if (msg.dest === undefined || msg.dest === 'toy')
            this.built.noteOff(msg.semitone)
          else this.built.keybeds[msg.dest].chip.noteOff(msg.semitone)
          break
        case 'drumHit':
          this.built.toyDrum.strike(msg.bits, msg.gain)
          if (msg.skipTick !== undefined)
            this.built.toyDrum.skip(msg.bits, msg.skipTick)
          break
        case 'struckHit':
          this.built[msg.target].strikeAt(msg.x, msg.y, msg.gain)
          break
        case 'talk':
          this.built.prattle.say()
          break
        case 'sfx': {
          const chip =
            msg.dest === 'fm' ? this.built.fmChip : this.built.toyChip
          if (msg.on) chip.sfxOn(msg.sfx)
          else chip.sfxOff(msg.sfx)
          break
        }
        case 'record':
          if (msg.on) {
            this.take.fill = 0
            this.recStems = !!msg.stems
            this.built.chain.capturing = this.recStems
            if (this.recStems) this.deck.armStems()
            this.recording = true
          } else if (this.recording) {
            this.recording = false
            this.built.chain.capturing = false
            this.flushRec(true)
          }
          break
        case 'transport':
          this.built.runTransport(msg.tune, msg.drums)
          break
        case 'panic':
          this.built.chain.panic()
          this.deck.panic()
          break
        case 'lineRestore':
          ;(msg.card === 'lead'
            ? this.built.leadMelody
            : this.built.melody
          ).restore()
          break
        case 'retroFlush':
          this.postRetro(true)
          break
        case 'wild':
          this.arc.setWild(msg.wild)
          break
        case 'bands':
          this.built.chain.bands.on = msg.on
          if (!msg.on) this.built.chain.bands.reset()
          break
        case 'film': {
          const last = this.built.chain.film.thread(msg.loop, msg.print)
          if (last !== null)
            this.port.postMessage({ kind: 'filmBack', loop: last }, [
              last.l.buffer,
              last.r.buffer,
            ])
          break
        }
        case 'filmTurn':
          this.built.chain.film.turn(msg.speed)
          break
        case 'filmHand':
          this.built.chain.film.hand(msg.by)
          break
        case 'listen':
          this.listening = msg.on
          this.heard.fill = 0
          this.travel.fill(this.built.chain.film.travel)
          break
        case 'probe':
          this.port.postMessage({
            kind: 'probed',
            id: msg.id,
            heard: this.smoother.cur.slice(),
            wires: this.built.chain.wireLevels(
              this.smoother.cur,
              new Float32Array(N_WIRES),
            ),
          })
          break
      }
    }
  }

  // Hand the take's audio to the main thread a slab at a time; it owns the
  // growing tape, the worklet only ever holds one chunk.
  //
  // Posted without transfer, so the two slab buffers are allocated once and
  // written over for the whole take. Transferring meant a fresh 128 kB pair off
  // the audio thread's heap every 0.7 s, and a collector run on this thread is
  // a hole in the sound.
  //
  // The serializer still copies the slabs, and it copies them here — postMessage
  // serializes synchronously on the thread that calls it. What that buys is the
  // kind of cost: a 128 kB memcpy every 0.7 s is 13 µs in a block that has
  // 2.7 ms, and it lands where the schedule can see it, where an allocation
  // lands whenever the collector decides.
  private flushRec(done: boolean) {
    const n = this.take.fill
    this.take.fill = 0
    this.port.postMessage({
      kind: 'rec',
      l: this.take.l,
      r: this.take.r,
      n,
      done,
      // A slab per source on the same terms, and only when the take asked for
      // them: 1 MB more for the serializer every 0.7 s, which measured 80 µs
      // in a block that has 2700 back when there were six sources.
      stems: this.recStems ? this.stemSlabs : undefined,
    })
  }

  private postRetro(done: boolean) {
    const n = this.retro.fill
    this.retro.fill = 0
    this.port.postMessage({
      kind: 'retro',
      l: this.retro.l,
      r: this.retro.r,
      n,
      done,
    })
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]
    if (!out?.[0]) return true
    const n = out[0].length
    const io = this.io
    io.n = n

    const mic = inputs[0]?.[0]
    if (mic) {
      const mic2 = inputs[0]?.[1]
      for (let i = 0; i < n; i++) {
        this.micMono[i] = mic2 ? 0.5 * (mic[i]! + mic2[i]!) : mic[i]!
      }
    }
    // At the rate it arrived, whatever the deck is doing. The chain's own copy
    // is read back out of that ring a block at a time, resampled, so a mic at
    // half speed still comes out at the pitch it went in.
    this.deck.pushMic(mic ? this.micMono : null, n)

    this.cue.reach(this.built.toyDrum.tick, this.smoother.cur)
    this.smoother.step(
      this.arc.step(
        this.target,
        n,
        sampleRate,
        this.built.toyDrum.tick,
        this.built.toyDrum.stepHz,
      ),
    )
    this.deck.process(io, this.smoother.cur)
    this.built.sampler.redraw()

    // subarray builds a view object, and a view object on the audio thread is
    // garbage on the audio thread. A full block is what the host asks for
    // essentially always, so the copy that needs no view is the one to take.
    const l = io.l
    const r = io.r
    if (n === BLOCK) {
      out[0].set(l)
      if (out[1]) out[1].set(r)
    } else {
      out[0].set(l.subarray(0, n))
      if (out[1]) out[1].set(r.subarray(0, n))
    }

    // One pass for the trace and the peak: two walks over the same 128 samples
    // were two loop set-ups and two passes over the same line.
    const ring = this.trace.ring
    let scopePos = this.trace.pos
    let peak = this.peak
    for (let i = 0; i < n; i++) {
      const v = l[i]!
      ring[scopePos] = v
      scopePos = (scopePos + 1) & SCOPE_RING_MASK
      const a = v < 0 ? -v : v
      if (a > peak) peak = a
    }
    this.trace.pos = scopePos
    this.peak = peak

    // The take's slab, and its stems when it asked for them, as it goes; the
    // last half minute whether or not anything is recording.
    if (this.recording)
      pour(
        this.take,
        l,
        r,
        n,
        this.recStems ? this.stemTracks : null,
        this.takeFull,
      )
    pour(this.retro, l, r, n, null, this.retroFull)
    if (this.listening) {
      const { travel, heard } = this
      const block = heard.fill / BLOCK
      if (block === 0) travel[0] = travel[travel.length - 1]!
      travel[block + 1] = this.built.chain.film.travel
      pour(heard, l, r, n, null, this.heardFull)
    }

    this.duck = Math.max(this.duck, this.built.chain.duck)
    if (--this.meterCountdown <= 0) {
      this.meterCountdown = METER_EVERY
      // Unrolled into a buffer this owns and posted untransferred: a fresh
      // array sixty times a second was garbage on the one thread that cannot
      // afford a collection, and the serializer's 2 kB copy costs nothing.
      this.trace.unroll(peak)
      const rail = this.built.rail
      const sampler = this.built.sampler
      const four = this.built.fourTrack
      four.watch()
      for (let i = 0; i < this.keyChips.length; i++)
        this.keyNoteCounts[i] = this.keyChips[i]!.soundingNotes(
          this.keyNotes[i]!,
        )
      const m = this.meterMsg
      m.at = currentTime
      m.peak = peak
      m.tick = this.built.toyDrum.tick
      m.drumClock = this.built.toyDrum.stepClock
      m.drumStepMs = this.built.toyDrum.stepMs
      m.cued = this.cue.landed
      m.hits = this.built.toyDrum.takeFired()
      m.laps = this.built.glitchBuf.laps
      m.lapSecs = this.built.glitchBuf.lapSecs
      m.strays = this.built.toyDrum.wander.packed
      m.arc = this.arc.pos
      m.tunePos = this.built.toyChip.tunePos
      m.tuneFrac = this.built.toyChip.tuneFrac
      m.monoSeqPos = this.built.melody.at
      m.monoSeqFrac = this.built.melody.frac
      m.monoSeqStepMs = this.built.melody.stepMs
      m.leadSeqPos = this.built.leadMelody.at
      m.leadSeqFrac = this.built.leadMelody.frac
      m.leadSeqStepMs = this.built.leadMelody.stepMs
      m.monoSeqDamage = this.built.melody.damage
      m.leadSeqDamage = this.built.leadMelody.damage
      m.tuneStepMs = this.built.toyChip.tuneStepMs
      m.duck = this.duck
      m.rail = rail.v
      m.reboots = rail.rebootCount
      m.rail2 = this.built.supplies.second.v
      m.reboots2 = this.built.supplies.second.rebootCount
      m.faults = this.built.chain.faults
      m.faultStage = this.built.chain.faultStage
      m.dropped = this.built.chain.dropped
      m.sampleSecs = sampler.frames / sampleRate
      m.samplePos = sampler.head
      m.samplePlaying = sampler.rolling
      m.sampleTaking = sampler.open
      m.sampleUndo = sampler.undoState
      m.sampleIn = sampler.windowIn
      m.sampleOut = sampler.windowOut
      if (this.built.chain.bands.on) this.built.chain.bands.settle()
      this.port.postMessage(m)
      this.peak = 0
      this.duck = 0
      this.built.chain.taps.fill(0)
      this.built.chain.ldr.fill(0)
      this.built.chain.returns.fill(0)
    }
    return true
  }
}

registerProcessor('bender', BenderProcessor)
