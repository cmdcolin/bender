import { useEffect, useRef, useState } from 'react'

import { engine } from '../engine/engine.ts'
import { groupFor, sliderFor } from '../ui/controls/index.ts'
import { useBoardValue, useStoreValue } from '../ui/ControlsContext.ts'
import { isTyping, pressesSpace } from '../ui/isTyping.ts'
import { keymap, noteKeys, throwKeys } from '../ui/keymap.ts'
import { read, write } from '../ui/persist.ts'
import { Scope } from '../ui/Scope.tsx'
import { OpenGroup } from '../ui/Section.tsx'
import { formatValue } from '../ui/slider-scale.ts'
import { useThrowKeys } from '../ui/throwKeys.ts'
import { THROWS } from '../ui/throws.ts'
import { Tip } from '../ui/Tip.tsx'
import { ToggleButtonGroup } from '../ui/ToggleButtonGroup.tsx'
import { viewOf } from '../ui/view.ts'
import { carried, toggleCarried } from './carried.ts'
import {
  isWild,
  nameOf,
  othersOf,
  padPatch,
  padsOf,
  stagesOf,
  wildById,
  type Entry,
} from './entries.ts'
import {
  EXPERIMENTS,
  KEYED,
  SHELVES,
  groupOf,
  isOn,
  presetsFor,
  type Experiment,
} from './experiments.ts'
import { Moves, PutBack } from './KeptBoard.tsx'
import styles from './lab.module.css'
import {
  WITHOUT,
  allOff,
  entryFromHash,
  experimentHash,
  hearStage,
  holdWithout,
  labHash,
  leaving,
  letGoWithout,
  mirrorBoard,
  note as noteStore,
  openEntry,
  play,
  settle,
  settleHash,
  startOver,
  startOverMoves,
  stepFrom,
  switchStage,
  toggleStage,
  wildUp,
} from './open.ts'
import { loopAt, loopStates } from './padLoops.ts'
import { PageStrip } from './PageStrip.tsx'
import { sticksOf } from './sticks.ts'
import { nearer, nearSide } from './turn.ts'
import { WILD_SHELVES } from './wild/index.ts'
import { XYPad } from './XYPad.tsx'

import type { Axis, Wild } from './wild/wild.ts'

const PANEL_KEY = 'bender.lab.panel'
const PRESETS_SHOWN = 8
const PRESET_MORPH_S = 0.3

// The board goes along, so the address never stands without it.
const go = (e: Entry) => {
  location.hash = labHash(e.id)
}

// A button held rather than clicked: down presses, and up, a lost pointer or a
// key let go all release.
function holdProps(press: () => void, release: () => void) {
  return {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      press()
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onKeyDown: (e: React.KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press()
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') release()
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
}

function Throws({ experiment }: { experiment: Entry }) {
  const held = useStoreValue(engine.held)
  const letters = throwKeys(useStoreValue(keymap))
  return (
    <div className={styles.throws}>
      {experiment.throws.map(name => {
        const i = THROWS.findIndex(x => x.name === name)
        const t = THROWS[i]
        if (!t) return null
        return (
          <Tip key={t.name} text={`${t.blurb}, while held.`}>
            <button
              type="button"
              className={held.has(t.name) ? styles.throwHeld : styles.throw}
              aria-pressed={held.has(t.name)}
              aria-keyshortcuts={letters[i]}
              {...holdProps(
                () => engine.holdThrow(t.name, t.push(engine.controls.get())),
                () => engine.letGoThrow(t.name),
              )}
            >
              <kbd className={styles.letter}>{letters[i]}</kbd>
              <span>{t.name}</span>
            </button>
          </Tip>
        )
      })}
      <Tip
        text={
          isWild(experiment)
            ? 'The players with every effect out, while held.'
            : `The board with ${experiment.group} out, while held.`
        }
      >
        <button
          type="button"
          className={held.has(WITHOUT) ? styles.throwHeld : styles.throw}
          aria-pressed={held.has(WITHOUT)}
          {...holdProps(() => holdWithout(experiment), letGoWithout)}
        >
          <span className={styles.letter} />
          <span>without</span>
        </button>
      </Tip>
    </div>
  )
}

function Presets({ experiment }: { experiment: Experiment }) {
  const presets = presetsFor(experiment)
  const [all, setAll] = useState(false)
  const standing = useBoardValue(
    c => presets.find(p => p.stands(c))?.name ?? '',
  )
  if (presets.length === 0) return null
  // A list only a couple longer than the cut shows whole: a button that
  // reveals one more chip costs as much room as the chip.
  const folds = presets.length > PRESETS_SHOWN + 2
  const shown = all || !folds ? presets : presets.slice(0, PRESETS_SHOWN)
  return (
    <div className={styles.presets} role="group" aria-label="Presets">
      {shown.map(p => (
        <button
          key={p.name}
          type="button"
          className={standing === p.name ? styles.presetOn : styles.preset}
          aria-pressed={standing === p.name}
          title={p.blurb}
          onClick={() => {
            settle(experiment)
            engine.armStep()
            engine.morphTo(p.apply(engine.controls.get()), PRESET_MORPH_S)
          }}
        >
          {p.name}
        </button>
      ))}
      {folds && (
        <button
          type="button"
          className={styles.more}
          aria-expanded={all}
          onClick={() => setAll(a => !a)}
        >
          {all ? 'fewer' : `${presets.length - PRESETS_SHOWN} more`}
        </button>
      )}
    </div>
  )
}

// The pad lies over the scope, so what a hand does to the sound shows under it.
function Pad({ experiment }: { experiment: Entry }) {
  const fault = useStoreValue(engine.fault)
  const song = useStoreValue(engine.songPlaying)
  const drums = useStoreValue(engine.drumsPlaying)
  const running = song || drums
  return (
    <div className={styles.stage}>
      <Scope className={styles.scope} />
      <XYPad
        key={experiment.id}
        experiment={experiment}
        onPress={() => {
          if (!running) play()
        }}
      />
      {fault !== '' ? (
        <p className={styles.notice} role="alert">
          {fault}
        </p>
      ) : (
        !running && <p className={styles.hint}>Press the pad to play</p>
      )}
    </div>
  )
}

// A stage's small pads, side by side under the one scope. Each keeps its job
// and its own move, so one can play round while a hand is on another.
function Sticks({ stage }: { stage: Experiment }) {
  const fault = useStoreValue(engine.fault)
  return (
    <div className={styles.sticks}>
      <div className={styles.scopeStrip}>
        <Scope className={styles.scope} />
        {fault !== '' && (
          <p className={styles.notice} role="alert">
            {fault}
          </p>
        )}
      </div>
      {padsOf(stage).map(p => {
        const { words } = p
        return (
          words && (
            <XYPad
              key={p.id}
              experiment={p}
              among={{ stage, words }}
              onPress={() => hearStage(stage, p)}
            />
          )
        )
      })}
    </div>
  )
}

const LISTS = ['combinations', 'stages'] as const
const LEDES = {
  combinations: 'Each is a board of its own. Yours is kept.',
  stages: 'On the board as it stands. A letter switches one; shift opens it.',
}

function StageSwitch({ experiment }: { experiment: Experiment }) {
  const out = useStoreValue(leaving).has(experiment.id)
  const on = useBoardValue(c => isOn(experiment, c)) && !out
  if (experiment.bed) return null
  return (
    <ToggleButtonGroup
      label={experiment.group}
      options={['on', 'off']}
      value={on ? 'on' : 'off'}
      lit="on"
      large
      onChange={v => switchStage(experiment, v === 'on')}
    />
  )
}

function StartOver({ experiment }: { experiment: Entry }) {
  const moves = useBoardValue(c => startOverMoves(experiment, c))
  // Shown only once there is something to undo, and last in its row, so the
  // row does not shift under a hand reaching for anything else.
  if (!moves) return null
  return (
    <button
      type="button"
      className={styles.verb}
      title={
        isWild(experiment)
          ? `Put the board back to how ${experiment.name} starts`
          : `Put every ${experiment.group} knob back where it started`
      }
      onClick={() => startOver(experiment)}
    >
      Start over
    </button>
  )
}

// Takes the stage along to every combination, set the way it is here.
function Carry({ stage, joined }: { stage: Experiment; joined?: boolean }) {
  const on = useStoreValue(carried).has(stage.id)
  return (
    <button
      type="button"
      className={
        joined
          ? on
            ? styles.carryOn
            : styles.carry
          : on
            ? styles.verbOn
            : styles.verb
      }
      aria-pressed={on}
      aria-label={`Carry ${stage.group}`}
      title={
        on
          ? `Leave ${stage.group} to each combination again`
          : `Take ${stage.group} along to every combination, set the way it is now`
      }
      onClick={() => toggleCarried(stage)}
    >
      {on ? 'carried' : 'carry'}
    </button>
  )
}

// A stage of the combination: the name switches it, the arrow opens its own pad.
function StageChip({ stage }: { stage: Experiment }) {
  const out = useStoreValue(leaving).has(stage.id)
  const on = useBoardValue(c => isOn(stage, c)) && !out
  const open = (className: string | undefined, text: string) => (
    <a
      className={className}
      href={experimentHash(stage.id)}
      aria-label={`Open ${stage.group}`}
      title={stage.blurb}
      onClick={ev => {
        ev.preventDefault()
        go(stage)
      }}
    >
      {text}
    </a>
  )
  // The beat and the tune are what the rest plays over, and have no switch.
  if (stage.bed)
    return (
      <span className={styles.chip}>
        {open(styles.stageOff, stage.group)}
        <Carry stage={stage} joined />
      </span>
    )
  return (
    <span className={styles.chip}>
      <button
        type="button"
        className={on ? styles.stageOn : styles.stageOff}
        aria-pressed={on}
        title={on ? `Take ${stage.group} out` : `Bring ${stage.group} back in`}
        onClick={() => toggleStage(stage)}
      >
        {stage.group}
      </button>
      {open(styles.stageOpen, '›')}
      <Carry stage={stage} joined />
    </span>
  )
}

function Moved({ wild, axis, at }: { wild: Wild; axis: Axis; at: 0 | 1 }) {
  const moved = useStoreValue(loopAt).get(wild.id)
  const live = moved && padPatch(wild, moved)
  const values = useBoardValue(c =>
    axis.moves
      .map(([key]) => formatValue(sliderFor(key), live?.[key] ?? c[key]))
      .join('\n'),
  ).split('\n')
  return (
    <table className={styles.moved}>
      <caption>
        {at === 0 ? 'Across' : 'Up'}: {axis.name}
      </caption>
      <tbody>
        {axis.moves.map(([key, from, to], i) => {
          const def = sliderFor(key)
          return (
            <tr key={key}>
              <th scope="row">
                {groupFor(key)} · {def.label}
              </th>
              <td>
                {formatValue(def, from)} → {formatValue(def, to)}
              </td>
              <td className={styles.now}>{values[i]}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function PlayView() {
  const [experiment, setExperiment] = useState(() =>
    entryFromHash(location.hash),
  )
  const [menu, setMenu] = useState(false)
  const [panelOpen, setPanelOpen] = useState(() => read(PANEL_KEY) === 'open')
  const main = useRef<HTMLElement>(null)
  const [list, setList] = useState<(typeof LISTS)[number]>(
    isWild(experiment) ? 'combinations' : 'stages',
  )
  const onIds = useBoardValue(c =>
    EXPERIMENTS.filter(e => !e.bed && isOn(e, c))
      .map(e => e.id)
      .join(' '),
  )
  const out = useStoreValue(leaving)
  const on = new Set(onIds.split(' ').filter(id => id !== '' && !out.has(id)))
  const note = useStoreValue(noteStore)
  const up = useStoreValue(wildUp)
  const wild = isWild(experiment) ? experiment : undefined
  const stage = isWild(experiment) ? undefined : experiment
  const from = stage && wildById(up?.id)
  const moves = useStoreValue(loopStates)
  const letters = noteKeys(useStoreValue(keymap))

  useThrowKeys()

  useEffect(() => {
    document.title = `${nameOf(experiment)} — bender`
    return () => {
      document.title = 'bender'
    }
  }, [experiment])

  useEffect(mirrorBoard, [])

  useEffect(() => {
    const onHash = () => {
      // An address with no pad in it is the bench's, which App follows.
      if (viewOf(location.hash) !== 'play') return
      const next = settleHash()
      openEntry(next)
      // A page still turning is on screen once it is the nearer one.
      setExperiment(isWild(next) ? (nearSide()?.e ?? next) : next)
      setList(isWild(next) ? 'combinations' : 'stages')
      setMenu(false)
      const el = main.current
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      if (e.key === ' ' && !e.repeat && !pressesSpace(e.target)) {
        e.preventDefault()
        play()
      } else if (e.key === '[' || e.key === ']') {
        go(stepFrom(entryFromHash(location.hash), e.key === ']' ? 1 : -1))
      } else {
        // A letter switches its stage; with shift it opens it instead.
        const keyed = KEYED[noteKeys(keymap.get()).indexOf(e.key.toLowerCase())]
        if (!keyed || e.repeat) return
        e.preventDefault()
        if (e.shiftKey) go(keyed)
        else toggleStage(keyed)
      }
    }
    // A stage opened while its page turns stays on screen.
    const offNearer = nearer.subscribe(() => {
      const to = nearer.get()
      if (to)
        setExperiment(cur => (isWild(cur) || cur === to.from ? to.e : cur))
    })
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => {
      offNearer()
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const small = stage !== undefined && sticksOf(stage.id).length > 0
  // It comes and goes with a touch, so where the pads are small and set by
  // their own height it stands under them, and never moves one under a hand.
  const status = (
    <div className={styles.status}>
      {stage && on.size > 0 && (
        <span className={styles.count}>
          {on.size === 1 ? '1 stage on' : `${on.size} stages on`}
          <button type="button" className={styles.verb} onClick={allOff}>
            All off
          </button>
        </span>
      )}
      <Moves />
      <span className={styles.note} role="status">
        {note}
      </span>
    </div>
  )

  return (
    <div className={styles.lab}>
      <nav className={styles.sidebar} aria-label="Pads">
        <div className={styles.picker}>
          <button
            type="button"
            className={styles.step}
            aria-label="Previous experiment"
            onClick={() => go(stepFrom(experiment, -1))}
          >
            ‹
          </button>
          <button
            type="button"
            className={styles.pick}
            aria-expanded={menu}
            aria-controls="lab-experiments"
            onClick={() => setMenu(m => !m)}
          >
            {wild ? 'combinations' : 'stages'} ▾
          </button>
          <button
            type="button"
            className={styles.step}
            aria-label="Next experiment"
            onClick={() => go(stepFrom(experiment, 1))}
          >
            ›
          </button>
        </div>
        <div id="lab-experiments" className={styles.shelves} data-open={menu}>
          <ToggleButtonGroup
            label="What the list shows"
            options={LISTS}
            value={list}
            full
            large
            onChange={setList}
          />
          <p className={styles.lede}>{LEDES[list]}</p>
          {(list === 'combinations'
            ? WILD_SHELVES.map(({ name, wilds }) => ({
                name,
                entries: wilds as readonly Entry[],
              }))
            : SHELVES.map(name => ({
                name,
                entries: EXPERIMENTS.filter(
                  e => e.shelf === name,
                ) as readonly Entry[],
              }))
          ).map(shelf => (
            <div key={shelf.name}>
              <h2 className={styles.shelfTitle}>{shelf.name}</h2>
              <ul className={styles.list}>
                {shelf.entries.map(e => (
                  <li key={e.id}>
                    <a
                      href={experimentHash(e.id)}
                      aria-current={e.id === experiment.id ? 'page' : undefined}
                      onClick={ev => {
                        ev.preventDefault()
                        setMenu(false)
                        go(e)
                      }}
                    >
                      <span className={styles.name}>
                        {nameOf(e)}
                        {(on.has(e.id) || up?.id === e.id) && (
                          <span className={styles.dot} aria-label="on" />
                        )}
                        {(isWild(e) ? [e] : padsOf(e)).some(
                          p => moves.get(p.id) === 'playing',
                        ) && (
                          <span
                            className={styles.moving}
                            aria-label="move playing"
                          />
                        )}
                        {!isWild(e) && KEYED.includes(e) && (
                          <kbd className={styles.hotkey}>
                            {letters[KEYED.indexOf(e)]}
                          </kbd>
                        )}
                      </span>
                      {!isWild(e) && (
                        <span className={styles.kind}>{e.kind}</span>
                      )}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      <section
        ref={main}
        id="experiment"
        className={styles.main}
        aria-label="Pad"
        tabIndex={-1}
      >
        <PageStrip shown={experiment} onOpen={go} />
        <header className={styles.head}>
          <div className={styles.titles}>
            <p className={styles.blurb}>{experiment.blurb}</p>
            {from && (
              <p className={styles.from}>
                On the board of{' '}
                <a
                  href={experimentHash(from.id)}
                  onClick={ev => {
                    ev.preventDefault()
                    go(from)
                  }}
                >
                  {from.name}
                </a>
              </p>
            )}
          </div>
          <div className={styles.verbs}>
            {stage && <StageSwitch key={stage.id} experiment={stage} />}
            {stage && <Carry stage={stage} />}
            <PutBack />
            <StartOver experiment={experiment} />
          </div>
        </header>
        {wild && (
          <div className={styles.uses} role="group" aria-label="Stages it runs">
            {stagesOf(wild).map(e => (
              <StageChip key={e.id} stage={e} />
            ))}
            {othersOf(wild).map(name => (
              <span key={name} className={styles.other}>
                {name}
              </span>
            ))}
          </div>
        )}
        {!small && status}
        {stage && small ? (
          <Sticks stage={stage} />
        ) : (
          <Pad experiment={experiment} />
        )}
        <Throws experiment={experiment} />
        {stage && <Presets key={stage.id} experiment={stage} />}
        {small && status}
        <details
          className={styles.panel}
          open={panelOpen}
          onToggle={e => {
            const open = e.currentTarget.open
            setPanelOpen(open)
            write(PANEL_KEY, open ? 'open' : 'closed')
          }}
        >
          <summary>
            {stage ? `Every ${stage.group} control` : 'What the pad moves'}
          </summary>
          {panelOpen && wild && (
            <div className={styles.moves}>
              <Moved wild={wild} axis={wild.across} at={0} />
              <Moved wild={wild} axis={wild.up} at={1} />
            </div>
          )}
          {panelOpen && stage && (
            <OpenGroup
              key={stage.id}
              group={groupOf(stage)}
              onClose={() => {}}
              seconds={1}
              stacked
            />
          )}
        </details>
      </section>
    </div>
  )
}
