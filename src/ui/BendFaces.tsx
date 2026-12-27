import { takeOffBench } from './bench.ts'
import { patchedOn, positionOf, stepOf } from './bendChain.ts'
import { cardStep } from './cardStep.ts'
import { BEND_SLOT_KEYS } from './controls/index.ts'
import { useBoardValue, useMeterValue } from './ControlsContext.ts'
import styles from './Pedals.module.css'
import { giveBack } from './quiet.ts'
import { StompFace, type Face } from './StompFace.tsx'
import { Tip } from './Tip.tsx'

const FACE: Record<string, Face> = {
  'Ring mod': {
    colour: '#9a6a1f',
    switch: 'ringShape',
    sliders: ['ringHz', 'ringMix'],
  },
  Crusher: {
    colour: '#566b2a',
    sliders: ['bits', 'srHz', 'crushMix'],
  },
  Clipper: {
    colour: '#8f3045',
    switch: 'distMode',
    sliders: ['driveDb', 'distToneHz', 'distMix'],
  },
  Comb: {
    colour: '#2b6b7a',
    sliders: ['combHz', 'combFb', 'combMix'],
  },
  'Glitch buffer': {
    colour: '#7a3f8f',
    switch: 'glitchPitch',
    sliders: ['glitchProb', 'glitchSliceMs', 'glitchMix'],
  },
  'Screech filter': {
    colour: '#a0522d',
    switch: 'filtMode',
    sliders: ['filtHz', 'filtRes', 'filtMix'],
  },
  'Freq shifter': {
    colour: '#3a5f9a',
    switch: 'shiftDir',
    sliders: ['shiftHz', 'shiftFb', 'shiftMix'],
  },
  Octave: {
    colour: '#6b6b2a',
    switch: 'octDiv',
    sliders: ['octUp', 'octSub', 'octMix'],
  },
  Codec: {
    colour: '#4a5a6b',
    switch: 'codecConceal',
    sliders: ['codecRate', 'codecSmear', 'codecMix'],
  },
  'Rack verb': {
    colour: '#3d4a5e',
    switch: 'rackFreeze',
    sliders: ['rackDecay', 'rackClock', 'rackMix'],
  },
  Radio: {
    colour: '#5a4632',
    switch: 'radioRival',
    sliders: ['radioDist', 'radioDial', 'radioMix'],
  },
  TV: {
    colour: '#3f4f7a',
    switch: 'tvFollow',
    sliders: ['tvLine', 'tvHold', 'tvMix'],
  },
}

// A patched bend runs on its machine's line, where a socket holding it only
// sets its order: the socket passes the master run through and its joint rests.
const patchedReading = (stage: string, at: number, machine: string) => ({
  text: 'jack',
  label: `patched into ${machine}`,
  tip:
    at === 0
      ? `${stage} is patched into ${machine} and runs on that machine alone, so it needs no socket.`
      : `${stage} is patched into ${machine} and runs on that machine alone. Socket ${at} passes the master run straight through and only sets its order among ${machine}’s units; its joint rests.`,
})

function socketReading(stage: string, at: number, step: number, open: boolean) {
  if (at === 0)
    return {
      text: 'off',
      label: 'in no position',
      tip: `${stage} is in no position, so the signal never reaches it.`,
    }
  if (open)
    return {
      text: 'drop',
      label: `position ${at}, dropped`,
      tip: `The joint under ${stage} is open, so it is out of the path until the joint closes.`,
    }
  if (step !== at)
    return {
      text: `now ${step}`,
      label: `position ${at}, running at ${step}`,
      tip: `${stage} is set to position ${at}, and Re-solder has moved it to ${step}.`,
    }
  return {
    text: String(at),
    label: `position ${at}`,
    tip: `${stage} sits in socket ${at} of ${BEND_SLOT_KEYS.length}, so Dry joints can drop it and Re-solder can move it.`,
  }
}

function Position({ stage }: { stage: string }) {
  const at = useBoardValue(c => positionOf(c, stage))
  const [order, mask] = useMeterValue(
    m => `${m.walk.join('')}:${m.dropped}`,
  ).split(':')
  const walk = order!.split('').map(Number)
  const step = useBoardValue(c => stepOf(c, walk, stage))
  const open = step > 0 && (Number(mask) & (1 << (step - 1))) !== 0
  const machine = useBoardValue(c => patchedOn(c, stage))
  const { text, label, tip } = machine
    ? patchedReading(stage, at, machine)
    : socketReading(stage, at, step, open)
  return (
    <Tip text={tip}>
      <span className={styles.badge} role="img" aria-label={label}>
        {text}
      </span>
    </Tip>
  )
}

export function BendFace({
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
          takeOffBench('bends', stage)
        })
      }}
      badge={<Position stage={stage} />}
    />
  )
}
