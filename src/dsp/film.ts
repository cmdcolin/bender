import { IDX } from '../engine/params.ts'
import { RecordHead } from './recordHead.ts'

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
export class Film {
  private loop: FilmLoop | null = null
  private at = 0
  private from = 0
  private printing = false
  private readonly headL: RecordHead
  private readonly headR: RecordHead

  constructor(sr: number) {
    this.headL = new RecordHead(sr, 0x51de)
    this.headR = new RecordHead(sr, 0x0dd5)
  }

  /** Puts a loop on, or takes the last one off with null, and hands the last
      one back. The new loop carries on from the place the last had reached, so
      a page can change the picture while it plays. */
  thread(loop: FilmLoop | null, printing = false) {
    const last = this.loop
    this.printing = printing
    this.loop = loop === null || loop.l.length === 0 ? null : loop
    this.at = this.loop === null ? 0 : this.at % this.loop.l.length
    return last
  }

  process(io: StereoBlock) {
    if (this.loop === null) return
    const { l, r } = this.loop
    let at = this.at
    this.from = at
    for (let i = 0; i < io.n; i++) {
      io.l[i]! += l[at]!
      io.r[i]! += r[at]!
      if (++at === l.length) at = 0
    }
    this.at = at
  }

  /** Lays what the board made of the last block down where it was read. Wear,
      Hiss and Hold are Spool's own knobs. */
  print(io: StereoBlock, p: Float32Array) {
    if (this.loop === null || !this.printing) return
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
