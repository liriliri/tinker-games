import {
  PIECE_I,
  PIECE_O,
  PIECE_T,
  PIECE_S,
  PIECE_Z,
  PIECE_J,
  PIECE_L,
} from './tetromino'
import seedRandom from 'licia/seedRandom'

const ORDER = [PIECE_I, PIECE_O, PIECE_T, PIECE_S, PIECE_Z, PIECE_J, PIECE_L]

/** 7-bag randomizer: every bag holds each piece exactly once before reshuffling. */
export class BagRandomizer {
  private bag: number[] = []
  private rng: () => number

  constructor(private readonly seed: number) {
    this.rng = seedRandom(seed)
  }

  /** Restarts the sequence so a new round hands out the very same pieces. */
  reset(): void {
    this.rng = seedRandom(this.seed)
    this.bag = []
  }

  next(): number {
    if (this.bag.length === 0) this.refill()
    return this.bag.shift()!
  }

  private refill(): void {
    // licia's shuffle is not seedable, and both players must draw the same pieces.
    const pieces = [...ORDER]
    for (let i = pieces.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1))
      const swap = pieces[i]
      pieces[i] = pieces[j]
      pieces[j] = swap
    }
    this.bag = pieces
  }
}
