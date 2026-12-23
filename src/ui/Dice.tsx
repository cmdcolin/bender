import { useCallback, useState } from 'react'

import { engine } from '../engine/engine.ts'
import styles from './Dice.module.css'
import { confine } from './fitted.ts'
import { Menu } from './Menu.tsx'
import { menuItem } from './menuItems.ts'
import {
  huntCandidates,
  randomLook,
  SCENARIOS,
  tailCandidates,
} from './presets/index.ts'
import { Tip } from './Tip.tsx'

import type { Controls } from '../controls.ts'
import type { MorphSeconds } from './morph.ts'

// The plain roll and the edge hunt change only the stages on the map. A named
// roll's blurb names the stages it brings, and those join the map.
const confined = (roll: (c: Controls, rand: () => number) => Controls) => {
  const current = engine.controls.get()
  return confine(roll(current, Math.random), current, Math.random)
}

const confinedAll = (roll: (c: Controls, rand: () => number) => Controls[]) => {
  const current = engine.controls.get()
  return roll(current, Math.random).map(b => confine(b, current, Math.random))
}

const land = (target: Controls, seconds: MorphSeconds) => {
  engine.morphTo(target, seconds)
  engine.playIfStopped(target)
}

// Every way the panel has of handing you a board you did not ask for, behind
// one button.
//
// They used to be a row of eight, and seven of the eight opened with the word
// "random" — one verb spelled out eight times, over two lines, above a signal
// path that wanted the height. Worse than the height: the row read as eight
// things to understand before you were allowed to press one, when the honest
// summary is that any of them hands you a board and the difference is only what
// it leans on.
//
// So: press it and get a board. The caret is where the leaning is chosen, and
// choosing rolls at once rather than arming something to press afterwards — the
// menu is a way of rolling, not a settings screen. What you chose stays on the
// face, so going again on a flavour you like is the same one press it was when
// each had its own button, which is the part a bare <select> would have taken
// away.
interface Roll {
  name: string
  label: string
  blurb: string
  /** a hunt is not a roll and does not return a board; it goes and finds one */
  run: (seconds: MorphSeconds, onLanded: (ok: boolean) => void) => void
}

const BLIND: Roll = {
  name: 'blind',
  label: 'random',
  blurb:
    'A random preset, nudged off itself, on the stages already on the board. Stages off the board stay off, and your song, pattern and levels stay put.',
  run: seconds => land(confined(randomLook), seconds),
}

const HUNT: Roll = {
  name: 'hunt',
  label: 'hunt an edge',
  blurb:
    'Rolls six boards, plays each one, and keeps whichever came nearest running away — judged off the limiter, which is the only thing that can tell an edge from a board that is merely loud. A dialog says where it has got to, and is where you call it off.',
  run: (_seconds, onLanded) => {
    onLanded(false)
    void engine
      .hunt(confinedAll(huntCandidates))
      .then(best => onLanded(best !== null))
  },
}

const HUNT_TAIL: Roll = {
  name: 'hunt tail',
  label: 'hunt a tail',
  blurb:
    'Plays six dub boards and keeps the one that rings on most between the kit’s hits. Run the drums first.',
  run: (_seconds, onLanded) => {
    onLanded(false)
    void engine
      .hunt(tailCandidates(engine.controls.get(), Math.random), 1600, 'tail')
      .then(best => onLanded(best !== null))
  },
}

const ROLLS: Roll[] = [
  BLIND,
  ...SCENARIOS.map(s => ({
    name: s.name,
    label: s.label,
    blurb: s.blurb,
    run: (seconds: MorphSeconds) =>
      land(s.roll(engine.controls.get(), Math.random), seconds),
  })),
  HUNT,
  HUNT_TAIL,
]

export function Dice(props: {
  seconds: MorphSeconds
  onLanded: (ok: boolean) => void
}) {
  const [held, setHeld] = useState<Roll>(BLIND)
  const [open, setOpen] = useState(false)
  // Held in state rather than a ref: the menu takes the element it hangs off as
  // a prop, and a ref read while rendering is whatever it was last commit — on
  // the render that opens the menu that is null, and a menu with no anchor is a
  // menu in the top left corner of the window.
  const [split, setSplit] = useState<HTMLSpanElement | null>(null)
  // The caret as well as the box it hangs off: the menu places itself against
  // the whole control and ignores presses on the one button that closes it.
  const [caret, setCaret] = useState<HTMLButtonElement | null>(null)
  const { seconds, onLanded } = props

  const roll = useCallback(
    (r: Roll) => {
      setHeld(r)
      r.run(seconds, onLanded)
    },
    [seconds, onLanded],
  )

  const close = useCallback(() => setOpen(false), [])

  return (
    <span className={styles.split} ref={setSplit}>
      <Tip text={held.blurb}>
        <button className={styles.face} onClick={() => roll(held)}>
          {held.label}
        </button>
      </Tip>
      <Tip text="The other ways the board has of rolling you one. Picking one rolls it, and it stays on the button, so going again is one press.">
        <button
          ref={setCaret}
          className={open ? styles.caretOn : styles.caret}
          aria-label="pick a kind of roll"
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          ▾
        </button>
      </Tip>
      {open && (
        <Menu anchor={split} toggle={caret} role="menu" onClose={close}>
          {ROLLS.map(r => (
            <Tip key={r.name} text={r.blurb}>
              <button
                role="menuitem"
                className={menuItem(r === held)}
                onClick={() => {
                  close()
                  roll(r)
                }}
              >
                {r.label}
              </button>
            </Tip>
          ))}
        </Menu>
      )}
    </span>
  )
}
