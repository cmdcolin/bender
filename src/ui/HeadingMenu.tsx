import { useState, type ReactNode } from 'react'

import { engine } from '../engine/engine.ts'
import { isPedal } from '../pedals.ts'
import { bench, putOnBench, setBench, stageKit, takeOffBench } from './bench.ts'
import { isBend } from './bendChain.ts'
import { cardStep } from './cardStep.ts'
import { intoOf } from './controls/jacks.ts'
import { useStoreValue } from './ControlsContext.ts'
import { removable, takeOff } from './fitted.ts'
import styles from './HeadingMenu.module.css'
import { MachineList, UnitList } from './JackCap.tsx'
import { Menu } from './Menu.tsx'
import { menuItem } from './menuItems.ts'
import { MicList } from './MicJacks.tsx'
import { jacksOn } from './micWiring.ts'
import { hasJacks } from './patched.ts'
import { listOf } from './pedalChoices.ts'
import { toggleMic } from './plugMic.ts'
import { usePower } from './power.ts'
import {
  putBack,
  putBackTitle,
  undoRoll,
  useCanUndoRoll,
  useTouchedCount,
} from './rollBack.ts'
import { levelOf, muteOf } from './stageLevels.ts'
import { Tip } from './Tip.tsx'
import { useMute } from './useMute.ts'

import type { ControlKey } from '../controls.ts'
import type { Group } from './controls/index.ts'

export interface HeadingMenuProps {
  group: Group
  seconds: number
  /** Taking the stage off also shuts its panel. */
  onClose: () => void
  /** False where the heading carries the mute itself. */
  muteHere: boolean
  /** Which of the stage's editors the panel can show. */
  editor?: 'roll' | 'grid'
}

type Page = 'front' | 'mic' | 'patch'

// The stage heading's `⋯`: what a stage can be plugged into, shown with or
// taken off.
export function HeadingMenu(props: HeadingMenuProps) {
  const [open, setOpen] = useState(false)
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [page, setPage] = useState<Page>('front')
  const { name } = props.group
  const close = () => setOpen(false)
  return (
    <>
      <button
        ref={setButton}
        className={styles.trigger}
        aria-label={`more for ${name}`}
        aria-expanded={open}
        onClick={() => {
          setPage('front')
          setOpen(o => !o)
        }}
      >
        ⋯
      </button>
      {open && (
        <Menu
          anchor={button}
          toggle={button}
          role="menu"
          label={`more for ${name}`}
          onClose={close}
        >
          {page === 'front' ? (
            <Front {...props} onPage={setPage} onDone={close} />
          ) : (
            <>
              <button
                role="menuitem"
                className={menuItem(false)}
                autoFocus
                onClick={() => setPage('front')}
              >
                ‹ back
              </button>
              {page === 'mic' ? (
                <MicList stage={name} onPick={close} />
              ) : (
                <Patch stage={name} onPick={close} />
              )}
            </>
          )}
        </Menu>
      )}
    </>
  )
}

function Patch({ stage, onPick }: { stage: string; onPick: () => void }) {
  const into = intoOf(stage)
  return into ? (
    <UnitList into={into} onPick={onPick} />
  ) : (
    <MachineList stage={stage} />
  )
}

function Row(props: {
  onClick: () => void
  tip?: string
  checked?: boolean
  children: ReactNode
}) {
  const row = (
    <button
      role={props.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={props.checked}
      className={menuItem(props.checked === true)}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
  return props.tip ? <Tip text={props.tip}>{row}</Tip> : row
}

function Front({
  group,
  seconds,
  onClose,
  muteHere,
  editor,
  onPage,
  onDone,
}: HeadingMenuProps & { onPage: (p: Page) => void; onDone: () => void }) {
  const { name } = group
  const shown = useStoreValue(bench)
  const micOn = useStoreValue(engine.micOn)
  const canUndo = useCanUndoRoll(name)
  const touched = useTouchedCount(group)
  const mute = muteOf(name)
  const unit = isPedal(name) || isBend(name)
  const list = unit ? listOf(name) : null
  const benched = list !== null && shown[list].includes(name)
  const act = (then: () => void) => () => {
    onDone()
    then()
  }
  return (
    <>
      {muteHere &&
        mute &&
        (unit ? (
          <BypassRow stage={name} />
        ) : (
          <MuteRow stage={name} control={mute} />
        ))}
      {jacksOn(name).length > 0 && (
        <Row onClick={() => onPage('mic')}>mic into ▸</Row>
      )}
      {hasJacks(name) && (
        <Row onClick={() => onPage('patch')}>patch into ▸</Row>
      )}
      {editor === 'roll' && (
        <Row
          checked={shown.roll}
          onClick={act(() => setBench({ ...shown, roll: !shown.roll }))}
        >
          show piano roll
        </Row>
      )}
      {editor === 'grid' && (
        <Row checked={shown.grid} onClick={act(() => stageKit(!shown.grid))}>
          show drum pattern
        </Row>
      )}
      {group.editor?.kind === 'mic' && (
        <Row checked={micOn} onClick={act(toggleMic)}>
          open mic
        </Row>
      )}
      {list !== null && (
        <Row
          checked={benched}
          tip={`Puts ${name} on the bench with the instruments, so its controls sit in the main area.`}
          onClick={act(() =>
            cardStep(() =>
              benched ? takeOffBench(list, name) : putOnBench(list, name),
            ),
          )}
        >
          on the bench
        </Row>
      )}
      {canUndo && (
        <Row
          tip={`Puts ${name} back where it stood before its last randomize.`}
          onClick={act(() => undoRoll(name, seconds))}
        >
          undo randomize
        </Row>
      )}
      {touched > 0 && (
        <Row
          tip={putBackTitle(group, touched)}
          onClick={act(() => putBack(group, seconds))}
        >
          {`reset ${touched}`}
        </Row>
      )}
      {removable(name) && (
        <Row
          tip={`Take ${name} off the board and the map. A stage with a level or mix gets it turned off and keeps its other knobs; any other goes back to where it booted. Rolls leave it alone until you add it again.`}
          onClick={act(() => {
            cardStep(() =>
              engine.morphTo(takeOff(group, engine.controls.get()), seconds),
            )
            onClose()
          })}
        >
          take off
        </Row>
      )}
    </>
  )
}

function MuteRow({ stage, control }: { stage: string; control: ControlKey }) {
  const { muted, flip } = useMute(control, levelOf(stage))
  return (
    <Row checked={muted} onClick={flip}>
      mute
    </Row>
  )
}

function BypassRow({ stage }: { stage: string }) {
  const { on, tip, flip } = usePower(stage)
  return (
    <Row checked={!on} tip={tip} onClick={flip}>
      bypass
    </Row>
  )
}
