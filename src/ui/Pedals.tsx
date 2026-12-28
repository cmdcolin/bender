import { takeOffBench } from './bench.ts'
import { cardStep } from './cardStep.ts'
import { giveBack } from './quiet.ts'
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
