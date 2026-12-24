import { AMBIENT } from './ambient.ts'
import { COMBINATIONS } from './combinations.ts'
import { DRONE } from './drone.ts'
import { DUB } from './dub.ts'
import { NOISE } from './noise.ts'
import { TECHNO } from './techno.ts'
import { WORN_TAPE } from './worntape.ts'

import type { Wild, WildShelf } from './wild.ts'

export const WILD_SHELVES: readonly WildShelf[] = [
  COMBINATIONS,
  AMBIENT,
  WORN_TAPE,
  DRONE,
  DUB,
  NOISE,
  TECHNO,
].filter(shelf => shelf.wilds.length > 0)

export const WILDS: readonly Wild[] = WILD_SHELVES.flatMap(s => s.wilds)
