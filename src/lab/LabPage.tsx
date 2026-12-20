import { useEffect, useRef, useState } from 'react'

import { engine } from '../engine/engine.ts'
import { appUrl } from '../site/paths.ts'
import { useBoardValue, useStoreValue } from '../ui/ControlsContext.ts'
import { isTyping, pressesSpace } from '../ui/isTyping.ts'
import { keymap, throwKeys } from '../ui/keymap.ts'
import { read, write } from '../ui/persist.ts'
import { Scope } from '../ui/Scope.tsx'
import { OpenGroup } from '../ui/Section.tsx'
import { boardHash } from '../ui/share.ts'
import { useThrowKeys } from '../ui/throwKeys.ts'
import { THROWS } from '../ui/throws.ts'
import {
  EXPERIMENTS,
  SHELVES,
  groupOf,
  isOn,
  presetsFor,
  startOverPatch,
  type Experiment,
} from './experiments.ts'
import styles from './lab.module.css'
import {
  allOff,
  experimentFromHash,
  experimentHash,
  holdWithout,
  letGoWithout,
  openExperiment,
  play,
  stepFrom,
  switchStage,
} from './open.ts'
import { XYPad } from './XYPad.tsx'

const PANEL_KEY = 'bender.lab.panel'
const PRESETS_SHOWN = 8
const PRESET_MORPH_S = 0.3

const go = (e: Experiment) => {
  location.hash = experimentHash(e.id)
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
  const without = `lab: without ${experiment.group}`
  return (
    <div className={styles.throws}>
      {experiment.throws.map(name => {
        const i = THROWS.findIndex(x => x.name === name)
        const t = THROWS[i]
        if (!t) return null
        const letter = letters[i]
        return (
          <button
            key={t.name}
            type="button"
            className={held.has(t.name) ? styles.throwOn : styles.throw}
            aria-pressed={held.has(t.name)}
            aria-keyshortcuts={letter}
            {...holdProps(
              () => engine.holdThrow(t.name, t.push(engine.controls.get())),
              () => engine.letGoThrow(t.name),
            )}
          >
            <span className={styles.throwName}>{t.name}</span>
            <span className={styles.throwSays}>{t.blurb}</span>
            {letter && <kbd className={styles.key}>{letter}</kbd>}
          </button>
        )
      })}
      <button
        type="button"
        className={held.has(without) ? styles.throwOn : styles.throw}
        aria-pressed={held.has(without)}
        {...holdProps(
          () => holdWithout(experiment),
          () => letGoWithout(experiment),
        )}
      >
        <span className={styles.throwName}>without</span>
        <span className={styles.throwSays}>
          The board with {experiment.group} out
        </span>
      </button>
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
  const shown = all ? presets : presets.slice(0, PRESETS_SHOWN)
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
            engine.armStep()
            engine.morphTo(p.apply(engine.controls.get()), PRESET_MORPH_S)
          }}
        >
          {p.name}
        </button>
      ))}
      {presets.length > PRESETS_SHOWN && (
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
            <p>Then drag the pad and hold the buttons under it.</p>
          </div>
        )
      )}
    </div>
  )
}

function StageSwitch({ experiment }: { experiment: Experiment }) {
  const on = useBoardValue(c => isOn(experiment, c))
  if (experiment.bed) return null
  return (
    <button
      type="button"
      className={on ? styles.verbOn : styles.verb}
      aria-pressed={on}
      title={
        on ? `Switch ${experiment.group} out` : `Switch ${experiment.group} in`
      }
      onClick={() => switchStage(experiment, !on)}
    >
      {on ? 'On' : 'Off'}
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
  const on = new Set(onIds.split(' ').filter(Boolean))
  const group = groupOf(experiment)

  useThrowKeys()

  useEffect(() => {
    document.title = `${experiment.group} — bender lab`
  }, [experiment])

  useEffect(() => {
    const onHash = () => {
      const next = experimentFromHash(location.hash)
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
            One stage of the board at a time. Every stage plays through the same
            board, so one you leave on stays on in the next. A dot marks a stage
            that is on.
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
                      onClick={() => setMenu(false)}
                    >
                      <span className={styles.name}>
                        {e.group}
                        {on.has(e.id) && (
                          <span className={styles.dot} aria-label="on" />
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
            <a
              className={styles.verb}
              href={appUrl}
              onClick={e => {
                e.currentTarget.href = `${appUrl}#${boardHash('', engine.controls.get())}`
              }}
            >
              Open in the app
            </a>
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
        </div>
        <div className={styles.stage}>
          <Screen running={running} />
          <div className={styles.hands}>
            <XYPad
              key={experiment.id}
              x={experiment.pad[0]}
              y={experiment.pad[1]}
            />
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
