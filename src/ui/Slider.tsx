import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import {
  bayLfoWires,
  laneHasSpare,
  laneReads,
  laneSays,
  laneWire,
  solderLane,
  unsolderLane,
  wireKeys,
} from './bayWire.ts'
import { choiceName, sliderFor, snapToStep } from './controls/index.ts'
import { sagsSharedCells } from './controls/supply.ts'
import {
  useBoardValue,
  useControlValue,
  useStoreSelect,
  useStoreValue,
} from './ControlsContext.ts'
import { useFineTrack } from './fineTrack.ts'
import { midi } from './midi.ts'
import { pins, togglePin } from './pins.ts'
import {
  formatValue,
  fromPos,
  normalEdges,
  parseTyped,
  pastNormal,
  readoutChars,
  toPos,
} from './slider-scale.ts'
import styles from './Slider.module.css'
import { tapRun, tapValue } from './tap.ts'
import { Tip, type TipHandle } from './Tip.tsx'
import { ToggleButtonGroup } from './ToggleButtonGroup.tsx'
import { useTouchHold } from './touchHold.ts'

import type { SliderDef } from './controls/index.ts'

// A discrete write is its own step in the undo walk: arm one, take it. A drag
// arms on the way down instead, so the whole sweep banks a single step — see
// the range input below.
function write(key: SliderDef['key'], value: number) {
  engine.armStep()
  engine.set(key, value)
}

function letGoOnEscape(e: KeyboardEvent) {
  if (e.key === 'Escape' && !e.defaultPrevented) {
    e.preventDefault()
    midi.arm(null)
  }
}

// The control's end of a knob: what it is bound to, whether it is waiting to be
// bound, and — the part with nowhere else to live — where the physical knob is
// sitting while it has yet to catch this value. Soft takeover makes a knob inert
// until it sweeps through what is on screen, and without the mark the control
// just looks broken.
function Bind({ def }: { def: SliderDef }) {
  const status = useStoreValue(midi.status)
  const armed = useStoreValue(midi.armed)
  const binding = useStoreSelect(midi.bindings, b => b[def.key])
  const waiting = useStoreSelect(midi.pickups, p => p[def.key])
  const current = useControlValue(def.key)
  const mine = armed === def.key
  useEffect(() => {
    if (mine) {
      window.addEventListener('keydown', letGoOnEscape)
      return () => window.removeEventListener('keydown', letGoOnEscape)
    }
    return undefined
  }, [mine])
  if (status !== 'ready') return null
  return (
    <>
      {waiting === undefined ? null : (
        <Tip
          text={`Your knob is sitting at ${formatValue(def, waiting)} — sweep it through ${formatValue(def, current)} to pick this control up.`}
        >
          <span className={styles.pickup}>{formatValue(def, waiting)}</span>
        </Tip>
      )}
      <Tip
        text={
          mine
            ? 'move a knob to take this control — esc to cancel'
            : binding === undefined
              ? 'put this control on a knob: press, then move the knob'
              : `on CC${binding.controller}${binding.channel === 0 ? '' : ` ch${binding.channel + 1}`} — press to move it to another knob`
        }
      >
        <button
          className={mine ? styles.bindOn : styles.bind}
          data-bind=""
          onClick={() => midi.arm(mine ? null : def.key)}
        >
          {binding === undefined ? '⚟' : `CC${binding.controller}`}
        </button>
      </Tip>
    </>
  )
}

function RailTag({ def }: { def: SliderDef }) {
  const sags = useBoardValue(c => sagsSharedCells(c, def.key))
  if (!sags) return null
  return (
    <Tip text="Drawing on the shared cells right now, so it sags every machine on them, Plinky included. Power supply lists everything doing this, and a machine's Supply setting moves it off.">
      <span
        className={styles.rail}
        role="img"
        aria-label="sags the shared rail"
      >
        ↯
      </span>
    </Tip>
  )
}

function Pin({ def, label }: { def: SliderDef; label: string }) {
  const pinned = useStoreSelect(pins, p => p.includes(def.key))
  return (
    <Tip
      text={
        pinned
          ? 'Pinned beside the instruments. Press to take it off the strip.'
          : 'Pins this control to a strip beside the instruments, so it stays in reach while you play.'
      }
    >
      <button
        className={pinned ? styles.pinOn : styles.pin}
        aria-label={pinned ? `unpin ${label}` : `pin ${label}`}
        aria-pressed={pinned}
        onClick={() => togglePin(def.key)}
      >
        {pinned ? '★' : '☆'}
      </button>
    </Tip>
  )
}

// A speed tapped in rather than dialled. Two presses in time are a gap, a gap
// is the answer, and the row follows the hand from there — the same reading the
// MIDI clock takes off arrivals, from the one clock a board always has.
//
// The whole run banks a single step in the walk, the way a slider's whole sweep
// does: arming as the first write goes out means every press after it lands on
// nothing armed, so one ctrl+z puts back the speed you were tapping away from
// rather than the last three presses one at a time.
function Tap({ def, label }: { def: SliderDef; label: string }) {
  const [times, setTimes] = useState<number[]>([])
  const press = () => {
    const run = tapRun(times, performance.now())
    setTimes(run)
    const value = tapValue(def, run)
    if (value !== undefined) {
      if (run.length === 2) engine.armStep()
      engine.set(def.key, value)
    }
  }
  return (
    <Tip
      text={`Sets ${label} by hand: press it in time, twice for a reading and more to sharpen it. Leave it a couple of seconds and the next press starts a fresh count.`}
    >
      <button
        className={styles.action}
        aria-label={`tap ${label}`}
        onClick={() => press()}
      >
        tap
        {times.length > 1 ? (
          <span className={styles.tapCount}>{times.length}</span>
        ) : null}
      </button>
    </Tip>
  )
}

// The bay's end of a row, for the controls one of its four wires can land on:
// the same knob, moving on its own. It was always possible and never findable —
// the wire is in the bay, the lane is one of fifty-four names in a list, and
// nothing on the stage you were standing on said the bay could reach it. The
// button says it, and takes the trip.
//
// Patched, the row says what is on it rather than that something is: a wire off
// the LFO at 0.05 Hz and one at 200 Hz are a sweep and a buzz, and a badge that
// read the same for both would be sending you to the bay to answer a question
// it could answer by standing there. Pressing it unfolds the wire's own
// controls under the row, so the wobble is dialled where you are listening.
//
// Every press is one step in the walk, so a wire soldered by mistake is one
// ctrl+z.
function Mod({
  lane,
  label,
  open,
  onOpen,
}: {
  lane: string
  label: string
  open: boolean
  onOpen: (next: boolean) => void
}) {
  const wire = useBoardValue(c => laneWire(c, lane))
  const reads = useBoardValue(c => laneReads(c, lane))
  const says = useBoardValue(c => laneSays(c, lane))
  const spare = useBoardValue(c => laneHasSpare(c, lane))
  return wire > 0 ? (
    <Tip
      text={`Patch bay wire ${wire} is on this — ${says} — so it moves with your hand off it. Press to ${open ? 'fold the wire away' : 'set the source, the rate and how hard it pushes'}.`}
    >
      <button
        className={styles.modOn}
        aria-expanded={open}
        aria-label={`the bay wire on ${label}`}
        onClick={() => onOpen(!open)}
      >
        ∿ {reads}
        <span className={styles.modCaret}>{open ? '▴' : '▾'}</span>
      </button>
    </Tip>
  ) : spare ? (
    <Tip
      text={`Solders a spare bay wire from the LFO onto ${label}, so it moves on its own — press it again afterwards for the source, the rate and how hard it pushes.`}
    >
      <button
        className={styles.mod}
        aria-label={`put a bay wire on ${label}`}
        onClick={() => {
          engine.armStep()
          engine.writeBoard(solderLane(engine.controls.get(), lane))
          onOpen(true)
        }}
      >
        + mod
      </button>
    </Tip>
  ) : (
    <Tip text="All four of the bay's wires are soldered somewhere else. Unplug one — from the row it is on, or at the patch bay — to put one here.">
      <span className={styles.modFull}>+ mod</span>
    </Tip>
  )
}

// The wire itself, under the row it is on: what it picks up, how hard it
// pushes, and — while it is the bay's own oscillator it picks up — how fast
// that is running.
//
// The rows are the bay's own rows, the same definitions the bay draws, so
// learning one is learning the other and there is no second set of controls to
// keep in step with the first. The one thing said here that the bay does not
// have to say is that its oscillator is one oscillator: a rate dialled on this
// row is the rate of every wire that picks the LFO up.
function ModWire({ lane, label }: { lane: string; label: string }) {
  const wire = useBoardValue(c => laneWire(c, lane))
  const keys = wireKeys(wire)
  const onLfo = useBoardValue(
    c => keys !== undefined && choiceName('mod0Src', c[keys.src]) === 'LFO',
  )
  const shared = useBoardValue(c => bayLfoWires(c) > 1)
  return keys === undefined ? null : (
    <div className={styles.wire}>
      <span className={styles.wireName}>
        Patch bay wire {wire}, on {label}
      </span>
      <ControlSlider def={sliderFor(keys.src)} label="picks up" />
      <ControlSlider def={sliderFor(keys.depth)} label="pushes" />
      {onLfo && (
        <>
          <ControlSlider def={sliderFor('modLfoHz')} label="LFO rate" />
          <ControlSlider def={sliderFor('modLfoShape')} label="LFO shape" />
          {shared && (
            <span className={styles.wireNote}>
              The bay has one oscillator: this rate and shape are every wire
              picking the LFO up, not just this one.
            </span>
          )}
        </>
      )}
      <Tip
        text={`Takes wire ${wire} off ${label}. Where it landed and how hard it was pushing stay on the wire, so + mod puts this patch back rather than a fresh one.`}
      >
        <button
          className={styles.unplug}
          aria-label={`unplug the bay wire on ${label}`}
          onClick={() => {
            engine.armStep()
            engine.writeBoard(unsolderLane(engine.controls.get(), lane))
          }}
        >
          × unplug
        </button>
      </Tip>
    </div>
  )
}

const cssVars = (vars: Record<`--${string}`, string | number>): CSSProperties =>
  vars

// The widest reading any row in a panel can print. Every row in it reserves
// that much, so the tracks all end in the same place; a row whose own reading
// runs longer still fits it.
export function ReserveReadout({
  defs,
  children,
}: {
  defs: readonly SliderDef[]
  children: ReactNode
}) {
  const chars = useMemo(
    () =>
      defs.reduce(
        (w, d) => (d.choices && !d.ordered ? w : Math.max(w, readoutChars(d))),
        0,
      ),
    [defs],
  )
  return (
    <div className={styles.reserve} style={cssVars({ '--reserve': chars })}>
      {children}
    </div>
  )
}

// How much of the travel either side of a split's turn belongs to the turn
// itself. The knob pulls to it under the hand, because two values a hair apart
// across the turn are not a hair apart in what you hear, and a stop you can
// only hit by luck is a stop that isn't there.
const DETENT = 0.02

function pull(def: SliderDef, pos: number): number {
  const split = def.split
  if (!split?.detent) return fromPos(def, pos)
  return Math.abs(pos - toPos(def, split.at)) < DETENT
    ? split.at
    : fromPos(def, pos)
}

function helpWithNormal(def: SliderDef) {
  if (!def.normal) return def.help
  const [lo, hi] = def.normal.map(v => formatValue(def, v))
  if (!def.split)
    return def.normal[0] === def.min
      ? `${def.help} The red line under the track runs past the normal range, above ${hi}.`
      : `${def.help} The red lines under the track run outside the normal range, ${lo} to ${hi}.`
  return def.normal[0] === def.min
    ? `${def.help} The red tick marks the top of the normal range, ${hi}.`
    : `${def.help} The red ticks mark the normal range, ${lo} to ${hi}.`
}

// A point on the travel where the thumb's centre sits, half a thumb in from
// each end of the trough.
const along = (pos: number) =>
  `calc(var(--thumb-size) / 2 + (100% - var(--thumb-size)) * ${pos})`

function PlainTrack({
  def,
  pos,
  stops,
  children,
}: {
  def: SliderDef
  pos: number
  stops?: number
  children: ReactNode
}) {
  const stock = toPos(def, DEFAULT_CONTROLS[def.key])
  const [start, end] = def.normal ? normalEdges(def) : [0, 1]
  return (
    <span
      className={styles.plain}
      style={cssVars({
        '--lo': along(Math.min(pos, stock)),
        '--hi': along(Math.max(pos, stock)),
        '--def': along(stock),
      })}
    >
      {stock > 0 && stock < 1 && (
        <span className={styles.defmark} style={{ left: along(stock) }} />
      )}
      {start > 0 && (
        <span
          className={styles.redline}
          style={{ left: 0, width: along(start) }}
        />
      )}
      {end < 1 && (
        <span
          className={styles.redline}
          style={{ left: along(end), right: 0 }}
        />
      )}
      {stops &&
        Array.from({ length: stops + 1 }, (_, i) => (
          <span
            key={i}
            className={styles.stop}
            style={{ left: along(i / stops) }}
          />
        ))}
      {children}
    </span>
  )
}

// Where a row of picks stops being a row you can read. Up to six, or a longer
// set of short names, the choices are all on screen and taking one is a single
// press; past that they wrap into a paragraph of buttons and the panel turns
// into a wall.
const CHOICES_AS_BUTTONS = 6
const BUTTON_ROW_CHARS = 36

const fitsAsButtons = (choices: readonly string[]) =>
  choices.length <= CHOICES_AS_BUTTONS ||
  choices.join('').length <= BUTTON_ROW_CHARS

// Rough widths in px of a character and of a button's padding, and of the room a
// docked panel leaves a row of picks. A set that fits joins up into one group;
// one that does not wraps into a grid of columns as wide as its longest pick.
const PICK_CHAR_PX = 5
const PICK_PAD_PX = 18
const PICK_ROOM_PX = 245

const pickWidth = (choices: readonly string[]) =>
  Math.max(...choices.map(c => c.length)) * PICK_CHAR_PX + PICK_PAD_PX

const fitsOneLine = (choices: readonly string[]) =>
  choices.reduce((px, c) => px + c.length * PICK_CHAR_PX + PICK_PAD_PX, 0) <=
  PICK_ROOM_PX

// The readout is also a field: click it, type a value in the control's units,
// Enter to take it, Escape to leave it be. Ordered choices have no number to
// type, so their readout stays text.
function Reading({
  def,
  label,
  value,
  children,
}: {
  def: SliderDef
  label: string
  value: number
  children: ReactNode
}) {
  const [typing, setTyping] = useState(false)
  if (def.choices) return children
  if (typing)
    return (
      <input
        className={styles.typed}
        aria-label={`type ${label}`}
        defaultValue={formatValue(def, value)}
        autoFocus
        onFocus={e => e.currentTarget.select()}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = ''
            e.currentTarget.blur()
          }
          e.stopPropagation()
        }}
        onBlur={e => {
          const typed = parseTyped(def, e.currentTarget.value)
          if (typed !== undefined && typed !== value) write(def.key, typed)
          setTyping(false)
        }}
      />
    )
  return (
    <button
      className={styles.typeable}
      aria-label={`type a value for ${label}`}
      onClick={() => setTyping(true)}
    >
      {children}
    </button>
  )
}

// `label` overrides the name the row prints, for a control drawn somewhere its
// own name says nothing: the mixer gathers every machine’s fader, most of them
// called *Level*, so on the desk each one is called the machine it belongs to.
// Everything else about the row is the same row, deliberately — the same
// tooltip, the same double-click back to stock, the same knob it is bound to.
export function ControlSlider({
  def,
  label = def.label,
}: {
  def: SliderDef
  label?: string
}) {
  const value = useControlValue(def.key)
  // Whether the wire on this row is unfolded under it. The row's own state:
  // two rows on the same panel can be open at once, and closing the stage
  // forgets them, which is what a fold on a row should do.
  const [wireOpen, setWireOpen] = useState(false)
  // Whether the knob is under a hand rather than under the arrow keys. The pull
  // to a split's turn belongs to the drag: a key step is smaller than the turn
  // is wide, so a knob that pulled for the keyboard too would be one the
  // keyboard could never walk off the stop.
  const hand = useRef(false)
  const stock = DEFAULT_CONTROLS[def.key]
  const touched = value !== stock
  const action = def.action
  // A hover tip is invisible to anyone who can't read it in the second before
  // it drifts away, so the label is also a button onto the same bubble: click
  // pins it open until you click elsewhere or press Escape.
  const tip = useRef<TipHandle>(null)
  const input = useRef<HTMLInputElement>(null)
  useFineTrack(input, def, def.ordered ? def.max - def.min : undefined)
  const hold = useTouchHold(at =>
    engine.set(
      def.key,
      snapToStep(def, hand.current ? pull(def, at) : fromPos(def, at)),
    ),
  )

  if (def.choices && !def.ordered) {
    const choices = def.choices
    const pick = (i: number) => write(def.key, def.min + i)
    const option = (i: number) => (
      <option key={`${i}${choices[i]}`} value={i}>
        {choices[i]}
      </option>
    )
    return (
      <>
        <div
          className={styles.row}
          data-control={def.key}
          data-chips={def.lane === undefined ? undefined : 1}
        >
          <Tip ref={tip} text={def.help}>
            <span
              className={styles.label}
              onClick={() => tip.current?.toggle()}
            >
              {label}
            </span>
          </Tip>
          <span className={styles.choices}>
            {def.menu || !fitsAsButtons(choices) ? (
              <select
                className={touched ? styles.listOn : styles.list}
                aria-label={label}
                value={Math.round(value) - def.min}
                onChange={e => pick(Number(e.currentTarget.value))}
              >
                {def.groups
                  ? def.groups.map(g => (
                      <optgroup key={g.name} label={g.name}>
                        {g.choices.map(c => option(choices.indexOf(c)))}
                      </optgroup>
                    ))
                  : choices.map((_, i) => option(i))}
              </select>
            ) : fitsOneLine(choices) ? (
              <ToggleButtonGroup
                full
                label={label}
                options={choices}
                value={choices[Math.round(value) - def.min] ?? null}
                onChange={c => pick(choices.indexOf(c))}
              />
            ) : (
              <span
                className={styles.picks}
                style={cssVars({ '--pick-w': `${pickWidth(choices)}px` })}
              >
                {choices.map((c, i) => (
                  <button
                    key={c}
                    className={
                      Math.round(value) - def.min === i
                        ? styles.choiceOn
                        : styles.choice
                    }
                    onClick={() => pick(i)}
                  >
                    {c}
                  </button>
                ))}
              </span>
            )}
            <RailTag def={def} />
          </span>
          <span className={styles.choiceExtras}>
            {def.lane === undefined ? null : (
              <Mod
                lane={def.lane}
                label={label}
                open={wireOpen}
                onOpen={next => setWireOpen(next)}
              />
            )}
            <Bind def={def} />
          </span>
          <Pin def={def} label={label} />
        </div>
        {def.lane === undefined || !wireOpen ? null : (
          <ModWire lane={def.lane} label={label} />
        )}
      </>
    )
  }

  const split = def.split
  const pos = toPos(def, value)
  const stops = def.ordered ? def.max - def.min : undefined
  const chips = [action, def.tap, def.lane].filter(c => c !== undefined).length
  const resolution = stops ?? 1000
  const turn = split ? toPos(def, split.at) : 0
  // Which half of the travel the knob is standing in: below the turn, above it,
  // or on it. Everything the row draws about direction comes off this.
  const way = split ? Math.sign(value - split.at) : 0
  const normal =
    split?.normal === undefined ? undefined : toPos(def, split.normal)

  // The reading in a box cut to the widest thing the panel can print, so a value
  // that grows a character mid-drag does not shove the track it came from.
  const reading = (
    <span
      className={styles.value}
      style={cssVars({ '--chars': readoutChars(def) })}
    >
      {formatValue(def, value)}
    </span>
  )

  const track = (
    <input
      ref={input}
      className={split ? styles.splitTrack : styles.track}
      type="range"
      min={0}
      max={resolution}
      value={Math.round(pos * resolution)}
      // The track is a thousand positions along the travel, or one per
      // choice on an ordered list, which is the wrong thing to read out: what the knob says is its value in its own
      // units, off the same formatter the readout beside it uses. The label
      // is a span rather than a <label> because it also takes a double-click
      // back to stock, so the name has to be given here.
      aria-label={label}
      aria-valuetext={formatValue(def, value)}
      // The whole sweep is one gesture and wants one step in the walk, so it
      // arms here and the first move that changes anything takes it. A held
      // arrow key repeats, and a repeat is the same sweep continuing.
      onPointerDown={e => {
        hand.current = true
        hold.down(e)
        engine.armStep()
      }}
      onPointerMove={hold.move}
      onPointerUp={e => {
        hold.up()
        hand.current = false
        e.currentTarget.blur()
      }}
      onPointerCancel={() => {
        hold.cancel()
        hand.current = false
      }}
      onKeyDown={e => {
        hand.current = false
        if (!e.repeat) engine.armStep()
      }}
      onChange={e => hold.change(Number(e.currentTarget.value) / resolution)}
      onDoubleClick={() => write(def.key, stock)}
    />
  )

  return (
    <>
      <div
        className={split?.names ? styles.rowSplit : styles.row}
        data-control={def.key}
        data-chips={Math.min(chips, 2) || undefined}
      >
        <Tip ref={tip} text={helpWithNormal(def)}>
          <span
            className={styles.label}
            onClick={() => tip.current?.toggle()}
            onDoubleClick={() => write(def.key, stock)}
          >
            {label}
          </span>
        </Tip>
        {split ? (
          <span
            className={styles.split}
            style={cssVars({
              '--turn': `${turn * 100}%`,
              '--way':
                way < 0
                  ? 'color-mix(in srgb, var(--accent) 32%, var(--surface-raised))'
                  : way > 0
                    ? 'var(--accent)'
                    : 'var(--fg3)',
            })}
          >
            {/* The travel drawn as the two things it is: a bed tinted dim
              below the turn and shaded full strength above it, the throw
              filled from the turn out to where the knob is standing rather
              than from the far end, and the turn itself marked. A knob
              sitting a hair the wrong side of the middle now reads as the
              wrong side rather than as nearly nothing. */}
            <span className={styles.bed}>
              <span
                className={styles.throw}
                style={{
                  left: `${Math.min(pos, turn) * 100}%`,
                  width: `${Math.abs(pos - turn) * 100}%`,
                }}
              />
              <span className={styles.turn} />
              {def.normal &&
                normalEdges(def)
                  .filter(edge => edge > 0 && edge < 1)
                  .map(edge => (
                    <span
                      key={edge}
                      className={styles.normalTick}
                      style={{ left: `${edge * 100}%` }}
                    />
                  ))}
              {normal !== undefined && (
                <>
                  <span
                    className={styles.normalBand}
                    style={{
                      left: `${Math.min(turn, normal) * 100}%`,
                      width: `${Math.abs(normal - turn) * 100}%`,
                    }}
                  />
                  <span
                    className={styles.normalTick}
                    style={{ left: `${normal * 100}%` }}
                  />
                </>
              )}
            </span>
            {track}
            {split.names && (
              <span className={styles.ends}>
                <span className={way < 0 ? styles.endBack : styles.end}>
                  ◀ {split.names.below}
                </span>
                <span className={way === 0 ? styles.endMid : styles.end}>
                  {split.names.mid}
                </span>
                <span className={way > 0 ? styles.endFwd : styles.end}>
                  {split.names.above} ▶
                </span>
              </span>
            )}
          </span>
        ) : (
          <PlainTrack def={def} pos={pos} stops={stops}>
            {track}
          </PlainTrack>
        )}
        <span
          className={
            pastNormal(def, value)
              ? styles.readoutOver
              : way < 0
                ? styles.readoutBack
                : way > 0
                  ? styles.readoutFwd
                  : touched
                    ? styles.readoutTouched
                    : styles.readout
          }
        >
          <Reading def={def} label={label} value={value}>
            {reading}
          </Reading>
          <RailTag def={def} />
        </span>
        <span className={styles.extras}>
          {touched ? (
            <Tip
              text={`Off stock — click to put it back to ${formatValue(def, stock)}, or double-click the track.`}
            >
              <button
                className={styles.revert}
                aria-label={`reset ${label} to ${formatValue(def, stock)}`}
                onClick={() => write(def.key, stock)}
              >
                <span className={styles.mark}>↺</span>
              </button>
            </Tip>
          ) : (
            <span className={styles.markIdle}>↺</span>
          )}
          {action && (
            <Tip text={action.title}>
              <button
                className={styles.action}
                onClick={() =>
                  write(
                    def.key,
                    snapToStep(def, action.value(engine.controls.get(), def)),
                  )
                }
              >
                {action.label}
              </button>
            </Tip>
          )}
          {def.tap === undefined ? null : <Tap def={def} label={label} />}
          {def.lane === undefined ? null : (
            <Mod
              lane={def.lane}
              label={label}
              open={wireOpen}
              onOpen={next => setWireOpen(next)}
            />
          )}
          <Bind def={def} />
        </span>
        <Pin def={def} label={label} />
      </div>
      {def.lane === undefined || !wireOpen ? null : (
        <ModWire lane={def.lane} label={label} />
      )}
    </>
  )
}
