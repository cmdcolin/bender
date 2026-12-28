import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'

import { DEFAULT_CONTROLS, type Controls } from '../controls.ts'
import { engine } from '../engine/engine.ts'
import { JACK_KEYS } from '../jacks.ts'
import { isPedal } from '../pedals.ts'
import { AmpPathDiagram } from './AmpPathDiagram.tsx'
import { bench } from './bench.ts'
import { INSTRUMENTS } from './bench.ts'
import { useBenchFaces } from './benchFaces.ts'
import { isBend } from './bendChain.ts'
import { groupAnchor } from './chain-map.ts'
import {
  groupKeys,
  SLIDER_BY_KEY,
  type Group,
  type SliderDef,
} from './controls/index.ts'
import { intoOf } from './controls/jacks.ts'
import { useBoardValue, useStoreValue } from './ControlsContext.ts'
import { MuteCap } from './DeviceVerbs.tsx'
import { foldDrawing, zoomFor } from './drawingFor.tsx'
import { FeedbackLoops } from './FeedbackLoops.tsx'
import { firstLook, markLooked } from './firstLook.ts'
import { FmChipDiagram } from './FmChipDiagram.tsx'
import { Fold } from './Fold.tsx'
import { FoldDrawing } from './foldDrawings.tsx'
import {
  DRAWN_ROWS,
  hostedBy,
  isHosted,
  STAGE_DRAWINGS,
  type Verbs,
} from './foldHosting.ts'
import { FourTrack } from './FourTrack.tsx'
import { HeadingMenu } from './HeadingMenu.tsx'
import { JackCap } from './JackCap.tsx'
import { listView, stageDrawings, VIEWS } from './listView.ts'
import { useMicOn } from './micLive.ts'
import { MicError, MicPatch } from './MicPatch.tsx'
import { Mixer } from './Mixer.tsx'
import { LeadPathDiagram, MonoPathDiagram } from './MonoPathDiagram.tsx'
import { MonoRoll } from './MonoRoll.tsx'
import { wasAsked } from './openStage.ts'
import { OrderRack } from './OrderRack.tsx'
import { PatchBay } from './PatchBay.tsx'
import { usePatched } from './patched.ts'
import { PcmKeysDiagram } from './PcmKeysDiagram.tsx'
import { PhraseBox } from './PhraseBox.tsx'
import { cutsFor } from './presets/index.ts'
import { layout } from './quiet.ts'
import { scrollIntoPanel, useOnAim } from './reveal.ts'
import { useStanding } from './rollBack.ts'
import { rowShown } from './rowShown.ts'
import styles from './Section.module.css'
import { ControlSlider, ReserveReadout } from './Slider.tsx'
import { slidersFirst } from './slidersFirst.ts'
import { isMute, levelOf, muteOf } from './stageLevels.ts'
import { formerName } from './stageNames.ts'
import { BoxVerbs, PartVerbs, Rigs, StageShuffle } from './StageVerbs.tsx'
import { SupplyReading } from './SupplyReading.tsx'
import { TapeLoopDiagram } from './TapeLoopDiagram.tsx'
import { TapePathDiagram } from './TapePathDiagram.tsx'
import { Tip } from './Tip.tsx'
import { ToggleButtonGroup } from './ToggleButtonGroup.tsx'
import { TriggerPatch } from './TriggerPatch.tsx'
import { TuneRoll } from './TuneRoll.tsx'

const ROWS_BY_GROUP = new Map<string, SliderDef[]>()

// The rows whose readouts share a width. The jack's own key is left out: the
// cap in the header draws it, and its readout can name every line at once.
function panelRows(group: Group): SliderDef[] {
  let rows = ROWS_BY_GROUP.get(group.name)
  if (!rows) {
    const jack = intoOf(group.name)
    rows = groupKeys(group)
      .filter(key => key !== jack)
      .map(key => SLIDER_BY_KEY.get(key))
      .filter(def => def !== undefined)
    ROWS_BY_GROUP.set(group.name, rows)
  }
  return rows
}

const useShownKeys = (defs: SliderDef[]): Set<string> =>
  new Set(
    useBoardValue(c =>
      defs
        .filter(d => rowShown(d, c))
        .map(d => d.key)
        .join(','),
    ).split(','),
  )

interface Part {
  name: string | null
  sliders: SliderDef[]
}

function parts(group: Group): Part[] {
  const out: Part[] = []
  for (const def of group.sliders) {
    if ((group.lead ?? []).includes(def.key)) continue
    if ((group.handled ?? []).includes(def.key)) continue
    if (isMute(def.key) || JACK_KEYS.has(def.key)) continue
    const name = def.part ?? null
    const last = out[out.length - 1]
    const into =
      name === null
        ? last?.name === null
          ? last
          : undefined
        : out.find(p => p.name === name)
    if (into) into.sliders.push(def)
    else out.push({ name, sliders: [def] })
  }
  return out
}

const movedIn = (sliders: SliderDef[], c: Controls) =>
  sliders.filter(d => c[d.key] !== DEFAULT_CONTROLS[d.key]).length

function PartFold({
  name,
  rows,
  group,
  hosted,
  seconds,
  listed,
  startOpen,
}: {
  name: string
  rows: SliderDef[]
  hosted: SliderDef[]
  group: Group
  seconds: number
  listed: boolean
  startOpen: boolean
}) {
  const own = useBoardValue(c => movedIn(rows, c))
  const moved = useBoardValue(c => movedIn([...rows, ...hosted], c))
  const cuts = cutsFor(group.name, name)
  const standing = useStanding(cuts)
  const hostedCuts = hostedBy(group.name, name).flatMap(part =>
    cutsFor(group.name, part),
  )
  const hostedStanding = useStanding(hostedCuts)
  const badge = standing || hostedStanding
  const says = badge || (moved > 0 ? `${moved} moved` : undefined)
  const caution = group.caution?.part === name ? group.caution.text : null
  const [open, setOpen] = useState(startOpen)
  useOnAim(key => {
    if ([...rows, ...hosted].some(d => d.key === key)) setOpen(true)
  })
  return (
    <Fold name={name} badge={says} open={open} onToggle={setOpen}>
      {caution && <p className={styles.caution}>{caution}</p>}
      <PartVerbs
        cuts={cuts}
        group={group}
        part={name}
        rows={rows}
        moved={own}
        standing={standing}
        seconds={seconds}
      />
      {!listed && (
        <FoldDrawing
          group={group.name}
          part={name}
          verbs={verbsFor(group, seconds)}
        />
      )}
      {(listed || !DRAWN_ROWS.has(`${group.name}|${name}`)) &&
        slidersFirst(rows).map(def => (
          <ControlSlider key={def.key} def={def} />
        ))}
    </Fold>
  )
}

const verbsFor =
  (group: Group, seconds: number): Verbs =>
  part => <BoxVerbs group={group} part={part} seconds={seconds} />

type EditorKind = NonNullable<Group['editor']>['kind']

const PANELS: Partial<Record<EditorKind, ComponentType>> = {
  mixer: Mixer,
  feedback: FeedbackLoops,
  order: OrderRack,
  patch: PatchBay,
  trigger: TriggerPatch,
  supply: SupplyReading,
  mic: MicPatch,
  loops: FourTrack,
  phrase: PhraseBox,
}

const BARE_DRAWINGS: Partial<Record<EditorKind, ComponentType>> = {
  tapeLoop: TapeLoopDiagram,
  tapePath: TapePathDiagram,
  ampPath: AmpPathDiagram,
}

const PATH_DRAWINGS = {
  fm: FmChipDiagram,
  pcm: PcmKeysDiagram,
  monoPath: MonoPathDiagram,
  leadPath: LeadPathDiagram,
} as const

const isPathKind = (kind?: string): kind is keyof typeof PATH_DRAWINGS =>
  kind !== undefined && kind in PATH_DRAWINGS

function Lead({ group }: { group: Group }) {
  const keys = group.lead ?? []
  const rows = group.sliders.filter(def => keys.includes(def.key))
  const visible = useShownKeys(rows)
  return (
    <>
      {rows
        .filter(def => visible.has(def.key))
        .map(def => (
          <ControlSlider key={def.key} def={def} />
        ))}
    </>
  )
}

function Rows({
  group,
  seconds,
  listed,
  editor,
  boxed,
}: {
  group: Group
  seconds: number
  listed: boolean
  editor?: ReactNode
  boxed: boolean
}) {
  const blocks = parts(group)
  const drawn = listed ? undefined : STAGE_DRAWINGS[group.name]
  const visible = useShownKeys(group.sliders)
  const hostedRows = (name: string) =>
    (listed ? [] : blocks)
      .filter(
        b => b.name !== null && hostedBy(group.name, name).includes(b.name),
      )
      .flatMap(b => b.sliders.filter(d => visible.has(d.key)))
  const [startOpen] = useState(
    () =>
      new Set(
        blocks
          .filter(
            b =>
              b.name !== null &&
              (!(group.folded ?? []).includes(b.name) ||
                movedIn(
                  [...b.sliders, ...hostedRows(b.name)],
                  engine.controls.get(),
                ) > 0),
          )
          .map(b => b.name),
      ),
  )
  return (
    <>
      {blocks.map(({ name, sliders }, i) => {
        const rows = sliders.filter(d => visible.has(d.key))
        if (drawn && name === drawn)
          return i !== blocks.findIndex(b => b.name === drawn) ? null : (
            <FoldDrawing
              key={name}
              group={group.name}
              part={name}
              editor={editor}
              verbs={verbsFor(group, seconds)}
            />
          )
        if ((drawn || boxed) && name === null) return null
        if (name === null)
          return slidersFirst(rows).map(def => (
            <ControlSlider key={def.key} def={def} />
          ))
        if (!listed && isHosted(group.name, name)) return null
        if (rows.length === 0) return null
        return (
          <PartFold
            key={name}
            name={name}
            rows={rows}
            hosted={hostedRows(name)}
            group={group}
            seconds={seconds}
            listed={listed}
            startOpen={startOpen.has(name)}
          />
        )
      })}
    </>
  )
}

/** Whether the stage has a face on the bench, which carries its mute. */
function useFaceShown(stage: string) {
  const { shows } = useBenchFaces()
  const { pedals, bends } = useStoreValue(bench)
  // A face the board leaves silent is folded to its name.
  const { quiet } = useStoreValue(layout)
  const names: readonly string[] = INSTRUMENTS
  return (
    !quiet.includes(stage) &&
    (names.includes(stage)
      ? shows(stage)
      : pedals.includes(stage) || bends.includes(stage))
  )
}

// What a stage is muted, mic'd or patched into, in words, so it says so with
// its menu shut.
function StageState({ group, muteHere }: { group: Group; muteHere: boolean }) {
  const { name } = group
  const mute = muteOf(name)
  const level = levelOf(name)
  const muted = useBoardValue(
    c =>
      (mute !== undefined && c[mute] > 0.5) ||
      (level !== undefined && c[level] <= 0),
  )
  const mic = useMicOn(name).length > 0
  const micOpen = useStoreValue(engine.micOn) && group.editor?.kind === 'mic'
  const patched = usePatched(name)
  const says = [
    muteHere && muted && (isPedal(name) || isBend(name) ? 'bypassed' : 'muted'),
    mic && 'mic in',
    micOpen && 'mic open',
    patched && (intoOf(name) ? `into ${patched}` : `${patched} patched in`),
  ]
    .filter(Boolean)
    .join(', ')
  return says ? (
    <span className={styles.state} title={says}>
      {says}
    </span>
  ) : null
}

export function OpenGroup({
  group,
  onClose,
  seconds,
  stacked = false,
}: {
  group: Group
  onClose: () => void
  seconds: number
  stacked?: boolean
}) {
  const shownEditors = useStoreValue(bench)
  const listedPanel = useStoreValue(listView)
  const drawnStages = useStoreValue(stageDrawings)
  const listedEverywhere = listedPanel || !drawnStages
  const [here, setHere] = useState<{ everywhere: boolean; listed: boolean }>()
  const listed =
    here?.everywhere === listedEverywhere ? here.listed : listedEverywhere
  const kind = group.editor?.kind
  const drawable = useMemo(
    () =>
      group.name in STAGE_DRAWINGS ||
      isPathKind(kind) ||
      (kind !== undefined && kind in BARE_DRAWINGS) ||
      group.sliders.some(d => d.part && foldDrawing(group.name, d.part)),
    [group, kind],
  )
  const el = useRef<HTMLDivElement>(null)
  const fresh = useMemo(
    () => !stacked && firstLook(group.name),
    [stacked, group.name],
  )
  const former = formerName(group.name)
  const faced = useFaceShown(group.name)
  // A wire or a search that aims at the mute or the lines needs the cap it
  // names on screen, so the heading takes it back for this opening.
  const [sought, setSought] = useState<string | null>(null)
  useOnAim(key => {
    if (key === muteOf(group.name) || key === intoOf(group.name)) setSought(key)
  })
  useEffect(() => {
    if (fresh) markLooked(group.name)
  }, [fresh, group.name])
  useEffect(() => {
    if (stacked || !wasAsked(group.name)) return undefined
    const raf = requestAnimationFrame(() => {
      if (el.current) scrollIntoPanel(el.current)
    })
    return () => cancelAnimationFrame(raf)
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- scrolls again each time a different stage opens
  }, [group.name, stacked])
  const rigsFirst = kind === 'loops'
  const drawn = !listed && group.name in STAGE_DRAWINGS
  const Panel = kind && PANELS[kind]
  const BareDrawing = !listed && kind ? BARE_DRAWINGS[kind] : undefined
  const PathDrawing =
    !listed && isPathKind(kind) ? PATH_DRAWINGS[kind] : undefined
  const rollBoxed = drawn || Boolean(group.memory && PathDrawing)
  const widget =
    kind === 'roll' && shownEditors.roll && !drawn ? <TuneRoll /> : null
  const rigs = <Rigs group={group} seconds={seconds} />
  return (
    <div
      className={fresh ? styles.firstLook : styles.section}
      ref={el}
      id={groupAnchor(group.name)}
    >
      <div className={styles.header}>
        <span className={styles.title}>
          {group.name}
          {former && <span className={styles.was}> ({former})</span>}
          <StageState group={group} muteHere={faced} />
        </span>
        {group.editor?.kind === 'mic' && <MicError />}
        <span className={styles.trail}>
          {(!faced || (sought !== null && sought === muteOf(group.name))) && (
            <MuteCap stage={group.name} />
          )}
          {sought !== null && sought === intoOf(group.name) && (
            <JackCap stage={group.name} compact />
          )}
          <StageShuffle group={group} seconds={seconds} />
          {drawable && (
            <ToggleButtonGroup
              solid
              label={`${group.name} view`}
              options={VIEWS}
              value={listed ? 'all settings' : 'diagram'}
              onChange={view =>
                setHere({
                  everywhere: listedEverywhere,
                  listed: view === 'all settings',
                })
              }
            />
          )}
          <HeadingMenu
            group={group}
            seconds={seconds}
            onClose={onClose}
            muteHere={faced}
            editor={
              (kind === 'roll' || group.memory) && !rollBoxed
                ? 'roll'
                : kind === 'drums'
                  ? 'grid'
                  : undefined
            }
          />
          {!stacked && (
            <Tip text={`Close ${group.name} — the path stays.`}>
              <button
                className={styles.close}
                onClick={onClose}
                aria-label={`close ${group.name}`}
              >
                ×
              </button>
            </Tip>
          )}
        </span>
      </div>
      <div className={styles.body}>
        <ReserveReadout defs={panelRows(group)}>
          {!drawn && <Lead group={group} />}
          {rigsFirst && rigs}
          {!drawn && widget}
          {Panel && <Panel />}
          {BareDrawing && <BareDrawing />}
          {PathDrawing && (
            <PathDrawing
              zoom={zoomFor(group.name)}
              verbs={verbsFor(group, seconds)}
            />
          )}
          {group.memory && !PathDrawing && shownEditors.roll && <MonoRoll />}
          {!rigsFirst && rigs}
          <Rows
            key={group.name}
            group={group}
            seconds={seconds}
            listed={listed}
            editor={drawn && widget}
            boxed={Boolean(PathDrawing)}
          />
        </ReserveReadout>
      </div>
    </div>
  )
}
