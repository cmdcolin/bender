import { IDX } from '../engine/params.ts'
import { RecordHead } from './recordHead.ts'
import { hermite } from './util/delayline.ts'
import { lpCoef } from './util/onepole.ts'

import type { StereoBlock } from './stage.ts'

/** Both sides are the same length. */
export interface FilmLoop {
  l: Float32Array
  r: Float32Array
}

// A stereo loop another page hands over, played onto the mix bus beside the
// machines. videoskillet's lab sends a picture through it, one scan line after
// another, and draws the picture again from what the board makes of it. The
// chain turns the loop, so it slows down with the deck.
//
// It can print as well: what comes out of the board goes back down where the
// loop was read, so each lap has been through the pedals once more than the
// last. Spool does the same in mono.
//
// And it can turn as a record does. A motor runs it at any speed either way, and
// a hand laid on it drags it along the groove until it lets go.

// How closely the loop follows the hand, and how soon the motor has it back up
// to speed, each as the corner of a one-pole. The mat slips under a record, so
// letting go takes longer than grabbing.
const GRIP_HZ = 30
const SLIP_HZ = 3
// The seconds a hand's pull takes to close the distance to it.
const REACH_S = 0.02
// A page hears of a hand in steps, a screen's frame or so apart. The loop goes
// from one to the next at an even pace, over the time that lay between them and
// no longer than this.
const LONGEST_STEP_S = 0.05
// The fastest a hand can drag it, against its own speed.
const FASTEST = 12
// Below this speed a needle hears less and less, and nothing at rest. It fades
// at the rate of the grip, so a scratch that turns round in passing makes no
// hole in the sound.
const CREEP = 0.05
// Close enough to the motor's speed to run at it.
const NEAR = 1e-3

export class Film {
  /** How far the loop has gone under the head since it was put on, in samples,
      less what it has gone back. A loop of the same length carries on from it. */
  travel = 0
  private loop: FilmLoop | null = null
  private at = 0
  private from = 0
  private printing = false
  private speed = 1
  private motor = 1
  private level = 1
  private held = false
  // How far the hand has gone since it was laid on, in samples, on its way to
  // where it was last heard of: how fast it goes, for how many samples more, and
  // how many have passed since then. And how far the loop has followed it.
  private pull = 0
  private pace = 0
  private left = 0
  private since = 0
  private dragged = 0
  // Whether the last block was read a sample at a time at the speed it was
  // recorded, which is the only way it can be recorded over.
  private steady = true
  private readonly grip: number
  private readonly slip: number
  private readonly reach: number
  private readonly longest: number
  private readonly headL: RecordHead
  private readonly headR: RecordHead

  constructor(sr: number) {
    this.headL = new RecordHead(sr, 0x51de)
    this.headR = new RecordHead(sr, 0x0dd5)
    this.grip = lpCoef(GRIP_HZ, sr)
    this.slip = lpCoef(SLIP_HZ, sr)
    this.reach = REACH_S * sr
    this.longest = LONGEST_STEP_S * sr
  }

  /** Runs the loop at `speed`: 1 as it was recorded, under 0 backwards. */
  turn(speed: number) {
    this.motor = speed
  }

  /** Drags the loop to `by` samples past where the hand was laid on it, or lets
      go with null. */
  hand(by: number | null) {
    if (by === null) {
      this.held = false
      return
    }
    if (!this.held) {
      this.held = true
      this.pull = 0
      this.dragged = 0
      this.since = 0
    }
    this.left = Math.min(Math.max(this.since, 1), this.longest)
    this.pace = (by - this.pull) / this.left
    this.since = 0
  }

  /** Puts a loop on, or takes the last one off with null, and hands the last
      one back. A new loop of the same length carries on from the place the last
      had reached, so a page can change the picture while it plays. */
  thread(loop: FilmLoop | null, printing = false) {
    const last = this.loop
    this.printing = printing
    this.loop = loop === null || loop.l.length === 0 ? null : loop
    if (last?.l.length !== this.loop?.l.length) {
      this.at = 0
      this.travel = 0
    }
    if (this.loop === null) {
      this.held = false
      this.motor = 1
      this.speed = 1
      this.level = 1
    }
    return last
  }

  process(io: StereoBlock) {
    if (this.loop === null) return
    this.steady =
      !this.held && this.speed === 1 && this.motor === 1 && this.level === 1
    if (!this.steady) {
      this.drag(io, this.loop)
      return
    }
    const { l, r } = this.loop
    let at = this.at
    this.from = at
    this.travel += io.n
    for (let i = 0; i < io.n; i++) {
      io.l[i]! += l[at]!
      io.r[i]! += r[at]!
      if (++at === l.length) at = 0
    }
    this.at = at
  }

  private drag(io: StereoBlock, { l, r }: FilmLoop) {
    const { length } = l
    const { held, motor, pace } = this
    const coef = held ? this.grip : this.slip
    let { speed, at, dragged, level, pull, left } = this
    this.since += io.n
    const was = dragged
    for (let i = 0; i < io.n; i++) {
      let want = motor
      if (held) {
        const going = left > 0
        if (going) {
          pull += pace
          left--
        }
        want = (going ? pace : 0) + (pull - dragged) / this.reach
      }
      speed += coef * (Math.min(Math.max(want, -FASTEST), FASTEST) - speed)
      dragged += speed
      at += speed
      if (at >= length) at %= length
      else if (at < 0) at = (at % length) + length
      const now = Math.floor(at)
      const t = at - now
      const a = (now + length - 1) % length
      const b = now % length
      const c = (now + 1) % length
      const d = (now + 2) % length
      level += this.grip * (Math.min(Math.abs(speed) / CREEP, 1) - level)
      io.l[i]! += level * hermite(l[a]!, l[b]!, l[c]!, l[d]!, t)
      io.r[i]! += level * hermite(r[a]!, r[b]!, r[c]!, r[d]!, t)
    }
    if (!held && Math.abs(speed - motor) < NEAR) speed = motor
    if (level > 1 - NEAR) level = 1
    // Back at its own speed it reads whole samples again.
    if (speed === 1 && motor === 1) {
      dragged += Math.round(at) - at
      at = Math.round(at) % length
    }
    this.pull = pull
    this.left = left
    this.speed = speed
    this.level = level
    this.dragged = dragged
    this.travel += dragged - was
    this.at = at
  }

  /** Lays what the board made of the last block down where it was read. Wear,
      Hiss and Hold are Spool's own knobs. */
  print(io: StereoBlock, p: Float32Array) {
    if (this.loop === null || !this.printing || !this.steady) return
    const { l, r } = this.loop
    const { headL, headR } = this
    headL.set(p[IDX.loopWear]!, p[IDX.loopHiss]!, p[IDX.loopHold]!)
    headR.set(p[IDX.loopWear]!, p[IDX.loopHiss]!, p[IDX.loopHold]!)
    let at = this.from
    for (let i = 0; i < io.n; i++) {
      l[at] = headL.lay(l[at]!, io.l[i]!)
      r[at] = headR.lay(r[at]!, io.r[i]!)
      if (++at === l.length) at = 0
    }
  }
}
