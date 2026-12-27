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
export class Film {
  private loop: FilmLoop | null = null
  private at = 0

  /** Puts a loop on, or takes the last one off with null, and hands the last
      one back. The new loop carries on from the place the last had reached, so
      a page can change the picture while it plays. */
  thread(loop: FilmLoop | null) {
    const last = this.loop
    this.loop = loop === null || loop.l.length === 0 ? null : loop
    this.at = this.loop === null ? 0 : this.at % this.loop.l.length
    return last
  }

  process(io: StereoBlock) {
    if (this.loop === null) return
    const { l, r } = this.loop
    let at = this.at
    for (let i = 0; i < io.n; i++) {
      io.l[i]! += l[at]!
      io.r[i]! += r[at]!
      if (++at === l.length) at = 0
    }
    this.at = at
  }
}
