import { useRef, type PointerEvent } from 'react'

import { engine } from '../engine/engine.ts'
import { sliderFor } from '../ui/controls/index.ts'
import { useControlValue } from '../ui/ControlsContext.ts'
import { formatValue, fromPos, toPos } from '../ui/slider-scale.ts'
import { loopLabel, useGestureLoop, useLoopState } from './gestureLoop.ts'
import styles from './lab.module.css'

import type { ControlKey } from '../controls.ts'

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)

// Two knobs on one square, each along its own slider's curve, so the middle of
// the pad is the middle of each slider's travel. A drag banks one undo step.
// The recorder under it takes a move of the hand and plays it round until the
// hand comes back.
export function XYPad({ x, y }: { x: ControlKey; y: ControlKey }) {
  const xDef = sliderFor(x)
  const yDef = sliderFor(y)
  const xv = useControlValue(x)
  const yv = useControlValue(y)
  const box = useRef<HTMLDivElement>(null)
  const px = toPos(xDef, xv)
  const py = toPos(yDef, yv)

  const put = (nx: number, ny: number) =>
    engine.patch({
      [x]: fromPos(xDef, clamp01(nx)),
      [y]: fromPos(yDef, clamp01(ny)),
    })

  const loop = useGestureLoop(to => put(to.x, to.y))
  const looping = useLoopState(loop)

  const byHand = (nx: number, ny: number) => {
    loop.hand({ x: clamp01(nx), y: clamp01(ny) })
    put(nx, ny)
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
        title="Record a move on the pad and it plays round until you touch the pad again"
        onClick={() => {
          engine.armStep()
          loop.toggle()
        }}
      >
        {loopLabel(looping)}
      </button>
    </div>
  )
}
