import { useEffect } from 'react'

import { MIC } from '../dsp/micJacks.ts'
import { engine } from '../engine/engine.ts'
import { AddMenu } from './AddMenu.tsx'
import { bench, BENCH_MACHINES, INSTRUMENTS } from './bench.ts'
import { useBenchFaces } from './benchFaces.ts'
import { BendKeys, BendKeysSwitch } from './BendKeys.tsx'
import { MixSwitches } from './BendSwitches.tsx'
import { BottleFace } from './BottleFace.tsx'
import { cardStep } from './cardStep.ts'
import { onBoard } from './chain-map.ts'
import { useBoardValue, useStoreValue } from './ControlsContext.ts'
import { DrumKit } from './DrumKit.tsx'
import { EffectShelf } from './EffectShelf.tsx'
import { Faceplate } from './Faceplate.tsx'
import { add, added, shownOn } from './fitted.ts'
import { FmKeys } from './FmKeys.tsx'
import { FourTrack } from './FourTrack.tsx'
import { GateBench, ModPlate } from './GateCables.tsx'
import styles from './Instruments.module.css'
import { Keys } from './Keys.tsx'
import { keepLettersOn } from './letters.ts'
import { MicFace } from './MicFace.tsx'
import { MicMenu } from './MicJacks.tsx'
import { wireOn } from './micWiring.ts'
import { LeadKeys, MonoKeys } from './MonoKeys.tsx'
import { PatchSwitch } from './PatchSwitch.tsx'
import { PcmKeys } from './PcmKeys.tsx'
import { usePedalChoices } from './pedalChoices.ts'
import { PrattleFace } from './PrattleFace.tsx'
import { effectsOut, layout, sounding, unfold, wake } from './quiet.ts'
import { showFace } from './reveal.ts'
import { SheetFace } from './SheetFace.tsx'
import { SourceMeters, SourceMetersSwitch } from './SourceMeters.tsx'
import { levelOf } from './stageLevels.ts'
import { dragging } from './tapeDrop.ts'
import { TapeLoopFace } from './TapeLoopFace.tsx'
import { Tip } from './Tip.tsx'

import type { MorphSeconds } from './morph.ts'
import type { ComponentType } from 'react'

type Machine = ComponentType<{
  seconds?: number
  onClose?: () => void
  onOpen?: (stage: string) => void
}>
type Row = [stage: string, Machine: Machine][]

// The faces this board leaves silent, by name.
function QuietRow({ stages }: { stages: readonly string[] }) {
  if (stages.length === 0) return null
  return (
    <div
      className={styles.quiet}
      role="group"
      aria-label="silent on this board"
    >
      <span className={styles.quietWords}>silent on this board</span>
      {stages.map(stage => (
        <Tip key={stage} text={`Bring ${stage} back and turn it up.`}>
          <button className={styles.quietName} onClick={() => wake(stage)}>
            {stage}
          </button>
        </Tip>
      ))}
    </div>
  )
}

function FourTrackFace({
  seconds,
  onClose,
}: {
  seconds?: number
  onClose?: () => void
}) {
  return (
    <Faceplate stage="Layercake" seconds={seconds} onClose={onClose}>
      <FourTrack />
    </Faceplate>
  )
}

const FACES = {
  Plinky: Keys,
  Clatter: DrumKit,
  Glint: FmKeys,
  Parlor: PcmKeys,
  Growler: MonoKeys,
  Howler: LeadKeys,
  Prattle: PrattleFace,
  Spool: TapeLoopFace,
  Layercake: FourTrackFace,
  Sheet: SheetFace,
  Bottle: BottleFace,
} satisfies Record<(typeof BENCH_MACHINES)[number]['name'], Machine>

const row = (machines: typeof BENCH_MACHINES): Row =>
  machines.map(m => [m.name, FACES[m.name]])

// The keyboards, the kit, and the rest.
const KIT_NAME = 'Clatter'
const KEYBOARDS = row(BENCH_MACHINES.filter(m => 'keybed' in m))
const KIT = row(BENCH_MACHINES.filter(m => m.name === KIT_NAME))
const OTHERS = row(
  BENCH_MACHINES.filter(m => !('keybed' in m) && m.name !== KIT_NAME),
)

const ADDED_LEVEL = 0.6

// The keyboards, the kit, the tape loop and the four-track. A machine shows while its stage is
// on the map: the toy and the kit from the start, the others once their faders
// come up or Add instrument brings them in. The tape loop also shows while the
// open mic goes to the mix or its motor, since its face holds the mic key, and
// while a file is over the app, to take the drop. Every face wears a close cap, and Add instrument
// brings a closed one back. The bench gives a staged kit a shelf above the rest.
//
// A machine that has come up goes on the map for good (`add`): the Level slider
// on its face runs down to zero, and a face that left under the pointer would
// take the slider with it. Taking its stage off the map is what puts it away.
export function Instruments({
  seconds,
  onOpen,
}: {
  seconds: MorphSeconds
  onOpen: (stage: string) => void
}) {
  const { shows, close, bring } = useBenchFaces()
  const risen = useBoardValue(c => {
    const on = onBoard(c)
    return INSTRUMENTS.filter(stage => on.has(stage)).join('|')
  })
  useEffect(() => {
    if (risen) add(risen.split('|'))
  }, [risen])
  const micOn = useStoreValue(engine.micOn)
  const micOnTape = useBoardValue(
    c => wireOn(c, MIC.mix) > 0 || wireOn(c, MIC.tapeMotor) > 0,
  )
  const over = useStoreValue(dragging)
  const tapeHeld = (micOn && micOnTape) || over
  const out = useStoreValue(layout)
  const heard = useBoardValue(c =>
    out.quiet.filter(stage => sounding(c, stage)).join('|'),
  )
  useEffect(() => {
    if (heard) unfold(heard.split('|'))
  }, [heard])
  const onBench = (stage: string) =>
    shows(stage) || (stage === 'Spool' && tapeHeld)
  const face = (stage: string) =>
    onBench(stage) &&
    (!out.quiet.includes(stage) || (stage === 'Spool' && tapeHeld))

  const faces = (machines: Row) =>
    machines
      .filter(([stage]) => face(stage))
      .map(([stage, Machine]) => (
        <Machine
          key={stage}
          seconds={seconds}
          onClose={() => cardStep(() => close(stage))}
          onOpen={onOpen}
        />
      ))

  const keyboards = faces(KEYBOARDS)
  const bedsOut = KEYBOARDS.map(([stage]) => stage)
    .filter(face)
    .join('|')
  useEffect(() => {
    const beds = bedsOut.split('|')
    keepLettersOn(
      BENCH_MACHINES.flatMap(m =>
        'keybed' in m && beds.includes(m.name) ? [m.keybed] : [],
      ),
    )
  }, [bedsOut])
  useStoreValue(added)
  const mic = useBoardValue(c => shownOn(c).has('Mic'))
  const benched = useStoreValue(bench)
  const staged = benched.grid
  const effects = effectsOut(benched, out).length > 0
  const quiet = [
    ...INSTRUMENTS.filter(stage => onBench(stage) && !face(stage)),
    ...[...benched.pedals, ...benched.bends].filter(s => out.quiet.includes(s)),
  ]
  const kit = staged ? [] : faces(KIT)
  const stagedKit = staged ? faces(KIT) : []
  const tapes = faces(OTHERS)

  const bringUp = (stage: string) => {
    bring(stage)
    unfold([stage])
    const level = levelOf(stage)
    if (level && engine.controls.get()[level] === 0) {
      engine.armStep()
      engine.set(level, ADDED_LEVEL)
    }
  }

  const pedalMenu = usePedalChoices()
  const instrumentChoices = BENCH_MACHINES.filter(m => !onBench(m.name)).map(
    m => ({ stage: m.name, kind: m.kind, section: 'instruments' }),
  )

  return (
    <>
      <div className={styles.bar}>
        <AddMenu
          className={styles.add}
          text="add"
          choices={[...instrumentChoices, ...pedalMenu.choices]}
          onPick={stage => {
            cardStep(() =>
              instrumentChoices.some(c => c.stage === stage)
                ? bringUp(stage)
                : pedalMenu.bringUp(stage),
            )
            showFace(stage)
          }}
        />
        <MicMenu className={styles.add} />
        <BendKeysSwitch />
        <SourceMetersSwitch />
        <PatchSwitch />
      </div>
      <MixSwitches />
      <QuietRow stages={quiet} />
      <SourceMeters />
      <BendKeys morphSeconds={seconds} />
      <GateBench>
        {stagedKit.length > 0 && (
          <div className={styles.stage}>{stagedKit}</div>
        )}
        {(keyboards.length > 0 || mic || kit.length > 0 || effects) && (
          <div className={styles.shelf}>
            {(keyboards.length > 0 || mic) && (
              <div className={styles.lane}>
                {keyboards.length > 0 && <ModPlate />}
                {keyboards}
                {mic && <MicFace seconds={seconds} onOpen={onOpen} />}
              </div>
            )}
            {(kit.length > 0 || effects) && (
              <EffectShelf
                className={styles.rack}
                before={kit}
                seconds={seconds}
                onOpen={onOpen}
              />
            )}
          </div>
        )}
        {tapes.length > 0 && <div className={styles.shelf}>{tapes}</div>}
      </GateBench>
    </>
  )
}
