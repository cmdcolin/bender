import { useRef, type PointerEvent } from 'react'

import { isControlKey } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { useBoardValue, useStoreValue } from '../ui/ControlsContext.ts'
import { formatValue, fromPos } from '../ui/slider-scale.ts'
import {
  handPatch,
  isStick,
  isWild,
  padAt,
  padPatch,
  type Pad,
  type PadAt,
} from './entries.ts'
import styles from './lab.module.css'
import { padStart, resetPad } from './open.ts'
import {
  LOOPS,
  handOn,
  loopAt,
  loopPaths,
  loopStates,
  toggleLoop,
  type LoopState,
} from './padLoops.ts'
import { boardOf, nearSide, padBoth, turn } from './turn.ts'

import type { ControlKey, Controls } from '../controls.ts'
import type { Experiment } from './experiments.ts'
import type { PadWords } from './sticks.ts'

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

const GRID = [0.25, 0.5, 0.75]

// The pad's places as SVG points, up the pad being down the drawing.
const points = (path: readonly PadAt[], closed: boolean) =>
  (closed && path.length > 0 ? [...path, path[0]!] : path)
    .map(p => `${p.x.toFixed(3)},${(1 - p.y).toFixed(3)}`)
    .join(' ')

// The quarter lines, and the move's path: growing as it records, and the
// whole loop, closed, while it plays.
function Trace({ id, state }: { id: string; state: LoopState }) {
  const path = useStoreValue(loopPaths).get(id) ?? []
  return (
    <svg
      className={styles.trace}
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {GRID.map(v => (
        <g key={v} className={v === 0.5 ? styles.middle : styles.quarter}>
          <line x1={v} y1={0} x2={v} y2={1} />
          <line x1={0} y1={v} x2={1} y2={v} />
        </g>
      ))}
      {state !== 'idle' && path.length > 1 && (
        <polyline
          className={state === 'playing' ? styles.path : styles.pathLive}
          points={points(path, state === 'playing')}
        />
      )}
    </svg>
  )
}

const LABELS: Record<LoopState, string> = {
  idle: 'Record a move',
  recording: 'Stop recording',
  playing: 'Stop the move',
}

const SHORT: Record<LoopState, string> = {
  idle: 'Record',
  recording: 'Stop',
  playing: 'Stop',
}

/** What an axis is called, and what it reads with the puck at `at` along it. */
function axisReads(p: Pad, axis: 0 | 1, at: number): [string, string] {
  if (isWild(p) || isStick(p))
    return [(axis === 0 ? p.across : p.up).name, `${Math.round(at * 100)}%`]
  const def = sliderFor(p.pad[axis])
  return [def.label, formatValue(def, fromPos(def, at))]
}

const axisKeys = (p: Pad, axis: 0 | 1): readonly ControlKey[] =>
  isWild(p) || isStick(p)
    ? (axis === 0 ? p.across : p.up).moves.map(([key]) => key)
    : [p.pad[axis]]

// What one axis of a small pad moves, by the names the panel uses, so a pad
// says which knobs work together and where to find them.
function Knobs({ pad, axis }: { pad: Pad; axis: 0 | 1 }) {
  const live = useStoreValue(loopAt).get(pad.id)
  const over = live && padPatch(pad, live)
  const keys = axisKeys(pad, axis)
  const values = useBoardValue(c =>
    keys.map(k => formatValue(sliderFor(k), over?.[k] ?? c[k])).join('\n'),
  ).split('\n')
  return (
    <p className={styles.knobs}>
      <span aria-hidden="true">{axis === 0 ? '↔' : '↕'}</span>
      <span className={styles.knobList}>
        {keys.map((k, i) => (
          <span key={k}>
            {sliderFor(k).label} <b>{values[i]}</b>
          </span>
        ))}
      </span>
    </p>
  )
}

// Two axes on one square. A stage's are two knobs, each along its own slider's
// curve, so the middle of the pad is the middle of each slider's travel; a
// combination's each move several. A drag banks one undo step.
// The recorder under it takes a move of the hand and plays it round until the
// hand comes back, and the puck follows the move while it plays.
export function XYPad({
  experiment,
  onPress,
  among,
}: {
  experiment: Pad
  /** A hand has come down on the pad. */
  onPress?: () => void
  /** The stage whose page it shares with other pads, and what it says there.
      Such a pad has its name, its edges, its knobs and a Reset of its own. */
  among?: { stage: Experiment; words: PadWords }
}) {
  const box = useRef<HTMLDivElement>(null)
  const looping = useStoreValue(loopStates).get(experiment.id) ?? 'idle'
  const moved = useStoreValue(loopAt).get(experiment.id)
  // A move on another pad can have hold of these knobs too.
  const held = useStoreValue(engine.held).get(LOOPS)
  // Between two pages the board is a blend, and the page's own has the puck. A
  // small pad writes to the blend, so it reads the puck off that.
  const between = useStoreValue(turn) !== null
  const page = among || isStick(experiment) ? undefined : experiment
  const here = (c: Controls) =>
    padAt(
      experiment,
      (between && page ? boardOf(page) : undefined) ?? { ...c, ...held },
    )
  const xBoard = useBoardValue(c => here(c).x)
  const yBoard = useBoardValue(c => here(c).y)
  const px = moved?.x ?? xBoard
  const py = moved?.y ?? yBoard
  const [xName, xReads] = axisReads(experiment, 0, px)
  const [yName, yReads] = axisReads(experiment, 1, py)

  const byHand = (nx: number, ny: number) => {
    const to = { x: clamp01(nx), y: clamp01(ny) }
    handOn(experiment, to)
    if (!among && nearSide()?.e === experiment) padBoth(to)
    else engine.patch(handPatch(experiment, { x: px, y: py }, to))
  }

  const track = (e: PointerEvent<HTMLDivElement>) => {
    if (!box.current) return
    const r = box.current.getBoundingClientRect()
    byHand((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height)
  }

  // Where Reset would put the puck, as "x y", or '' with the pad there now.
  const home = useBoardValue(c => {
    if (!among) return ''
    const start = padStart(among.stage, experiment, c)
    if (Object.entries(start).every(([k, v]) => !isControlKey(k) || c[k] === v))
      return ''
    const at = padAt(experiment, { ...c, ...start })
    return `${at.x} ${at.y}`
  })
  const [homeX, homeY] = home.split(' ').map(Number)

  const step = 0.02
  const keys: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowDown: [0, -step],
    ArrowUp: [0, step],
  }

  const square = (
    <>
      <div
        className={styles.pad}
        role="slider"
        tabIndex={0}
        aria-label={`${among ? `${among.words.name}: ` : ''}${xName} across, ${yName} up`}
        aria-valuetext={`${xName} ${xReads}, ${yName} ${yReads}`}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          // Before anything the press itself moves, so one undo takes back both.
          engine.armStep()
          onPress?.()
          track(e)
        }}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) track(e)
        }}
        onKeyDown={e => {
          const d = keys[e.key]
          if (!d) return
          e.preventDefault()
          engine.armStep()
          if (among) onPress?.()
          byHand(px + d[0], py + d[1])
        }}
      >
        {among && (
          <>
            <span className={styles.edge} data-edge="left">
              {among.words.across[0]}
            </span>
            <span className={styles.edge} data-edge="right">
              {among.words.across[1]}
            </span>
            <span className={styles.edge} data-edge="bottom">
              {among.words.up[0]}
            </span>
            <span className={styles.edge} data-edge="top">
              {among.words.up[1]}
            </span>
          </>
        )}
        <div ref={box} className={among ? styles.travelIn : styles.travel}>
          <Trace id={experiment.id} state={looping} />
          {home !== '' && (
            <span
              className={styles.home}
              style={{ left: `${homeX! * 100}%`, bottom: `${homeY! * 100}%` }}
            />
          )}
          <span
            className={styles.puck}
            style={{ left: `${px * 100}%`, bottom: `${py * 100}%` }}
          />
        </div>
      </div>
      {!among && (
        <div className={styles.axes}>
          {isWild(experiment) && <span data-edge="corner">calm</span>}
          <span data-edge="right">
            {xName} <b>{xReads}</b> →
          </span>
          <span data-edge="top">
            {yName} <b>{yReads}</b> ↑
          </span>
        </div>
      )}
    </>
  )

  const recorder = (
    <button
      type="button"
      className={among ? styles.loopSmall : styles.loop}
      aria-pressed={looping !== 'idle'}
      aria-label={among && `${LABELS[looping]}: ${among.words.name}`}
      data-state={looping}
      title="Record a move on the pad. It plays round, on the beat while the kit runs, until you touch the pad again."
      onClick={() => toggleLoop(experiment)}
    >
      {among ? SHORT[looping] : LABELS[looping]}
    </button>
  )

  if (!among)
    return (
      <div className={styles.padWrap}>
        {square}
        {recorder}
      </div>
    )
  return (
    <section className={styles.stick} aria-label={among.words.name}>
      <h2 className={styles.stickName}>{among.words.name}</h2>
      <div className={styles.square}>{square}</div>
      <div className={styles.knobRows}>
        <Knobs pad={experiment} axis={0} />
        <Knobs pad={experiment} axis={1} />
      </div>
      <div className={styles.stickVerbs}>
        {recorder}
        <button
          type="button"
          className={styles.verb}
          aria-label={`Reset ${among.words.name}`}
          disabled={home === '' && looping === 'idle'}
          onClick={() => resetPad(among.stage, experiment)}
        >
          Reset
        </button>
      </div>
    </section>
  )
}
