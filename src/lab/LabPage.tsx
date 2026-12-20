import { useEffect, useState } from 'react'

import { engine } from '../engine/engine.ts'
import { appUrl } from '../site/paths.ts'
import { useStoreValue } from '../ui/ControlsContext.ts'
import { Scope } from '../ui/Scope.tsx'
import { OpenGroup } from '../ui/Section.tsx'
import { boardHash } from '../ui/share.ts'
import { THROWS } from '../ui/throws.ts'
import { EXPERIMENTS, SHELVES, groupOf, startOverPatch } from './experiments.ts'
import styles from './lab.module.css'
import {
  experimentFromHash,
  experimentHash,
  openExperiment,
  play,
} from './open.ts'
import { XYPad } from './XYPad.tsx'

function Throws({ names }: { names: readonly string[] }) {
  const held = useStoreValue(engine.held)
  return (
    <div className={styles.throws}>
      {names.map(name => {
        const t = THROWS.find(x => x.name === name)
        if (!t) return null
        const letGo = () => engine.letGoThrow(t.name)
        return (
          <button
            key={t.name}
            type="button"
            className={held.has(t.name) ? styles.throwOn : styles.throw}
            title={`${t.blurb}. Hold it down.`}
            onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId)
              engine.holdThrow(t.name, t.push(engine.controls.get()))
            }}
            onPointerUp={letGo}
            onPointerCancel={letGo}
            onLostPointerCapture={letGo}
            onKeyDown={e => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat)
                engine.holdThrow(t.name, t.push(engine.controls.get()))
            }}
            onKeyUp={e => {
              if (e.key === ' ' || e.key === 'Enter') letGo()
            }}
          >
            {t.name}
          </button>
        )
      })}
    </div>
  )
}

export function LabPage() {
  const [experiment, setExperiment] = useState(() =>
    experimentFromHash(location.hash),
  )
  const [menu, setMenu] = useState(false)
  const song = useStoreValue(engine.songPlaying)
  const drums = useStoreValue(engine.drumsPlaying)
  const running = song || drums
  const group = groupOf(experiment)

  useEffect(() => {
    const onHash = () => {
      const next = experimentFromHash(location.hash)
      openExperiment(next)
      setExperiment(next)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  return (
    <div className={styles.lab}>
      <nav className={styles.sidebar} aria-label="Experiments">
        <div className={styles.sideHead}>
          <p className={styles.title}>Lab</p>
          <button
            type="button"
            className={styles.menuToggle}
            aria-expanded={menu}
            aria-controls="lab-experiments"
            onClick={() => setMenu(m => !m)}
          >
            Experiments
          </button>
        </div>
        <p className={styles.lede}>
          One stage of the board at a time. Every experiment plays through the
          same board, so a bend you leave on stays on in the next.
        </p>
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
                      {e.group}
                      <span className={styles.kind}>{e.kind}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      <main id="experiment" className={styles.main} tabIndex={-1}>
        <header className={styles.head}>
          <h1>
            {experiment.group}
            <span className={styles.kind}>{experiment.kind}</span>
          </h1>
          <div className={styles.verbs}>
            <button
              type="button"
              className={running ? styles.verbOn : styles.verb}
              aria-pressed={running}
              onClick={play}
            >
              {running ? 'Stop' : 'Play'}
            </button>
            <button
              type="button"
              className={styles.verb}
              title={`Put every ${experiment.group} knob back to stock`}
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
        <div className={styles.stage}>
          <Scope className={styles.scope} />
          <div className={styles.hands}>
            <XYPad
              key={experiment.id}
              x={experiment.pad[0]}
              y={experiment.pad[1]}
            />
            <Throws names={experiment.throws} />
          </div>
        </div>
        <div className={styles.panel}>
          <OpenGroup
            key={experiment.id}
            group={group}
            onClose={() => {}}
            seconds={1}
            stacked
          />
        </div>
      </main>
    </div>
  )
}
