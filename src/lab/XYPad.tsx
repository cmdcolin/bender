import { useRef, type PointerEvent } from 'react'

import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { useBoardValue, useStoreValue } from '../ui/ControlsContext.ts'
import { formatValue, fromPos } from '../ui/slider-scale.ts'
import { isWild, padAt, padPatch, type Entry, type PadAt } from './entries.ts'
import styles from './lab.module.css'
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

import type { Controls } from '../controls.ts'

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

/** What an axis is called, and what it reads with the puck at `at` along it. */
function axisReads(e: Entry, axis: 0 | 1, at: number): [string, string] {
  if (isWild(e))
    return [(axis === 0 ? e.across : e.up).name, `${Math.round(at * 100)}%`]
  const def = sliderFor(e.pad[axis])
  return [def.label, formatValue(def, fromPos(def, at))]
}

// Two axes on one square. A stage's are two knobs, each along its own slider's
// curve, so the middle of the pad is the middle of each slider's travel; a
// combination's each move several. A drag banks one undo step.
// The recorder under it takes a move of the hand and plays it round until the
// hand comes back, and the puck follows the move while it plays.
export function XYPad({
  experiment,
  onPress,
}: {
  experiment: Entry
  /** A hand has come down on the pad. */
  onPress?: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const looping = useStoreValue(loopStates).get(experiment.id) ?? 'idle'
  const moved = useStoreValue(loopAt).get(experiment.id)
  // A move on another pad can have hold of these knobs too.
  const held = useStoreValue(engine.held).get(LOOPS)
  // Between two pages the board is a blend, and the page's own has the puck.
  const between = useStoreValue(turn) !== null
  const here = (c: Controls) =>
    padAt(
      experiment,
      (between ? boardOf(experiment) : undefined) ?? { ...c, ...held },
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
    if (nearSide()?.e === experiment) padBoth(to)
    else engine.patch(padPatch(experiment, to))
  }

  const track = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    byHand((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height)
  }

  const step = 0.02
  const keys: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowDown: [0, -step],
    ArrowUp: [0, step],
  }

  return (
    <div className={styles.padWrap}>
      <div
        ref={box}
        className={styles.pad}
        role="slider"
        tabIndex={0}
        aria-label={`${xName} across, ${yName} up`}
        aria-valuetext={`${xName} ${xReads}, ${yName} ${yReads}`}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          onPress?.()
          engine.armStep()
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
          byHand(px + d[0], py + d[1])
        }}
      >
        <Trace id={experiment.id} state={looping} />
        <span
          className={styles.puck}
          style={{ left: `${px * 100}%`, bottom: `${py * 100}%` }}
        />
      </div>
      <div className={styles.axes}>
        <span>
          {xName} <b>{xReads}</b>
        </span>
        <span>
          {yName} <b>{yReads}</b>
        </span>
      </div>
      <button
        type="button"
        className={styles.loop}
        aria-pressed={looping !== 'idle'}
        data-state={looping}
        title="Record a move on the pad. It plays round, on the beat while the kit runs, until you touch the pad again."
        onClick={() => toggleLoop(experiment)}
      >
        {LABELS[looping]}
      </button>
    </div>
  )
}
