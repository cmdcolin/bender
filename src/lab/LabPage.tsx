import { useEffect, useRef, useState } from 'react'

import { engine } from '../engine/engine.ts'
import { appUrl } from '../site/paths.ts'
import { useBoardValue, useStoreValue } from '../ui/ControlsContext.ts'
import { isTyping, pressesSpace } from '../ui/isTyping.ts'
import { keymap, noteKeys, throwKeys } from '../ui/keymap.ts'
import { read, write } from '../ui/persist.ts'
import { Scope } from '../ui/Scope.tsx'
import { OpenGroup } from '../ui/Section.tsx'
import { boardHash } from '../ui/share.ts'
import { useThrowKeys } from '../ui/throwKeys.ts'
import { THROWS } from '../ui/throws.ts'
import { Tip } from '../ui/Tip.tsx'
import { ToggleButtonGroup } from '../ui/ToggleButtonGroup.tsx'
import {
  EXPERIMENTS,
  KEYED,
  SHELVES,
  groupOf,
  isOn,
  presetsFor,
  startOverPatch,
  type Experiment,
} from './experiments.ts'
import styles from './lab.module.css'
import {
  WITHOUT,
  allOff,
  bumped,
  experimentFromHash,
  experimentHash,
  holdWithout,
  labHash,
  leaving,
  letGoWithout,
  mirrorBoard,
  openExperiment,
  play,
  settle,
  settleHash,
  startOverMoves,
  stepFrom,
  switchStage,
  toggleStage,
} from './open.ts'
import { loopStates, stopAllLoops } from './padLoops.ts'
import { XYPad } from './XYPad.tsx'

const PANEL_KEY = 'bender.lab.panel'
const PRESETS_SHOWN = 8
const PRESET_MORPH_S = 0.3

// The board goes along, so the address never stands without it.
const go = (e: Experiment) => {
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

function Throws({ experiment }: { experiment: Experiment }) {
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
      <Tip text={`The board with ${experiment.group} out, while held.`}>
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

function StartOver({ experiment }: { experiment: Experiment }) {
  const moves = useBoardValue(c => startOverMoves(experiment, c))
  // Shown only once there is something to undo, and last in its row, so the
  // row does not shift under a hand reaching for anything else.
  if (!moves) return null
  return (
    <button
      type="button"
      className={styles.verb}
      title={`Put every ${experiment.group} knob back where the lab started it`}
      onClick={() => {
        engine.armStep()
        engine.patch(startOverPatch(experiment))
      }}
    >
      Start over
    </button>
  )
}

export function LabPage() {
  const [experiment, setExperiment] = useState(() =>
    experimentFromHash(location.hash),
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
  const note = useStoreValue(bumped)
  const group = groupOf(experiment)
  const moves = useStoreValue(loopStates)
  const letters = noteKeys(useStoreValue(keymap))
  const playing = [...moves.values()].filter(m => m === 'playing').length

  useThrowKeys()

  useEffect(() => {
    document.title = `${experiment.group} — bender lab`
  }, [experiment])

  useEffect(mirrorBoard, [])

  useEffect(() => {
    const onHash = () => {
      const next = settleHash()
      openExperiment(next)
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
        go(stepFrom(experimentFromHash(location.hash), e.key === ']' ? 1 : -1))
      } else {
        // A letter switches its stage; with shift it opens it instead.
        const stage = KEYED[noteKeys(keymap.get()).indexOf(e.key.toLowerCase())]
        if (!stage || e.repeat) return
        e.preventDefault()
        if (e.shiftKey) go(stage)
        else toggleStage(stage)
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
            One stage at a time, all on one board. A dot marks a stage that is
            on, a ring one whose pad is moving. A bend's or pedal's letter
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
            {experiment.group} ▾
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
          {SHELVES.map(shelf => (
            <div key={shelf}>
              <h2 className={styles.shelfTitle}>{shelf}</h2>
              <ul className={styles.list}>
                {EXPERIMENTS.filter(e => e.shelf === shelf).map(e => (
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
                        {e.group}
                        {on.has(e.id) && (
                          <span className={styles.dot} aria-label="on" />
                        )}
                        {moves.get(e.id) === 'playing' && (
                          <span
                            className={styles.moving}
                            aria-label="move playing"
                          />
                        )}
                        {KEYED.includes(e) && (
                          <kbd className={styles.hotkey}>
                            {letters[KEYED.indexOf(e)]}
                          </kbd>
                        )}
                      </span>
                      <span className={styles.kind}>{e.kind}</span>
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
              {experiment.group}
              <span className={styles.kind}>{experiment.kind}</span>
            </h1>
            <p className={styles.blurb}>{experiment.blurb}</p>
          </div>
          <div className={styles.verbs}>
            <StageSwitch key={experiment.id} experiment={experiment} />
            <a
              className={styles.verb}
              href={appUrl}
              onClick={e => {
                e.currentTarget.href = `${appUrl}#${boardHash('', engine.controls.get())}`
              }}
            >
              Open in the app
            </a>
            <StartOver experiment={experiment} />
          </div>
        </header>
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
          {on.size > 0 && (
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
        <Presets key={experiment.id} experiment={experiment} />
        <details
          className={styles.panel}
          open={panelOpen}
          onToggle={e => {
            const open = e.currentTarget.open
            setPanelOpen(open)
            write(PANEL_KEY, open ? 'open' : 'closed')
          }}
        >
          <summary>Every {experiment.group} control</summary>
          {panelOpen && (
            <OpenGroup
              key={experiment.id}
              group={group}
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
