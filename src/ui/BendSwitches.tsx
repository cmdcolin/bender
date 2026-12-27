import { useState } from 'react'

import { engine } from '../engine/engine.ts'
import { MACHINES } from '../machines.ts'
import styles from './BendSwitches.module.css'
import {
  allOff,
  anyOn,
  flip,
  isOn,
  MIX_STAGES,
  pressSwitches,
  switchesFor,
  throwThree,
  type BendSwitch,
} from './bendSwitches.ts'
import { useBoardValue } from './ControlsContext.ts'
import { ShuffleMark } from './ShuffleMark.tsx'
import { Tip } from './Tip.tsx'

import type { Controls } from '../controls.ts'

/** The machines making a sound now, off the meters. */
const heardNow = () => {
  const lit = engine.sounding.get()
  return MACHINES.flatMap((m, i) => (lit & (1 << i) ? [m.name] : []))
}

function Switch({ bend, onPress }: { bend: BendSwitch; onPress: () => void }) {
  const on = useBoardValue(c => isOn(bend, c))
  return (
    <Tip text={`${bend.blurb}. Press again to take it off.`}>
      <button
        className={on ? styles.switchOn : styles.switch}
        aria-pressed={on}
        onClick={() => {
          onPress()
          pressSwitches(c => flip(c, bend))
        }}
      >
        {bend.name}
      </button>
    </Tip>
  )
}

// One that is on shows whatever it reaches, so there is a way to take it off.
const shows = (s: BendSwitch, c: Controls) =>
  !s.reaches || s.reaches(c) || isOn(s, c)

function Row({ label, stages }: { label: string; stages: readonly string[] }) {
  const [open, setOpen] = useState(false)
  // Pressed ones stay out once they are off, until the row folds, so the button
  // under the pointer is there to press again.
  const [pressed, setPressed] = useState<ReadonlySet<string>>(new Set())
  const { all, front } = switchesFor(stages)
  // By index, so the row redraws only when what it shows changes.
  const shown = useBoardValue(c =>
    all
      .flatMap((s, i) =>
        shows(s, c) && (open || i < front || pressed.has(s.id) || isOn(s, c))
          ? [i]
          : [],
      )
      .join(','),
  )
  const reached = useBoardValue(c => all.filter(s => shows(s, c)).length)
  if (reached === 0) return null
  const list = shown.split(',').map(i => all[Number(i)]!)
  return (
    <>
      <span className={styles.label}>{label}</span>
      {list.map(s => (
        <Switch
          key={s.id}
          bend={s}
          onPress={() => setPressed(p => new Set(p).add(s.id))}
        />
      ))}
      {(open || list.length < reached) && (
        <button
          className={styles.more}
          aria-expanded={open}
          onClick={() => {
            setPressed(new Set())
            setOpen(o => !o)
          }}
        >
          {open ? 'fewer' : `${reached - list.length} more`}
        </button>
      )}
    </>
  )
}

/** One machine's bends, as switches on its case. */
export function BendSwitches({ stage }: { stage: string }) {
  return (
    <div
      className={styles.row}
      role="group"
      aria-label={`${stage.toLowerCase()} bends`}
    >
      <Row label="bends" stages={[stage]} />
    </div>
  )
}

/** The bends over the whole mix, with the two verbs for every switch on the
    bench. Both verbs are always drawn, so no press moves the row. */
export function MixSwitches() {
  const any = useBoardValue(anyOn)
  return (
    <div className={styles.row} role="group" aria-label="whole mix bends">
      <Tip text="Every bend switch off, then three at random across the machines you can hear now and the whole mix. Press again for another three.">
        <button
          className={styles.verb}
          onClick={() =>
            pressSwitches(c => throwThree(c, heardNow(), Math.random))
          }
        >
          <ShuffleMark />
          throw three
        </button>
      </Tip>
      <Tip text="Take every bend switch off, and leave the rest of the board as it is.">
        <button
          className={any ? styles.off : styles.verb}
          disabled={!any}
          onClick={() => pressSwitches(allOff)}
        >
          all off
        </button>
      </Tip>
      <Row label="whole mix" stages={MIX_STAGES} />
    </div>
  )
}
