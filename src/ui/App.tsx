import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'

import { DEFAULT_CONTROLS } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { FromThePad } from '../lab/KeptBoard.tsx'
import { play } from '../lab/open.ts'
import { PlayView } from '../lab/PlayView.tsx'
import { followHash, toBench, toPlay } from '../lab/visit.ts'
import { pocketUrl, siteRoot } from '../site/paths.ts'
import { AboutDialog } from './AboutDialog.tsx'
import { SignInButton, SignOutRow } from './Account.tsx'
import { ActivityPanel } from './ActivityPanel.tsx'
import styles from './App.module.css'
import { linkArc } from './arcLink.ts'
import { BodyPad } from './BodyPad.tsx'
import { ChainMap } from './ChainMap.tsx'
import { GROUPS } from './controls/index.ts'
import { useStoreValue } from './ControlsContext.ts'
import { useDrumKeys } from './drumKeys.ts'
import { farBoard } from './farBoard.ts'
import { add, clearAdded } from './fitted.ts'
import { HuntDialog } from './HuntDialog.tsx'
import { Instruments } from './Instruments.tsx'
import { isTyping, pressesSpace } from './isTyping.ts'
import { remapOpen } from './keymap.ts'
import { KeysDialog } from './KeysDialog.tsx'
import { listView, setStageDrawings, stageDrawings } from './listView.ts'
import { useCoarse } from './measure.ts'
import { Menu } from './Menu.tsx'
import { menuItem } from './menuItems.ts'
import { midi } from './midi.ts'
import { MidiButton, MidiMenuItem, MidiSheet } from './MidiPanel.tsx'
import { morphSetting, setMorph } from './morph.ts'
import { forgetStaleStage, openStage } from './openStage.ts'
import { read, write } from './persist.ts'
import { PinnedStrip } from './PinnedStrip.tsx'
import { Presets } from './PresetRow.tsx'
import { presetNameFor } from './presets/index.ts'
import { pickBoard } from './quiet.ts'
import { aimAt } from './reveal.ts'
import { watchRinging } from './ringing.ts'
import { SavedVoices } from './SavedVoices.tsx'
import { OpenGroup } from './Section.tsx'
import {
  boardFrom,
  boardFromUrl,
  boardHash,
  carryFar,
  farFromHash,
} from './share.ts'
import { PathHint } from './Shelf.tsx'
import { StageList } from './StageList.tsx'
import { resetBoard } from './starterBoard.ts'
import { StartOverlay } from './StartOverlay.tsx'
import { dragging } from './tapeDrop.ts'
import { Tip } from './Tip.tsx'
import { ToggleButtonGroup } from './ToggleButtonGroup.tsx'
import { ArcReadout, DriftBack, TopRow } from './TopRow.tsx'
import { Transport } from './Transport.tsx'
import { useBoardUrl } from './useBoardUrl.ts'
import { useCurrentSession } from './useCurrentSession.ts'
import { useSavedVoices } from './useSavedVoices.ts'
import { useSyncedPrefs } from './useSyncedPrefs.ts'
import { view } from './view.ts'
import { suggestVoiceName, type SavedVoice } from './voiceModel.ts'
import { WhySignInDialog } from './WhySignInDialog.tsx'
import { HELD } from './wildRide.ts'

import type { CloudUser } from './cloud.ts'

const PRESETS_KEY = 'bender.presetsShown'

function AppMenu({
  signedIn,
  coarse,
  onWhy,
  onMidi,
  user,
  onSignOut,
}: {
  signedIn: boolean
  coarse: boolean
  onWhy: () => void
  onMidi: () => void
  user: CloudUser | null
  onSignOut: () => void
}) {
  const [open, setOpen] = useState(false)
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const drawings = useStoreValue(stageDrawings)
  const pick = (then: () => void) => () => {
    setOpen(false)
    then()
  }
  return (
    <>
      <Tip text="The simple version, computer keys and the rest of the settings.">
        <button
          ref={setButton}
          className={styles.menuBtn}
          aria-label="menu"
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          ☰
        </button>
      </Tip>
      {open && (
        <Menu
          anchor={button}
          toggle={button}
          role="menu"
          onClose={() => setOpen(false)}
        >
          {signedIn || (
            <button
              role="menuitem"
              className={menuItem(false)}
              onClick={pick(onWhy)}
            >
              why sign in?
            </button>
          )}
          <button
            role="menuitem"
            className={menuItem(false)}
            onClick={() => {
              window.location.href = `${pocketUrl}${window.location.hash}`
            }}
          >
            simple version
          </button>
          {coarse || (
            <button
              role="menuitem"
              className={menuItem(false)}
              onClick={pick(() => remapOpen.set(true))}
            >
              computer keys
            </button>
          )}
          <MidiMenuItem className={menuItem(false)} onPick={pick(onMidi)} />
          <button
            role="menuitem"
            className={menuItem(false)}
            onClick={pick(() => setStageDrawings(!drawings))}
          >
            {drawings ? 'hide stage diagrams' : 'show stage diagrams'}
          </button>
          {user === null || (
            <SignOutRow user={user} onSignOut={pick(onSignOut)} />
          )}
        </Menu>
      )}
    </>
  )
}

const boardQuery = () =>
  boardHash(window.location.hash, engine.controls.get(), farBoard.get())

const copyLink = (query: string) => {
  const { origin, pathname } = window.location
  return navigator.clipboard
    .writeText(`${origin}${pathname}#${query}`)
    .then(() => true)
    .catch(() => false)
}

const faultText = (count: number, stage: string) =>
  `bug: ${stage === 'chain' ? 'the board' : stage} went non-finite and was reset${count > 1 ? ` (${count} blocks)` : ''}`

async function onDrop(e: DragEvent) {
  e.preventDefault()
  dragging.set(false)
  const file = e.dataTransfer.files[0]
  if (file) await engine.loadSample(file)
}

const Notice = (props: { role?: 'alert' | 'status'; children: string }) => (
  <p className={styles.notice} role={props.role}>
    {props.children}
  </p>
)

const VIEWS = ['play', 'bench'] as const

export function App(props: { openedFromLink?: boolean }) {
  const at = useStoreValue(view)
  const running = useStoreValue(engine.running)
  const fault = useStoreValue(engine.fault)
  const sampleError = useStoreValue(engine.sampleError)
  const stageFaults = useStoreValue(engine.stageFaults)
  const remapping = useStoreValue(remapOpen)
  const coarse = useCoarse()
  const board = useRef<HTMLElement>(null)
  const open = useStoreValue(openStage)
  const [showMidi, setShowMidi] = useState(false)
  const setOpen = openStage.set
  const openGroup = GROUPS.find(g => g.name === open)
  const show = (name: string | null) => {
    // The stage opens on the board, which the MIDI view stands in for.
    setShowMidi(false)
    if (name) {
      toBench()
      add([name])
    }
    setOpen(name)
  }
  const toggle = (name: string) => show(open === name ? null : name)
  const listed = useStoreValue(listView)
  const morphSeconds = useStoreValue(morphSetting)
  useEffect(forgetStaleStage, [])
  const drifting = useStoreValue(engine.drifting)
  const [landed, setLanded] = useState(false)
  const dismissLanded = useCallback(() => setLanded(false), [])
  const [showStart, setShowStart] = useState(!!props.openedFromLink)
  const [showAbout, setShowAbout] = useState(false)
  const [why, setWhy] = useState<{ pending: string | null } | null>(null)
  const [presetsShown, setPresetsShown] = useState(
    () => read(PRESETS_KEY) === '1',
  )
  const showPresets = (shown: boolean) => {
    toBench()
    setPresetsShown(shown)
    write(PRESETS_KEY, shown ? '1' : '0')
  }

  const lib = useSavedVoices()
  const libUid = lib.user?.uid ?? null
  // Signed in covers an account still being restored and one whose list
  // failed to load.
  const signedIn = lib.user !== null || lib.status === 'loading'

  const suggestName = () =>
    suggestVoiceName(
      lib.voices,
      lib.lastName ?? presetNameFor(engine.controls.get()) ?? 'my voice',
    )

  const morphToQuery = (query: string) => {
    const patch = boardFromUrl('', `#${query}`)
    if (patch !== null) {
      const now = engine.controls.get()
      pickBoard(boardFrom(patch, now), morphSeconds)
      // A voice with no end of its own is a place to start the arc from.
      const far = farFromHash(query, now)
      if (far) farBoard.set(far)
    }
  }
  const recall = (voice: SavedVoice) => {
    morphToQuery(voice.query)
    lib.markRecalled(voice.name)
  }
  const openVoice = (voice: SavedVoice) => {
    window.location.hash = carryFar(voice.query, farBoard.get())
    lib.markRecalled(voice.name)
  }

  useEffect(() => engine.autostart(), [])
  useEffect(() => engine.holdTabWhileRecording(), [])
  useEffect(() => midi.letGoOnPageHide(), [])
  useEffect(linkArc, [])
  useEffect(watchRinging, [])
  useBoardUrl(at === 'bench')
  useEffect(() => {
    window.addEventListener('hashchange', followHash)
    return () => window.removeEventListener('hashchange', followHash)
  }, [])
  useCurrentSession(libUid)
  useSyncedPrefs(libUid)
  useDrumKeys()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey)
        return
      // The pad has its own.
      if (view.get() === 'play') return
      if (e.defaultPrevented || isTyping(e.target) || pressesSpace(e.target))
        return
      e.preventDefault()
      engine.toggleRun()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Before the views' own space, and over a focused button: the way out has to
  // work from anywhere but a text box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !e.shiftKey || isTyping(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) engine.hush()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const askSave = () => {
    const name = suggestName()
    if (lib.saveVoice(name, boardQuery()) === 'needs-auth')
      setWhy({ pending: name })
  }

  const save = useRef(() => {})
  // oxlint-disable-next-line react/refs -- the keydown listener reads the latest save handler through this ref
  save.current = askSave

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() !== 's' ||
        !(e.ctrlKey || e.metaKey) ||
        e.shiftKey ||
        isTyping(e.target)
      )
        return
      e.preventDefault()
      save.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey)) return
      if (isTyping(e.target)) return
      e.preventDefault()
      if (e.shiftKey) engine.redo(morphSeconds)
      else engine.undo(morphSeconds)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [morphSeconds])

  const openArc = (from: HTMLElement) => {
    // The arc's controls are on the board, which the MIDI view
    // stands in for.
    toBench()
    setShowMidi(false)
    const { arcDepth, arcShape } = engine.controls.get()
    engine.armStep()
    engine.patch({
      ...(arcDepth <= 0 && { arcDepth: farBoard.get() ? 1 : 0.7 }),
      ...(Math.round(arcShape) === HELD && {
        arcShape: DEFAULT_CONTROLS.arcShape,
      }),
    })
    openStage.set('Output')
    aimAt('arcDepth', from)
  }

  return (
    <div
      className={styles.app}
      onDragOver={e => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) dragging.set(true)
      }}
      onDragLeave={e => {
        if (
          !e.currentTarget.contains(
            e.relatedTarget instanceof Node ? e.relatedTarget : null,
          )
        )
          dragging.set(false)
      }}
      onDrop={e => void onDrop(e)}
    >
      <button className={styles.skip} onClick={() => board.current?.focus()}>
        skip to the board
      </button>

      <div className={styles.body} data-view={at}>
        <div className={styles.transport}>
          <Transport
            onRun={() => (at === 'play' ? play() : engine.toggleRun())}
            scope={at === 'bench'}
            wildFolds={at === 'play'}
            notice={
              fault !== '' ? (
                <Notice role="alert">{fault}</Notice>
              ) : !running ? (
                <Notice>
                  {`${coarse ? 'Tap' : 'Click'} to power on, then play the keys or pads. It gets loud and harsh: start with the volume low.`}
                </Notice>
              ) : sampleError !== '' ? (
                <Notice role="alert">{sampleError}</Notice>
              ) : stageFaults.count > 0 ? (
                <Notice role="status">
                  {faultText(stageFaults.count, stageFaults.stage)}
                </Notice>
              ) : null
            }
          >
            <ToggleButtonGroup
              label="view"
              options={VIEWS}
              value={at}
              large
              solid
              tips={{
                play: 'One pad over the whole scope, on this board or on a combination’s.',
                bench: 'Every machine, pedal and setting of this board.',
              }}
              onChange={v => (v === 'play' ? toPlay() : toBench())}
            />
          </Transport>
        </div>
        <main className={styles.left}>
          {at === 'play' ? (
            <PlayView />
          ) : (
            <>
              {presetsShown && (
                <Presets
                  morphSeconds={morphSeconds}
                  onClose={() => showPresets(false)}
                />
              )}
              <FromThePad />
              <PinnedStrip />
              <Instruments seconds={morphSeconds} onOpen={show} />
              <BodyPad onOpen={show} />
            </>
          )}
        </main>

        <div className={styles.side}>
          <header className={styles.header}>
            <div className={styles.titleRow}>
              <Tip text="What this is, where the docs and the source are, and which build you are on.">
                <button
                  className={styles.brand}
                  onClick={() => setShowAbout(true)}
                >
                  <img
                    className={styles.brandMark}
                    src={`${siteRoot}favicon.svg`}
                    alt=""
                  />
                  <span className={styles.wordmark}>bender</span>
                </button>
              </Tip>
              <div className={styles.chrome}>
                <DriftBack seconds={morphSeconds} />
                <ArcReadout onPress={openArc} />
                <MidiButton
                  open={showMidi}
                  onToggle={() => {
                    toBench()
                    setShowMidi(o => !o)
                  }}
                />
                {at === 'bench' && (
                  <SignInButton
                    user={lib.user}
                    status={lib.status}
                    onSignIn={lib.signIn}
                  />
                )}
                <AppMenu
                  signedIn={signedIn}
                  coarse={coarse}
                  onWhy={() => setWhy({ pending: null })}
                  onMidi={() => {
                    toBench()
                    setShowMidi(true)
                  }}
                  user={lib.user}
                  onSignOut={lib.signOut}
                />
              </div>
            </div>
            <TopRow
              short={at === 'play'}
              seconds={morphSeconds}
              drifting={drifting}
              onSetMorph={setMorph}
              onLanded={setLanded}
              presetsShown={presetsShown}
              onTogglePresets={() => showPresets(!presetsShown)}
              saveFlash={lib.flash?.kind}
              signedIn={signedIn}
              onSave={askSave}
              onCopyLink={() => copyLink(boardQuery())}
              onReset={() => {
                clearAdded()
                resetBoard(morphSeconds)
              }}
              onArc={openArc}
              savedCount={lib.status === 'ready' ? lib.voices.length : null}
              voices={
                <SavedVoices
                  voices={lib.voices}
                  recent={lib.recent}
                  onRecallSession={s => morphToQuery(s.query)}
                  onOpenSession={s => {
                    window.location.hash = s.query
                  }}
                  suggestName={suggestName}
                  onSave={name => lib.saveVoice(name, boardQuery())}
                  onRecall={recall}
                  onOpen={openVoice}
                  onDelete={lib.deleteVoice}
                  onCopyLink={voice => copyLink(voice.query)}
                  error={lib.error}
                />
              }
            />
          </header>
          <aside
            ref={board}
            tabIndex={-1}
            className={styles.panel}
            aria-label="the board"
          >
            <HuntDialog landed={landed} onDismiss={dismissLanded} />

            {showStart && <StartOverlay onClose={() => setShowStart(false)} />}

            {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}

            {remapping && <KeysDialog onClose={() => remapOpen.set(false)} />}

            {why && (
              <WhySignInDialog
                pendingName={why.pending}
                onClose={() => {
                  setWhy(null)
                  lib.dropPending()
                }}
                onSignIn={() => {
                  setWhy(null)
                  lib.signIn()
                }}
                onCopyLink={() => copyLink(boardQuery())}
              />
            )}

            {at === 'play' ? null : showMidi ? (
              <MidiSheet onClose={() => setShowMidi(false)} />
            ) : listed ? (
              <StageList seconds={morphSeconds} />
            ) : (
              <>
                <ChainMap open={open} onOpen={toggle} seconds={morphSeconds} />
                {openGroup ? (
                  <OpenGroup
                    key={openGroup.name}
                    group={openGroup}
                    onClose={() => setOpen(null)}
                    seconds={morphSeconds}
                  />
                ) : (
                  <PathHint />
                )}
              </>
            )}
          </aside>
        </div>
      </div>
      <ActivityPanel />
    </div>
  )
}
