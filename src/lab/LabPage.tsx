import { useEffect, useRef, useState } from 'react'

import { engine } from '../engine/engine.ts'
import { appUrl } from '../site/paths.ts'
import { groupFor, sliderFor } from '../ui/controls/index.ts'
import { useBoardValue, useStoreValue } from '../ui/ControlsContext.ts'
import { isTyping, pressesSpace } from '../ui/isTyping.ts'
import { keymap, noteKeys, throwKeys } from '../ui/keymap.ts'
import { read, write } from '../ui/persist.ts'
import { Scope } from '../ui/Scope.tsx'
import { OpenGroup } from '../ui/Section.tsx'
import { boardHash } from '../ui/share.ts'
import { formatValue } from '../ui/slider-scale.ts'
import { useThrowKeys } from '../ui/throwKeys.ts'
import { THROWS } from '../ui/throws.ts'
import { Tip } from '../ui/Tip.tsx'
import { ToggleButtonGroup } from '../ui/ToggleButtonGroup.tsx'
import {
  isWild,
  nameOf,
  othersOf,
  padPatch,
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
import styles from './lab.module.css'
import {
  WITHOUT,
  allOff,
  entryFromHash,
  experimentHash,
  holdWithout,
  keptIsPlain,
  labHash,
  leaving,
  letGoWithout,
  mirrorBoard,
  note as noteStore,
  openEntry,
  play,
  putBack,
  settle,
  settleHash,
  startOver,
  startOverMoves,
  stepFrom,
  switchStage,
  toggleStage,
  wildUp,
} from './open.ts'
import { loopAt, loopStates, stopAllLoops } from './padLoops.ts'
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

function Screen({ running }: { running: boolean }) {
  const fault = useStoreValue(engine.fault)
  return (
    <div className={styles.screen}>
      <Scope className={styles.scope} />
      {fault !== '' ? (
        <p className={styles.notice} role="alert">
          {fault}
        </p>
      ) : (
        !running && (
          <div className={styles.cover}>
            <button type="button" className={styles.bigPlay} onClick={play}>
              ▶ Play
            </button>
          </div>
        )
      )}
    </div>
  )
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

// The one way back from a combination's board, on every page while it is up.
function PutBack() {
  const up = useStoreValue(wildUp)
  if (!up) return null
  const plain = keptIsPlain(up)
  return (
    <button
      type="button"
      className={styles.verb}
      title={
        plain
          ? 'The board the lab starts on'
          : `The board and the moves you had before you opened ${wildById(up.id)?.name}`
      }
      onClick={putBack}
    >
      {plain ? 'Back to the plain board' : 'Put my board back'}
    </button>
  )
}

function StageLink({ stage }: { stage: Experiment }) {
  const out = useStoreValue(leaving).has(stage.id)
  const on = useBoardValue(c => isOn(stage, c)) && !out
  return (
    <a
      className={styles.verb}
      href={experimentHash(stage.id)}
      title={stage.blurb}
      onClick={ev => {
        ev.preventDefault()
        go(stage)
      }}
    >
      {stage.group}
      {on && <span className={styles.dot} aria-label="on" />}
    </a>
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

export function LabPage() {
  const [experiment, setExperiment] = useState(() =>
    entryFromHash(location.hash),
  )
  const [menu, setMenu] = useState(false)
  const [panelOpen, setPanelOpen] = useState(() => read(PANEL_KEY) === 'open')
  const main = useRef<HTMLElement>(null)
  const song = useStoreValue(engine.songPlaying)
  const drums = useStoreValue(engine.drumsPlaying)
  const running = song || drums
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
  const playing = [...moves.values()].filter(m => m === 'playing').length

  useThrowKeys()

  useEffect(() => {
    document.title = `${nameOf(experiment)} — bender lab`
  }, [experiment])

  useEffect(mirrorBoard, [])

  useEffect(() => {
    const onHash = () => {
      const next = settleHash()
      openEntry(next)
      setExperiment(next)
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
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <div className={styles.lab}>
      <nav className={styles.sidebar} aria-label="Experiments">
        <div className={styles.sideHead}>
          <p className={styles.title}>Lab</p>
          <p className={styles.lede}>
            A combination runs several stages off one pad, on a board of its
            own. The rest is one stage at a time, all on one board. A dot marks
            what is on, a ring a pad that is moving. A bend's or pedal's letter
            switches it, and shift with the letter opens it.
          </p>
        </div>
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
            {nameOf(experiment)} ▾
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
          {[
            ...WILD_SHELVES.map(({ name, wilds }) => ({
              name,
              entries: wilds as readonly Entry[],
            })),
            ...SHELVES.map(name => ({
              name,
              entries: EXPERIMENTS.filter(e => e.shelf === name),
            })),
          ].map(shelf => (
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
                        {moves.get(e.id) === 'playing' && (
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
      <main ref={main} id="experiment" className={styles.main} tabIndex={-1}>
        <header className={styles.head}>
          <div className={styles.titles}>
            <h1>
              {nameOf(experiment)}
              {stage && <span className={styles.kind}>{stage.kind}</span>}
            </h1>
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
            <a
              className={styles.verb}
              href={appUrl}
              onClick={e => {
                e.currentTarget.href = `${appUrl}#${boardHash('', engine.controls.get())}`
              }}
            >
              Open in the app
            </a>
            <PutBack />
            <StartOver experiment={experiment} />
          </div>
        </header>
        {wild && (
          <div className={styles.uses} role="group" aria-label="Stages it runs">
            {stagesOf(wild).map(e => (
              <StageLink key={e.id} stage={e} />
            ))}
            {othersOf(wild).map(name => (
              <span key={name} className={styles.other}>
                {name}
              </span>
            ))}
          </div>
        )}
        <div className={styles.transport}>
          <button
            type="button"
            className={running ? styles.playOn : styles.play}
            aria-pressed={running}
            aria-keyshortcuts="Space"
            onClick={play}
          >
            {running ? '■ Stop' : '▶ Play'}
            <kbd className={styles.key}>space</kbd>
          </button>
          {stage && on.size > 0 && (
            <span className={styles.count}>
              {on.size === 1 ? '1 stage on' : `${on.size} stages on`}
              <button type="button" className={styles.verb} onClick={allOff}>
                All off
              </button>
            </span>
          )}
          {playing > 0 && (
            <span className={styles.count}>
              {playing === 1 ? '1 move playing' : `${playing} moves playing`}
              <button
                type="button"
                className={styles.verb}
                onClick={stopAllLoops}
              >
                Stop moves
              </button>
            </span>
          )}
          <span className={styles.note} role="status">
            {note}
          </span>
        </div>
        <div className={styles.stage}>
          <Screen running={running} />
          <div className={styles.hands}>
            <XYPad key={experiment.id} experiment={experiment} />
          </div>
        </div>
        <Throws experiment={experiment} />
        {stage && <Presets key={stage.id} experiment={stage} />}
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
      </main>
    </div>
  )
}
