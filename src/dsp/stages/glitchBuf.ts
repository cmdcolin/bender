import { IDX } from '../../engine/params.ts'
import { Bus, FAULT_NAMES } from '../bus.ts'
import { MIC, micInto } from '../micJacks.ts'
import { DEST, hop } from '../modbus.ts'
import { Burst } from '../util/burst.ts'
import { clamp, clamp01 } from '../util/clamp.ts'
import { Transient } from '../util/follower.ts'
import { mulberry32, type Rng } from '../util/rng.ts'
import { flushDenormal } from '../util/softclip.ts'

import type { Ctx, Stage, StereoBlock } from '../stage.ts'

export const GLITCH_CLOCK = [
  'free',
  '1/4 step',
  '1/3 step',
  '1/2 step',
  '1 step',
  '2 steps',
  '4 steps',
]
const CLOCK_STEPS = [0, 1 / 4, 1 / 3, 1 / 2, 1, 2, 4]

export const GLITCH_LINES = 18

// The slice a stock event loops comes from the newest two seconds, however much
// more the RAM holds.
const STOCK_S = 2
const RAM_S = 5
const MIN_SLICE = 16

// Full Ratchet halves the loop every lap, down to a loop short enough to be a
// 400 Hz tone. Turned the other way it starts five laps down and doubles.
const MIN_LAP_S = 0.0025
const OPEN_LAPS = 5

// A full Spindle loses two thirds of its speed in 350 ms with nothing sagging,
// and half the rail gone stops it outright.
const COAST_S = 0.35
const MOTOR_S = 0.02
const SPIN_SAG = 2
const STALL = 0.04

const SECTORS_A_SECOND = 75
const SECTORS_A_TURN = 9
const GOOD = 0
const INTERPOLATE = 1
const HOLD = 2
const MUTE = 3

const GRAINS = 6
const GRAIN_S = 0.08
const GRAIN_SPAN_S = 0.32
const GRAIN_REACH = 4
// The window's mean square is 256/630, so this many of them sum to unity power.
const GRAIN_GAIN = 1 / Math.sqrt((GRAINS * 256) / 630)

class Grain {
  left = 0
  len = 1
  behind = 0
  pos = 0
  rate = 1
  gainL = 0
  gainR = 0
}

// Rolling record buffer with probabilistic stutter/reverse/repitch replay of
// the last slice — the broken CD player.
//
// Past stock it is a portable player with anti-skip RAM. Slices can be cut on
// the kit's steps, and an event then ends on one whatever its loop did in
// between. Repeats play off a motor on the board's rail, the sled can land on
// anything still in the RAM, and what comes off the disc goes through the
// player's error handling, a sector at a time.
export class GlitchBuf implements Stage {
  label = 'glitchBuf'
  /** Laps begun of the slices it replays, and how long the last one is. A page
      that plays a picture beside the sound jumps it back on these. */
  laps = 0
  lapSecs = 0
  private bufL: Float32Array
  private bufR: Float32Array
  private readonly mask: number
  private readonly stockN: number
  private writePos = 0
  private filled = 0
  private sliceCountdown = 0
  private glitching = false
  private repeatsLeft = 0
  private playPos = 0
  /** How far the slice's first sample is behind the write head. */
  private behind = 0
  private sliceLen = 0
  private reverse = false
  private rate = 1
  private rng: Rng
  private micTrig: Transient
  private fault: Burst

  private wasDeep = false
  private subs = 0
  private stepLen: number
  private idleLeft = 0
  private idleTick = 0
  private lap = 0
  private lapLen = 1
  private lapAt = 0
  private coast = 1
  private speed = 1

  private readonly grains = Array.from({ length: GRAINS }, () => new Grain())
  private grainWait = 0
  private nextGrain = 0

  private readonly sector: number
  private readonly goodL: Float32Array
  private readonly goodR: Float32Array
  private sectorAt = 0
  private turn = 0
  private run = 0
  private state = GOOD
  private patch = 1
  private patchLeft = 0
  private stride = 4
  private loop = 1
  private fromL = 0
  private fromR = 0
  private toL = 0
  private toR = 0
  private strideAt = 0
  private disc: Rng

  private readonly bus: Bus
  private readonly lineShift: number
  private line = -1
  private lineFault = 0
  private lineCut = 1
  private outL = 0
  private outR = 0
  private lastL = 0
  private lastR = 0

  private readonly sr: number

  constructor(sr: number, seed = 505) {
    this.sr = sr
    this.stockN = Math.ceil(STOCK_S * sr)
    const bits = Math.ceil(Math.log2(RAM_S * sr))
    this.mask = 2 ** bits - 1
    this.bufL = new Float32Array(2 ** bits)
    this.bufR = new Float32Array(2 ** bits)
    this.rng = mulberry32(seed)
    this.micTrig = new Transient(sr)
    // A disc that has started skipping skips again on the next revolution.
    this.fault = new Burst(sr, 0.9)
    this.stepLen = sr / 8
    this.sector = Math.round(sr / SECTORS_A_SECOND)
    this.goodL = new Float32Array(this.sector)
    this.goodR = new Float32Array(this.sector)
    this.disc = mulberry32(seed ^ 0xd15c)
    this.bus = new Bus(GLITCH_LINES, seed ^ 0xadd4)
    this.lineShift = Math.max(bits - GLITCH_LINES, 0)
  }

  when(p: Float32Array) {
    return p[IDX.glitchMix]! > 0
  }

  private beginEvent(p: Float32Array, sliceSamples: number) {
    this.glitching = true
    this.repeatsLeft = 1 + Math.floor(this.rng() * p[IDX.glitchRepeat]!)
    this.sliceLen = sliceSamples
    this.behind = sliceSamples
    this.reverse = this.rng() < p[IDX.glitchRevProb]!
    this.rate = this.pickRate(p)
    this.playPos = this.reverse ? sliceSamples - 1 : 0
  }

  private countLap(samples: number) {
    this.laps++
    this.lapSecs = samples / this.sr
  }

  private pickRate(p: Float32Array) {
    const pitchMode = Math.round(p[IDX.glitchPitch]!)
    const pick = pitchMode === 3 ? Math.floor(this.rng() * 3) : pitchMode
    return pick === 1 ? 0.5 : pick === 2 ? 2 : 1
  }

  process(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    this.bus.age(io.n / this.sr)
    const bay = ctx.mod
    const line =
      hop(
        p[IDX.glitchAddrLine]!,
        GLITCH_LINES + 1,
        bay.read(DEST.glitchAddrLine),
      ) - 1
    const deep =
      line >= 0 ||
      p[IDX.glitchClock]! >= 0.5 ||
      p[IDX.glitchRatchet]! !== 0 ||
      p[IDX.glitchSled]! > 0 ||
      p[IDX.glitchDamage]! > 0 ||
      p[IDX.glitchSpindle]! > 0 ||
      p[IDX.glitchSmear]! > 0 ||
      bay.read(DEST.glitchRatchet) !== null ||
      bay.read(DEST.glitchSled) !== null ||
      bay.read(DEST.glitchDamage) !== null ||
      bay.read(DEST.glitchSmear) !== null
    if (deep !== this.wasDeep) {
      this.wasDeep = deep
      this.glitching = false
      this.sliceCountdown = 0
      this.settle()
    }
    if (deep) this.player(io, p, ctx, line)
    else this.stock(io, p, ctx)
  }

  private stock(io: StereoBlock, p: Float32Array, ctx: Ctx) {
    const mix = p[IDX.glitchMix]!
    const freeze = Math.round(p[IDX.glitchFreeze]!) === 1
    const sliceSamples = this.freeSlice(p)
    const baseProb = p[IDX.glitchProb]!
    const mod = ctx.mod.read(DEST.glitch)
    const micTrig = micInto(p, ctx, MIC.glitchTrig)
    const cluster = p[IDX.faultCluster]!
    const { bufL, bufR, mask, stockN } = this

    for (let i = 0; i < io.n; i++) {
      this.fault.step()
      if (!freeze) this.record(io.l[i]!, io.r[i]!)

      this.sliceCountdown -= 1
      if (this.sliceCountdown <= 0) {
        this.sliceCountdown = sliceSamples
        const prob = mod ? clamp01(baseProb + mod[i]!) : baseProb
        if (
          !this.glitching &&
          (freeze || this.fault.roll(prob, cluster, this.rng, sliceSamples))
        ) {
          this.beginEvent(p, sliceSamples)
          this.countLap(sliceSamples)
        }
      }
      // mic soldered onto the trigger line: a shout stutters the buffer
      if (
        micTrig &&
        !this.glitching &&
        this.micTrig.process(micTrig[i]!, 0.05)
      ) {
        this.beginEvent(p, sliceSamples)
        this.countLap(sliceSamples)
      }

      let wetL = io.l[i]!
      let wetR = io.r[i]!
      if (this.glitching) {
        let age = this.behind - 1 - Math.floor(this.playPos)
        if (age >= stockN) age %= stockN
        const idx = (this.writePos - 1 - age) & mask
        const kept = age < this.filled
        wetL = kept ? bufL[idx]! : 0
        wetR = kept ? bufR[idx]! : 0
        this.playPos += this.reverse ? -this.rate : this.rate
        const done = this.reverse
          ? this.playPos < 0
          : this.playPos >= this.sliceLen
        if (done) {
          this.repeatsLeft -= 1
          if (freeze) this.repeatsLeft = 1
          if (this.repeatsLeft <= 0) {
            this.glitching = false
          } else {
            this.playPos = this.reverse ? this.sliceLen - 1 : 0
            this.countLap(this.sliceLen)
          }
        }
      }

      io.l[i] = io.l[i]! * (1 - mix) + wetL * mix
      io.r[i] = io.r[i]! * (1 - mix) + wetR * mix
    }
  }

  private freeSlice(p: Float32Array) {
    return Math.max(
      Math.floor((p[IDX.glitchSliceMs]! / 1000) * this.sr),
      MIN_SLICE,
    )
  }

  private record(l: number, r: number) {
    this.bufL[this.writePos] = l
    this.bufR[this.writePos] = r
    this.writePos = (this.writePos + 1) & this.mask
    this.behind += 1
    if (this.filled <= this.mask) this.filled += 1
  }

  private player(io: StereoBlock, p: Float32Array, ctx: Ctx, line: number) {
    const bay = ctx.mod
    const mix = p[IDX.glitchMix]!
    const baseProb = p[IDX.glitchProb]!
    const mod = bay.read(DEST.glitch)
    const micTrig = micInto(p, ctx, MIC.glitchTrig)
    const cluster = p[IDX.faultCluster]!
    const ratchetLane = bay.read(DEST.glitchRatchet)
    const ratchet = clamp(
      p[IDX.glitchRatchet]! + (ratchetLane ? ratchetLane[0]! : 0),
      -1,
      1,
    )
    const sled = bay.knob(p, IDX.glitchSled, DEST.glitchSled)
    const damage = bay.knob(p, IDX.glitchDamage, DEST.glitchDamage)
    const smear = bay.knob(p, IDX.glitchSmear, DEST.glitchSmear)
    const spindle = p[IDX.glitchSpindle]!
    this.line = line
    this.lineFault = clamp(
      Math.round(p[IDX.glitchAddrFault]!),
      0,
      FAULT_NAMES.length - 1,
    )
    this.lineCut = p[IDX.glitchBusCut]!

    const every =
      CLOCK_STEPS[
        clamp(Math.round(p[IDX.glitchClock]!), 0, CLOCK_STEPS.length - 1)
      ]!
    const strobes = ctx.trig.stepNow
    const kit = ctx.trig.kitStepHz > 0
    const idleLen = (this.sr * 15) / Math.max(p[IDX.drumBpm]!, 1)
    if (every > 0) {
      const kitLen = ctx.trig.stepLenNow
      this.stepLen = kit && kitLen > 0 ? kitLen : idleLen
    }
    const slowest = (this.mask + 1) >> 1
    const slice =
      every > 0
        ? clamp(Math.round(this.stepLen * every), MIN_SLICE, slowest)
        : this.freeSlice(p)
    this.sliceCountdown = Math.min(this.sliceCountdown, slice)
    // A board that loads frozen fills the RAM before it holds it.
    const freeze =
      Math.round(p[IDX.glitchFreeze]!) === 1 &&
      this.filled >= Math.max(slice, this.stockN)

    const coasting = Math.exp(-spindle / (this.sr * COAST_S))
    const motor = 1 - Math.exp(-1 / (this.sr * MOTOR_S))
    const grainLen = Math.round((GRAIN_S + GRAIN_SPAN_S * smear) * this.sr)

    for (let i = 0; i < io.n; i++) {
      this.fault.step()
      if (!freeze) {
        this.record(io.l[i]!, io.r[i]!)
      }

      let edge = false
      if (every > 0) {
        let tick = kit ? strobes[i]! - 1 : -1
        if (!kit) {
          this.idleLeft -= 1
          if (this.idleLeft <= 0) {
            this.idleLeft += idleLen
            if (this.idleLeft <= 0) this.idleLeft = idleLen
            tick = this.idleTick
            this.idleTick = (this.idleTick + 1) & 63
          }
        }
        this.sliceCountdown -= 1
        if (tick >= 0) {
          edge = every < 1 || tick % every === 0
          this.subs = every < 1 ? Math.round(1 / every) - 1 : 0
          this.sliceCountdown = slice
        } else if (this.subs > 0 && this.sliceCountdown <= 0) {
          edge = true
          this.subs -= 1
          this.sliceCountdown = slice
        }
      } else {
        this.sliceCountdown -= 1
        if (this.sliceCountdown <= 0) {
          this.sliceCountdown = slice
          edge = true
        }
      }

      if (edge) {
        if (this.glitching) {
          this.repeatsLeft -= 1
          if (this.repeatsLeft <= 0) {
            if (freeze) this.goRound(p, slice, ratchet, sled)
            else this.glitching = false
          }
        }
        if (!this.glitching) {
          const prob = mod ? clamp01(baseProb + mod[i]!) : baseProb
          if (freeze || this.fault.roll(prob, cluster, this.rng, slice))
            this.skip(p, slice, ratchet, sled)
        }
      }
      if (
        micTrig &&
        !this.glitching &&
        this.micTrig.process(micTrig[i]!, 0.05)
      ) {
        this.skip(p, slice, ratchet, sled)
      }

      let wetL = io.l[i]!
      let wetR = io.r[i]!
      if (this.glitching) {
        if (this.lapAt >= this.lapLen) {
          this.lap += 1
          this.beginLap(ratchet, sled)
        }
        let level = 1
        if (spindle > 0) {
          this.coast *= coasting
          const pull = Math.max(
            this.coast * (1 - SPIN_SAG * spindle * ctx.droop[i]!),
            0,
          )
          this.speed += (pull - this.speed) * motor
          level = Math.min(this.speed / STALL, 1)
        } else this.speed = 1
        const from = this.reverse
          ? this.sliceLen - 1 - this.playPos
          : this.playPos
        this.at(this.behind - 1 - from)
        level *= 1 - smear
        wetL = this.outL * level
        wetR = this.outR * level
        this.playPos += this.rate * this.speed
        if (this.playPos >= this.sliceLen) this.playPos -= this.sliceLen
        this.lapAt += 1
        if (smear > 0) this.scatter(p, smear, grainLen)
      } else if (line >= 0) {
        this.at(0)
        wetL = this.outL
        wetR = this.outR
      }

      for (let k = 0; k < GRAINS; k++) {
        const g = this.grains[k]!
        if (g.left <= 0) continue
        if (!freeze) g.behind += 1
        this.at(g.behind - 1 - g.pos)
        const x = g.left / g.len
        const bow = 4 * x * (1 - x)
        const w = bow * bow
        wetL += this.outL * w * g.gainL
        wetR += this.outR * w * g.gainR
        g.pos += g.rate * this.speed
        g.left -= 1
      }

      if (damage > 0) {
        this.correct(wetL, wetR, damage)
        wetL = this.outL
        wetR = this.outR
      }

      io.l[i] = io.l[i]! * (1 - mix) + wetL * mix
      io.r[i] = io.r[i]! * (1 - mix) + wetR * mix
    }
    this.coast = flushDenormal(this.coast)
    this.speed = flushDenormal(this.speed)
  }

  private skip(p: Float32Array, slice: number, ratchet: number, sled: number) {
    this.beginEvent(p, slice)
    // from the sample the last edge landed on, so a hit keeps its attack
    this.behind = slice + 1
    this.playPos = 0
    this.lap = 0
    this.coast = 1
    this.speed = 1
    this.grainWait = 0
    this.beginLap(ratchet, sled)
  }

  // A frozen disc runs the whole event again rather than one lap of it, so its
  // ratchet winds up and its motor spins down over and over.
  private goRound(
    p: Float32Array,
    slice: number,
    ratchet: number,
    sled: number,
  ) {
    this.sliceLen = slice
    this.behind = Math.max(this.behind, slice + 1)
    this.repeatsLeft = 1 + Math.floor(this.rng() * p[IDX.glitchRepeat]!)
    this.lap = 0
    this.coast = 1
    this.speed = 1
    this.beginLap(ratchet, sled)
  }

  private beginLap(ratchet: number, sled: number) {
    const halvings =
      ratchet > 0
        ? ratchet * this.lap
        : -ratchet * Math.max(OPEN_LAPS - this.lap, 0)
    this.lapLen = Math.max(
      Math.round(this.sliceLen * Math.pow(2, -halvings)),
      Math.min(Math.ceil(this.sr * MIN_LAP_S), this.sliceLen),
    )
    this.lapAt = 0
    this.playPos = 0
    this.countLap(this.lapLen)
    if (sled > 0 && this.rng() < sled) {
      // whole slices back, so on the kit's clock a jump lands on the beat
      const slices = Math.floor((this.filled - 1) / this.sliceLen)
      if (slices > 1)
        this.behind = (1 + Math.floor(this.rng() * slices)) * this.sliceLen + 1
    }
  }

  // One word off the RAM into outL and outR, `age` samples behind the newest.
  // A sound address bus is read between samples; a faulted one lands where it
  // lands.
  private at(age: number) {
    const near = Math.floor(age)
    if (this.line >= 0) {
      const { mask, lineShift } = this
      const addr = (this.writePos - 1 - near) & mask
      const word = this.bus.read(
        addr >> lineShift,
        this.line,
        this.lineFault,
        this.lineCut,
      )
      const got = (word << lineShift) | (addr & ((1 << lineShift) - 1))
      const kept = ((this.writePos - 1 - got) & mask) < this.filled
      this.outL = kept ? this.bufL[got]! : 0
      this.outR = kept ? this.bufR[got]! : 0
      return
    }
    if (near < 0 || (near & this.mask) >= this.filled) {
      this.outL = 0
      this.outR = 0
      return
    }
    const a = (this.writePos - 1 - near) & this.mask
    const f = age - near
    if (f === 0) {
      this.outL = this.bufL[a]!
      this.outR = this.bufR[a]!
      return
    }
    const b = (a - 1) & this.mask
    this.outL = this.bufL[a]! + (this.bufL[b]! - this.bufL[a]!) * f
    this.outR = this.bufR[a]! + (this.bufR[b]! - this.bufR[a]!) * f
  }

  // Overlapping windowed reads scattered back from the slice, so a repeat has
  // no edges and a frozen one no loop point.
  private scatter(p: Float32Array, smear: number, len: number) {
    this.grainWait -= 1
    if (this.grainWait > 0) return
    this.grainWait = Math.round((len / GRAINS) * (0.85 + 0.3 * this.rng()))
    const g = this.grains[this.nextGrain]!
    this.nextGrain = (this.nextGrain + 1) % GRAINS
    const rate = this.pickRate(p)
    const back = this.rng() < p[IDX.glitchRevProb]!
    const reach =
      this.sliceLen * (this.rng() + GRAIN_REACH * smear * smear * this.rng())
    g.len = len
    g.left = len
    g.pos = 0
    g.rate = back ? -rate : rate
    g.behind = Math.min(
      Math.max(this.behind + reach, back ? 1 : len * rate + 2),
      Math.max(this.filled, 1),
    )
    const gain = GRAIN_GAIN * Math.sqrt(smear)
    const side = this.rng()
    g.gainL = gain * Math.sqrt(2 * (0.15 + 0.7 * side))
    g.gainR = gain * Math.sqrt(2 * (0.85 - 0.7 * side))
  }

  // What the player does with a sector it could not read: draws a line between
  // the words it did get, or plays the last good sector again, or part of it, or shuts up. A
  // scratch comes round once a turn, nine sectors, and the disc is worse in
  // some places than others.
  private correct(l: number, r: number, damage: number) {
    if (this.sectorAt === 0) this.readSector(damage)
    const at = this.sectorAt
    this.sectorAt = at + 1 >= this.sector ? 0 : at + 1
    if (this.state === HOLD) {
      this.outL = this.goodL[at % this.loop]!
      this.outR = this.goodR[at % this.loop]!
    } else {
      this.goodL[at] = l
      this.goodR[at] = r
      if (this.state === MUTE) {
        this.outL = 0
        this.outR = 0
      } else if (this.state === INTERPOLATE) {
        if (this.strideAt >= this.stride) {
          this.strideAt = 0
          this.fromL = this.toL
          this.fromR = this.toR
          this.toL = l
          this.toR = r
        }
        const x = this.strideAt / this.stride
        this.outL = this.fromL + (this.toL - this.fromL) * x
        this.outR = this.fromR + (this.toR - this.fromR) * x
        this.strideAt += 1
      } else {
        this.outL = l
        this.outR = r
      }
    }
    this.lastL = this.outL
    this.lastR = this.outR
  }

  private readSector(damage: number) {
    const disc = this.disc
    this.turn = (this.turn + 1) % SECTORS_A_TURN
    this.patchLeft -= 1
    if (this.patchLeft <= 0) {
      this.patchLeft = Math.floor(15 + 90 * disc())
      this.patch = 0.3 + 1.1 * disc()
    }
    this.run -= 1
    if (this.run > 0) return
    const scratched = this.turn < 5 * damage
    const bad = Math.min(damage * this.patch * (scratched ? 1.4 : 0.8), 1)
    const roll = disc()
    const mute = 0.3 * bad * bad
    const hold = mute + 0.55 * bad
    const was = this.state
    this.state =
      roll < mute
        ? MUTE
        : roll < hold
          ? HOLD
          : roll < hold + 0.6 * bad
            ? INTERPOLATE
            : GOOD
    this.run = this.state === GOOD ? 1 : 1 + Math.floor(disc() * 5 * bad)
    if (this.state === HOLD)
      this.loop = this.sector >> Math.floor(disc() * 4 * bad)
    if (this.state === INTERPOLATE) {
      this.stride = 1 << (3 + Math.floor(disc() * (1 + 3 * bad)))
      if (was !== INTERPOLATE) {
        this.strideAt = this.stride
        this.toL = this.lastL
        this.toR = this.lastR
      }
    }
  }

  private settle() {
    for (const g of this.grains) g.left = 0
    this.sectorAt = 0
    this.state = GOOD
    this.run = 0
    this.turn = 0
    this.patchLeft = 0
    this.goodL.fill(0)
    this.goodR.fill(0)
    this.outL = 0
    this.outR = 0
    this.lastL = 0
    this.lastR = 0
    this.idleLeft = 0
    this.idleTick = 0
    this.subs = 0
    this.coast = 1
    this.speed = 1
    this.bus.reset()
  }

  sleep(p: Float32Array) {
    if (Math.round(p[IDX.glitchFreeze]!) !== 1) this.panic()
  }

  panic() {
    this.filled = 0
    this.glitching = false
    this.sliceCountdown = 0
    this.micTrig.reset()
    this.fault.reset()
    this.settle()
  }
}
