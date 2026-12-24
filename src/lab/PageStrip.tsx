import { useRef, type PointerEvent } from 'react'

import { useStoreValue } from '../ui/ControlsContext.ts'
import { ToggleButtonGroup } from '../ui/ToggleButtonGroup.tsx'
import { isWild, nameOf, type Entry } from './entries.ts'
import styles from './lab.module.css'
import { stepFrom, wildUp } from './open.ts'
import { grab, letGo, placeIn, riffleTo, roam, roaming } from './pages.ts'
import { turn, type Side, type TurnView } from './turn.ts'
import { WILDS } from './wild/index.ts'

/** A press that moves less than this is a click. */
const CLICK_PX = 5
/** As fast as this when let go, in pixels a millisecond, is a flick. */
const FLICK = 0.45

interface Card {
  e: Entry
  /** How many pages along from where the strip stands. */
  at: number
  yours?: boolean | undefined
}

const cardOf = (s: Side, at: number): Card => ({ e: s.e, at, yours: s.yours })

// The page before and the page after, where there are any: the reader's own
// board is not in the book.
const beside = (c: Card, step: 1 | -1): Card[] =>
  c.yours ? [] : [{ e: stepFrom(c.e, step), at: c.at + step }]

function cardsFor(shown: Entry, t: TurnView | null): Card[] {
  if (!t) {
    const here = { e: shown, at: 0 }
    return [...beside(here, -1), here, ...beside(here, 1)]
  }
  const left = cardOf(t.left, -t.at)
  const right = cardOf(t.right, 1 - t.at)
  // Between two pages that are not neighbours, one's neighbour can be the other.
  const around = [...beside(left, -1), ...beside(right, 1)].filter(
    (c, i, all) =>
      c.e !== left.e &&
      c.e !== right.e &&
      all.findIndex(x => x.e === c.e) === i,
  )
  return [left, right, ...around]
}

// The names of the pages, side by side, moving under the hand as the page
// turns. For a combination the strip is the control: where it stands is how
// far the sound is from one board to the next.
export function PageStrip({
  shown,
  onOpen,
}: {
  shown: Entry
  onOpen: (e: Entry) => void
}) {
  const turning = useStoreValue(turn)
  const wild = isWild(shown)
  const t =
    wild || turning?.left.e === shown || turning?.right.e === shown
      ? turning
      : null
  const drag = useRef<{
    move: (pages: number) => void
    x: number
    lastX: number
    lastAt: number
    speed: number
    moved: boolean
  } | null>(null)
  // A drag that ends over a name is not a press of it.
  const dragged = useRef(false)

  const end = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d?.moved) return
    const speed = e.timeStamp - d.lastAt > 80 ? 0 : d.speed
    letGo(speed < -FLICK ? 1 : speed > FLICK ? -1 : 0)
  }

  return (
    <div className={styles.pages}>
      <div
        className={styles.strip}
        data-drags={wild}
        onPointerDown={e => {
          dragged.current = false
          if (!wild || e.button !== 0) return
          drag.current = {
            move: () => {},
            x: e.clientX,
            lastX: e.clientX,
            lastAt: e.timeStamp,
            speed: 0,
            moved: false,
          }
        }}
        onPointerMove={e => {
          const d = drag.current
          if (!d) return
          if (!d.moved) {
            if (Math.abs(e.clientX - d.x) < CLICK_PX) return
            d.moved = true
            dragged.current = true
            d.x = e.clientX
            d.move = grab()
            e.currentTarget.setPointerCapture(e.pointerId)
          }
          const width = e.currentTarget.firstElementChild?.clientWidth ?? 0
          if (width > 0) d.move((d.x - e.clientX) / width)
          const ms = e.timeStamp - d.lastAt
          if (ms > 0) d.speed = (e.clientX - d.lastX) / ms
          d.lastX = e.clientX
          d.lastAt = e.timeStamp
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={e => {
          if (!dragged.current) return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        {cardsFor(shown, t).map(c => {
          const here = c.e === shown && Math.abs(c.at) <= 0.5
          const name = nameOf(c.e)
          return (
            <div
              key={`${c.e.id} ${c.yours ? 'yours' : ''}`}
              className={styles.card}
              style={{ transform: `translateX(${c.at * 100}%)` }}
            >
              {here ? (
                <h1>
                  {name}
                  {!isWild(c.e) && (
                    <span className={styles.kind}>{c.e.kind}</span>
                  )}
                </h1>
              ) : (
                <button
                  type="button"
                  className={styles.beside}
                  onClick={() => onOpen(c.e)}
                >
                  {name}
                </button>
              )}
            </div>
          )
        })}
      </div>
      {wild && <Book turning={turning} />}
    </div>
  )
}

/** Every combination on one slider, and the book turning by itself. */
function Book({ turning }: { turning: TurnView | null }) {
  const up = useStoreValue(wildUp)
  const roams = useStoreValue(roaming)
  const at = placeIn(turning, up?.id)
  const percent = turning ? Math.round(turning.at * 100) : 0
  return (
    <div className={styles.book}>
      <input
        type="range"
        className={styles.bookRange}
        min={0}
        max={WILDS.length - 1}
        step={0.05}
        value={at ?? 0}
        disabled={at === null}
        aria-label="Place among the combinations"
        aria-valuetext={
          turning
            ? `${percent}% of the way from ${nameOf(turning.left.e)} to ${nameOf(turning.right.e)}`
            : nameOf(WILDS[at ?? 0]!)
        }
        onChange={e => riffleTo(Number(e.currentTarget.value))}
      />
      <span className={styles.between}>{turning && `${percent}%`}</span>
      <span>Pages turn</span>
      <ToggleButtonGroup
        label="Pages turn"
        options={['by hand', 'by themselves']}
        value={roams ? 'by themselves' : 'by hand'}
        lit="by themselves"
        onChange={v => roam(v === 'by themselves')}
      />
    </div>
  )
}
