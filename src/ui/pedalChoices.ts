import { isPedal } from '../pedals.ts'
import { bench, putOnBench } from './bench.ts'
import { switchOn } from './bendChain.ts'
import { useStoreValue } from './ControlsContext.ts'
import { add } from './fitted.ts'
import { switchPedalOn } from './power.ts'
import { layout, unfold } from './quiet.ts'

export const listOf = (stage: string) => (isPedal(stage) ? 'pedals' : 'bends')

// In order of sound: dirt, then echo and space, then pitch and tone.
const BY_SOUND: Record<string, string>[] = [
  {
    Gnash: 'stompbox',
    Clipper: 'distortion',
    Crusher: 'bit crusher',
    Codec: 'lossy codec',
    Radio: 'FM broadcast',
    TV: 'horizontal hold',
    Ember: 'tube amp',
  },
  {
    Wraith: 'tape delay',
    Ricochet: 'delay pedal',
    Boing: 'spring reverb',
    'Rack verb': 'digital reverb',
    Chorale: 'ensemble',
  },
  {
    Octave: 'octave sub and up',
    'Freq shifter': 'frequency shifter',
    'Ring mod': 'ring modulator',
    Comb: 'comb filter',
    'Screech filter': 'resonant filter',
    'Glitch buffer': 'stutter',
  },
]

function bringUpPedal(stage: string) {
  putOnBench('pedals', stage)
  unfold([stage])
  switchPedalOn(stage)
}

function bringUpSocketed(stage: string) {
  switchOn(stage)
  add([stage])
  unfold([stage])
  putOnBench('bends', stage)
}

const bringUpFromMenu = (stage: string) =>
  isPedal(stage) ? bringUpPedal(stage) : bringUpSocketed(stage)

/** The pedals `add` offers, and the way to bring one up. */
export function usePedalChoices() {
  const { pedals, bends } = useStoreValue(bench)
  const { lent } = useStoreValue(layout)
  const choices = BY_SOUND.flatMap(kinds =>
    Object.entries(kinds)
      .filter(
        ([stage]) =>
          !pedals.includes(stage) &&
          !bends.includes(stage) &&
          !lent.includes(stage),
      )
      .map(([stage, kind]) => ({ stage, kind, section: 'pedals' })),
  )
  return { choices, bringUp: bringUpFromMenu }
}
