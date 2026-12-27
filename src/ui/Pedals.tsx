import { isPedal } from '../pedals.ts'
import { bench, putOnBench, takeOffBench } from './bench.ts'
import { switchOn } from './bendChain.ts'
import { cardStep } from './cardStep.ts'
import { useStoreValue } from './ControlsContext.ts'
import { add } from './fitted.ts'
import { switchPedalOn } from './power.ts'
import { giveBack, layout, unfold } from './quiet.ts'
import { StompFace, type Face } from './StompFace.tsx'

const FACE: Record<string, Face> = {
  Gnash: {
    colour: '#2f7040',
    switch: 'stompCircuit',
    sliders: ['stompDrive', 'stompTone', 'stompMix'],
  },
  Wraith: {
    colour: '#75592c',
    switch: 'dlySync',
    sliders: ['delayMs', 'dlyFb', 'dlyMix'],
  },
  Ricochet: {
    colour: '#2f5c8f',
    sliders: ['echoMs', 'echoFb', 'echoLevel'],
  },
  Boing: {
    colour: '#24706f',
    sliders: ['revDecayS', 'revToneHz', 'revMix'],
  },
  Chorale: {
    colour: '#62408a',
    sliders: ['ensRate', 'ensDepth', 'ensMix'],
  },
  Ember: {
    colour: '#8a2c2c',
    switch: 'ampVoice',
    sliders: ['ampGain', 'ampMaster', 'ampMix'],
  },
}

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

export function PedalFace({
  stage,
  seconds,
  onOpen,
}: {
  stage: string
  seconds: number
  onOpen: (stage: string) => void
}) {
  return (
    <StompFace
      stage={stage}
      face={FACE[stage]!}
      seconds={seconds}
      onOpen={onOpen}
      onClose={() => {
        cardStep(() => {
          giveBack(stage)
          takeOffBench('pedals', stage)
        })
      }}
    />
  )
}
