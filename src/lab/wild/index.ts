import { AMBIENT } from './ambient.ts'
import { COMBINATIONS } from './combinations.ts'
import { NOISE } from './noise.ts'
import { TECHNO } from './techno.ts'

import type { Wild, WildShelf } from './wild.ts'

export const WILD_SHELVES: readonly WildShelf[] = [
  COMBINATIONS,
  AMBIENT,
  NOISE,
  TECHNO,
].filter(shelf => shelf.wilds.length > 0)

export const WILDS: readonly Wild[] = WILD_SHELVES.flatMap(s => s.wilds)
