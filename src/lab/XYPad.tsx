import { useRef, type PointerEvent } from 'react'

import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { useControlValue, useStoreValue } from '../ui/ControlsContext.ts'
import { formatValue, fromPos, toPos } from '../ui/slider-scale.ts'
import styles from './lab.module.css'
import {
  handOn,
  loopAt,
  loopPaths,
  loopStates,
  padPatch,
  toggleLoop,
  type LoopState,
} from './padLoops.ts'

import type { Experiment } from './experiments.ts'
import type { PadAt } from './padLoops.ts'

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

// Two knobs on one square, each along its own slider's curve, so the middle of
// the pad is the middle of each slider's travel. A drag banks one undo step.
// The recorder under it takes a move of the hand and plays it round until the
// hand comes back, and the puck follows the move while it plays.
export function XYPad({ experiment }: { experiment: Experiment }) {
  const [x, y] = experiment.pad
  const xDef = sliderFor(x)
  const yDef = sliderFor(y)
  const box = useRef<HTMLDivElement>(null)
  const looping = useStoreValue(loopStates).get(experiment.id) ?? 'idle'
  const moved = useStoreValue(loopAt).get(experiment.id)
  const xBoard = useControlValue(x)
  const yBoard = useControlValue(y)
  const xv = moved ? fromPos(xDef, moved.x) : xBoard
  const yv = moved ? fromPos(yDef, moved.y) : yBoard
  const px = toPos(xDef, xv)
  const py = toPos(yDef, yv)

  const byHand = (nx: number, ny: number) => {
    const to = { x: clamp01(nx), y: clamp01(ny) }
    handOn(experiment, to)
    engine.patch(padPatch(experiment, to))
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
        aria-label={`${xDef.label} across, ${yDef.label} up`}
        aria-valuetext={`${xDef.label} ${formatValue(xDef, xv)}, ${yDef.label} ${formatValue(yDef, yv)}`}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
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
          {xDef.label} <b>{formatValue(xDef, xv)}</b>
        </span>
        <span>
          {yDef.label} <b>{formatValue(yDef, yv)}</b>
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
