import {
  createElement,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'

import { engine } from '../engine/engine.ts'
import { MAX_SOURCES } from '../engine/params.ts'
import { createStore } from '../listeners.ts'
import { bench } from './bench.ts'
import { cardStep } from './cardStep.ts'
import { buildMap, drawMap } from './chain-map.ts'
import styles from './ChainMap.module.css'
import { CHANNELS, GROUPS, STAGE_ORDER, type Group } from './controls/index.ts'
import { useStoreValue } from './ControlsContext.ts'
import { added, removable, shownOn, takeOff } from './fitted.ts'
import { listView, PANEL_VIEWS, setListView } from './listView.ts'
import { useCoarse } from './measure.ts'
import { Menu } from './Menu.tsx'
import { menuItem } from './menuItems.ts'
import { read, write } from './persist.ts'
import { watchRail } from './railWatch.ts'
import { aimAt } from './reveal.ts'
import { Shelf } from './Shelf.tsx'
import { formerName } from './stageNames.ts'
import { throttle } from './throttle.ts'
import { ToggleButtonGroup } from './ToggleButtonGroup.tsx'
import { watchTriggers } from './triggerWatch.ts'

import type { Controls } from '../controls.ts'
import type { El } from './svg.ts'

const GROUP_BY_NAME = new Map(GROUPS.map(g => [g.name, g]))

const FOLD_KEY = 'bender.mapFolded'
const mapFolded = createStore(read(FOLD_KEY) === '1')
const foldMap = (folded: boolean) => {
  mapFolded.set(folded)
  write(FOLD_KEY, folded ? '1' : '0')
}

const SOUNDING = CHANNELS.filter(c => c.tap < MAX_SOURCES)

const REDRAW_MS = 120

const SAGGING = 0.85

const SAG_HOLD_MS = 1500

function useSettledControls(): Controls {
  const [controls, setControls] = useState(engine.controls.get)
  useEffect(() => {
    const draw = throttle(() => setControls(engine.controls.get()), REDRAW_MS)
    const off = engine.controls.subscribe(draw.call)
    return () => {
      off()
      draw.cancel()
    }
  }, [])
  return controls
}

function mount(node: El | string, key: number): ReactNode {
  if (typeof node === 'string') return node
  return createElement(node.tag, { key, ...node.attrs }, node.kids?.map(mount))
}

export function ChainMap({
  open,
  onOpen,
  seconds,
}: {
  open: string | null
  onOpen: (name: string) => void
  seconds: number
}) {
  const controls = useSettledControls()
  const coarse = useCoarse()
  const lit = useStoreValue(engine.sounding)
  const playing = SOUNDING.filter(c => lit & (1 << c.tap)).map(c => c.name)
  const benchNow = useStoreValue(bench)
  const graph = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let shown = ''
    let lowUntil = 0
    return watchRail((rail, rebooting) => {
      const now = performance.now()
      if (rail < SAGGING) lowUntil = now + SAG_HOLD_MS
      const state = rebooting ? 'reboot' : now < lowUntil ? 'low' : ''
      if (!graph.current || state === shown) return
      shown = state
      if (state) graph.current.dataset.rail = state
      else delete graph.current.dataset.rail
    })
  }, [])
  useEffect(
    () => (graph.current ? watchTriggers(graph.current) : undefined),
    [],
  )
  useStoreValue(added)
  const folded = useStoreValue(mapFolded) && (coarse || open !== null)
  const shown = shownOn(controls, benchNow)
  if (open) shown.add(open)
  const map = buildMap(controls, {
    wrap: true,
    loop: true,
    open: open ?? undefined,
    playing,
    benched: benchNow.pedals,
    shown,
  })
  const onIt = GROUPS.filter(g => shown.has(g.name))
  const offIt = GROUPS.filter(g => !shown.has(g.name))

  const press = (target: Element): boolean => {
    const door = target.closest('[data-door]')
    const group = GROUP_BY_NAME.get(door?.getAttribute('data-door') ?? '')
    if (!group) return false
    const key = door!.getAttribute('data-key')
    if (!key || open !== group.name) onOpen(group.name)
    if (key) aimAt(key, graph.current)
    return true
  }

  const click = (e: MouseEvent) => {
    if (e.target instanceof Element && press(e.target)) e.preventDefault()
  }

  return (
    <div className={styles.map}>
      {(coarse || folded) && (
        <Shelf
          groups={onIt}
          label="stages"
          open={open}
          onOpen={onOpen}
          seconds={seconds}
        />
      )}
      <div
        ref={graph}
        className={styles.graph}
        role="group"
        aria-label="signal path"
        hidden={folded}
        onClick={click}
      >
        {mount(drawMap(map), 0)}
      </div>
      {!coarse && !folded && (
        <Shelf
          groups={onIt.filter(g => !map.doors.has(g.name))}
          label="on the board"
          open={open}
          onOpen={onOpen}
          seconds={seconds}
        />
      )}
      <StageBar
        on={onIt}
        off={offIt}
        open={open}
        onOpen={onOpen}
        seconds={seconds}
        folded={coarse || open !== null ? folded : undefined}
      />
    </div>
  )
}

// Under the map: which view the panel is in, and one menu for what is on it.
export function StageBar({
  on,
  off,
  open,
  onOpen,
  seconds,
  folded,
}: {
  on: Group[]
  off: Group[]
  open: string | null
  onOpen: (name: string) => void
  seconds: number
  /** Whether the map is folded, or undefined where it cannot fold. */
  folded?: boolean
}) {
  const listed = useStoreValue(listView)
  return (
    <div className={styles.addRow}>
      <ToggleButtonGroup
        solid
        label="stage view"
        options={PANEL_VIEWS}
        value={listed ? 'every stage' : 'map'}
        onChange={view => setListView(view === 'every stage')}
      />
      <span className={styles.end}>
        {/* The way back stays on screen while the map is away. */}
        {folded && (
          <button className={styles.add} onClick={() => foldMap(false)}>
            show map
          </button>
        )}
        <StagesMenu
          on={on.filter(g => removable(g.name))}
          off={off}
          folded={folded}
          onAdd={onOpen}
          onTakeOff={name => {
            const group = GROUP_BY_NAME.get(name)!
            cardStep(() =>
              engine.morphTo(takeOff(group, engine.controls.get()), seconds),
            )
            if (open === name) onOpen(name)
          }}
        />
      </span>
    </div>
  )
}

type Page = 'front' | 'add' | 'off'

function StagesMenu({
  on,
  off,
  folded,
  onAdd,
  onTakeOff,
}: {
  on: Group[]
  off: Group[]
  folded: boolean | undefined
  onAdd: (name: string) => void
  onTakeOff: (name: string) => void
}) {
  const [menu, setMenu] = useState(false)
  const [page, setPage] = useState<Page>('front')
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const close = () => setMenu(false)
  const groups = page === 'add' ? off : on
  return (
    <>
      <button
        ref={setButton}
        className={styles.add}
        aria-expanded={menu}
        onClick={() => {
          setPage('front')
          setMenu(m => !m)
        }}
      >
        stages ▾
      </button>
      {menu && (
        <Menu
          anchor={button}
          toggle={button}
          role="menu"
          label="stages"
          onClose={close}
        >
          {page === 'front' ? (
            <>
              {off.length > 0 && (
                <button
                  role="menuitem"
                  className={menuItem(false)}
                  onClick={() => setPage('add')}
                >
                  add a stage ▸
                </button>
              )}
              {on.length > 0 && (
                <button
                  role="menuitem"
                  className={menuItem(false)}
                  onClick={() => setPage('off')}
                >
                  take off a stage ▸
                </button>
              )}
              {folded === false && (
                <button
                  role="menuitem"
                  className={menuItem(false)}
                  onClick={() => {
                    close()
                    foldMap(true)
                  }}
                >
                  fold the map
                </button>
              )}
            </>
          ) : (
            <>
              <button
                role="menuitem"
                className={menuItem(false)}
                autoFocus
                onClick={() => setPage('front')}
              >
                ‹ back
              </button>
              {STAGE_ORDER.map(place => {
                const here = groups.filter(g => g.place === place)
                if (here.length === 0) return null
                return (
                  <div
                    key={place}
                    role="group"
                    aria-label={place}
                    className={styles.placeGroup}
                  >
                    <div className={styles.place}>{place}</div>
                    {here.map(g => (
                      <button
                        key={g.name}
                        role="menuitem"
                        className={styles.stage}
                        onClick={() => {
                          if (groups.length === 1) close()
                          if (page === 'add') onAdd(g.name)
                          else onTakeOff(g.name)
                        }}
                      >
                        {g.name}
                        {page === 'add' && formerName(g.name) && (
                          <span className={styles.was}>
                            {` (${formerName(g.name)})`}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )
              })}
            </>
          )}
        </Menu>
      )}
    </>
  )
}
