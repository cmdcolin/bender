import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { sliderFor } from './controls/index.ts'
import { useControlValue, useStoreValue } from './ControlsContext.ts'
import { RecorderMore } from './RecorderMore.tsx'
import { ringing } from './ringing.ts'
import { Scope } from './Scope.tsx'
import { formatValue, fromPos, toPos } from './slider-scale.ts'
import { SpeakerMark } from './SpeakerMark.tsx'
import { Tip } from './Tip.tsx'
import { useTouchHold } from './touchHold.ts'
import styles from './Transport.module.css'
import { WildFader } from './WildFader.tsx'

import type { CSSProperties, ReactNode } from 'react'

const GAIN = sliderFor('outGain')
const TRAVEL = 1000

const cssVars = (vars: Record<`--${string}`, string>): CSSProperties => vars

function clock(seconds: number): string {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function Run({ onRun }: { onRun: () => void }) {
  const song = useStoreValue(engine.songPlaying)
  const drums = useStoreValue(engine.drumsPlaying)
  const going = song || drums
  return (
    <Tip
      text={
        going
          ? 'Stops the tune and the kit (space). Shift+space silences a board that rings on.'
          : 'Starts whatever last ran, or the kit (space).'
      }
    >
      <button
        className={going ? styles.runOn : styles.run}
        aria-label={going ? 'stop' : 'play'}
        aria-keyshortcuts="Space"
        onClick={onRun}
      >
        {going ? '■' : '▶'}
      </button>
    </Tip>
  )
}

function Rec() {
  const recording = useStoreValue(engine.recording)
  const seconds = useStoreValue(engine.recSeconds)
  const stems = useStoreValue(engine.recStems)
  return (
    <div className={styles.split} role="group" aria-label="recorder">
      <Tip
        text={
          recording
            ? 'Stops the take and saves it.'
            : stems
              ? 'Records everything you hear from now until you stop, plus every source on its own — stopping saves the lot.'
              : 'Records everything you hear, the whole session, from now until you stop — stopping saves it as a wav.'
        }
      >
        <button
          className={recording ? styles.recOn : styles.rec}
          aria-label={
            recording ? 'stop and save' : stems ? 'record stems' : 'record wav'
          }
          aria-pressed={recording}
          onClick={() =>
            recording ? engine.stopRecording() : engine.startRecording()
          }
        >
          <span className={styles.lamp} aria-hidden="true" />
          {recording ? (
            <span role="timer" aria-label="take time">
              {clock(seconds)}
            </span>
          ) : (
            <span>rec</span>
          )}
        </button>
      </Tip>
      <RecorderMore recording={recording} recStems={stems} />
    </div>
  )
}

function Volume() {
  const gain = useControlValue('outGain')
  const muted = useStoreValue(engine.muted)
  const rings = useStoreValue(ringing) && !muted
  const hold = useTouchHold(to =>
    engine.set('outGain', Math.round(fromPos(GAIN, to) * 2) / 2),
  )
  const at = toPos(GAIN, gain)
  const stock = toPos(GAIN, DEFAULT_CONTROLS.outGain)
  const reading = formatValue(GAIN, gain)
  return (
    <div className={styles.volume}>
      <Tip
        text={
          muted
            ? 'The speakers are off. Press to hear the board again.'
            : rings
              ? 'The tune and the kit have stopped and the board sounds by itself. Silences it until you play again (shift+space).'
              : 'Silences everything at once and leaves the board as it is.'
        }
      >
        <button
          className={
            muted ? styles.mutedOn : rings ? styles.ringing : styles.mute
          }
          aria-label={rings ? 'still sounding: silence it' : 'mute everything'}
          aria-pressed={muted}
          aria-keyshortcuts="Shift+Space"
          onClick={() => (rings ? engine.hush() : engine.setMuted(!muted))}
        >
          <SpeakerMark muted={muted} />
          {rings && 'silence'}
        </button>
      </Tip>
      <Tip text="The volume of the whole board. Double-click for 0 dB.">
        <input
          type="range"
          className={styles.gain}
          aria-label="volume"
          aria-valuetext={reading}
          min={0}
          max={TRAVEL}
          value={Math.round(at * TRAVEL)}
          style={cssVars({
            '--lo': `${Math.min(at, stock) * 100}%`,
            '--hi': `${Math.max(at, stock) * 100}%`,
            '--def': `${stock * 100}%`,
          })}
          onPointerDown={e => {
            hold.down(e)
            engine.armStep()
          }}
          onPointerMove={hold.move}
          onPointerUp={e => {
            hold.up()
            e.currentTarget.blur()
          }}
          onPointerCancel={hold.cancel}
          onKeyDown={e => {
            if (!e.repeat) engine.armStep()
          }}
          onChange={e => hold.change(Number(e.target.value) / TRAVEL)}
          onDoubleClick={() => engine.set('outGain', DEFAULT_CONTROLS.outGain)}
        />
      </Tip>
      <span className={styles.reading}>{reading}</span>
    </div>
  )
}

/** Run, record, calm to wild, the volume and the scope, over whatever view is up,
    each in the same place in both. A view with
    a scope of its own leaves this one out. `notice` lies over it. */
export function Transport({
  onRun,
  scope = true,
  wildFolds = false,
  notice,
  children,
}: {
  onRun: () => void
  scope?: boolean
  /** Leaves the calm-to-wild fader out while the board is calm. */
  wildFolds?: boolean
  notice?: ReactNode
  children?: ReactNode
}) {
  const recError = useStoreValue(engine.recError)
  const recNote = useStoreValue(engine.recNote)
  return (
    <div className={styles.bar} role="group" aria-label="transport">
      {children}
      <Run onRun={onRun} />
      <Rec />
      {/* Last where it comes and goes, so it moves nothing beside it. */}
      {wildFolds || <WildFader />}
      <Volume />
      {wildFolds && <WildFader folds />}
      <div className={styles.screen}>
        {scope && <Scope className={styles.scope} />}
        {notice}
      </div>
      {recError && (
        <p className={styles.error} role="alert">
          the take was not saved: {recError}
        </p>
      )}
      {recNote && (
        <p className={styles.note} role="status">
          {recNote}
        </p>
      )}
    </div>
  )
}
