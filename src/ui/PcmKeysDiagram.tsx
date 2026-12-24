import styles from './BusDiagram.module.css'
import { PARLOR_OPENS as OPENS, PARLOR_WIRED } from './cardWiring.ts'
import { ChipDrawing } from './ChipDrawing.tsx'
import {
  boxWidth,
  ONE_LINE_H,
  useFlow,
  useReadings,
  useSelectedBox,
  type BoxSpec,
  boxMaker,
  chainPaths,
  lefts,
  useOpensOnAim,
  besideOf,
} from './diagram.ts'
import { Bend, BoxRows, BoxView, OpenBox, Wire } from './DiagramParts.tsx'

import type { Verbs, Zoom } from './foldHosting.ts'

const KEYS = [
  'pcmStruck',
  'pcmKeyGate',
  'pcmChord',
  'pcmVibrato',
  'pcmClockX',
  'pcmAddrLine',
  'pcmAddrFault',
  'pcmVoice',
  'pcmDataLine',
  'pcmDataFault',
  'pcmBusCut',
  'pcmAddrCross',
  'pcmDataCross',
  'pcmEnv',
  'pcmAttack',
  'pcmRelease',
  'pcmLength',
  'pcmEnds',
  'pcmPoly',
  'pcmTone',
  'pcmLevel',
  'pcmMute',
  'pcmSupply',
  'pcmRunOn',
  'pcmWrite',
  'pcmSignDir',
  'pcmLatch',
  'pcmGlint',
  'pcmRunaway',
  'pcmCpuBus',
  'pcmSlot',
  'pcmWordRate',
  'pcmRot',
] as const

type Key = (typeof KEYS)[number]

const PARTS: Record<string, string> = {
  'addr bus': 'fault on the bus',
  'data bus': 'fault on the bus',
}

const TOP = 4
const ROW = 30
const GAP = 18
const BOX_H = ONE_LINE_H
const BUS_LEAN = 14
const HEAT_IN = 8
const TAG_GAP = 4
const CPU_RUN = 16

const midOf = (from: BoxSpec, to: BoxSpec) =>
  Math.round((from.x + from.w + to.x) / 2)

export function PcmKeysDiagram({ verbs, zoom }: { verbs: Verbs; zoom?: Zoom }) {
  const r = useReadings(KEYS)
  const pick = useSelectedBox('ROM')
  const flow = useFlow('Parlor')
  const path: [string, readonly Key[], string][] = [
    [
      'keys',
      OPENS.keys,
      'What strikes a note: the toy’s gate line, the kit’s trigger lines and a hand on the bed. The chord button turns each strike into a voicing of up to four voices.',
    ],
    [
      'counter',
      OPENS.counter,
      'The address counter. It walks the ROM at the rate the note asks for, so its clock sets the pitch and the aliasing together. Its up/down pin, the latch the four voices share, the adder in front of its rate divider and the die temperature that slows its carry chain sit here too.',
    ],
    [
      'ROM',
      OPENS.ROM,
      'The recordings, cut into eight-bit words: one short loop per voice, and a piano cut once an octave. The sampled voice reads the sampler’s reel instead. The loop comparator, the write strobe and the refresh that keeps the memory sit here too.',
    ],
    [
      'envelope',
      OPENS.envelope,
      'The four buttons down the side of the case, the capacitors that slow a note’s swell and its fall, what ends a strike nobody holds, and how many voices the part has.',
    ],
    [
      'tone',
      OPENS.tone,
      'The voices take turns on the eight-bit DAC, so fast they sound together, and a two-pole filter follows it.',
    ],
  ]
  const box = boxMaker(r.touched)
  const names = [...path.map(([id]) => id), 'mix']
  const widths = names.map(boxWidth)
  const xs = lefts(widths, GAP)
  const width = xs.at(-1)! + widths.at(-1)! + 2
  const row = path.map(([id, keys, help], i) =>
    box(id, xs[i]!, TOP + ROW, widths[i]!, keys, help),
  )
  const mix = box(
    'mix',
    xs.at(-1)!,
    TOP + ROW,
    widths.at(-1)!,
    OPENS.mix,
    'The keyboard’s fader, where it joins the source mix, and the supply it runs off.',
  )
  const at = (id: string) => row.find(b => b.id === id)!
  const counter = at('counter')
  const rom = at('ROM')
  const envelope = at('envelope')
  const busY = TOP + ROW * 2
  const bus = (
    id: string,
    mid: number,
    lean: number,
    keys: readonly Key[],
    help: string,
  ) => {
    const w = boxWidth(id)
    return box(id, mid + lean - Math.round(w / 2), busY, w, keys, help)
  }
  const addrBus = bus(
    'addr bus',
    midOf(counter, rom),
    -BUS_LEAN,
    OPENS['addr bus'],
    'The wires the counter names a word on. A fault on one makes the ROM hand back a real word from the wrong place.',
  )
  const dataBus = bus(
    'data bus',
    midOf(rom, envelope),
    BUS_LEAN,
    OPENS['data bus'],
    'The eight wires the ROM answers on. A fault on one keeps the pitch and changes the shape of every word. The keyboard’s processor reads the keys over the same wires.',
  )
  const boxes = [
    ...row,
    mix,
    box(
      'vibrato',
      counter.x,
      TOP,
      counter.w,
      OPENS.vibrato,
      'The die’s one LFO. It has no rate or depth register and no way to stop it; the button picks whether a voice listens to it, and whether it waits first.',
    ),
    addrBus,
    dataBus,
  ]
  useOpensOnAim(pick, boxes)
  const open = boxes.find(b => b.id === pick.selected)
  const part = open && PARTS[open.id!]
  const close = part ? zoom?.(part) : null
  const feet = busY + BOX_H + 4
  const mid = TOP + ROW + BOX_H / 2
  const chain = [...row, mix]
  const drops: [string, string][] = [
    ['vibrato', `M${counter.x + counter.w / 2} ${TOP + BOX_H} V${TOP + ROW}`],
    ['addr bus', `M${midOf(counter, rom)} ${busY} V${mid}`],
    ['data bus', `M${midOf(rom, envelope)} ${busY} V${mid}`],
  ]
  const busMid = busY + BOX_H / 2
  const heatX = counter.x + HEAT_IN
  const cpuX = dataBus.x + dataBus.w + CPU_RUN
  const bends = [
    {
      tag: 'heat',
      knob: 'pcmRunaway',
      opens: 'counter',
      d: `M${heatX} ${busMid} V${mid + BOX_H / 2}`,
      x: heatX - TAG_GAP,
      anchor: 'end',
    },
    {
      tag: 'CPU',
      knob: 'pcmCpuBus',
      opens: 'data bus',
      d: `M${cpuX} ${busMid} H${dataBus.x + dataBus.w}`,
      x: cpuX + TAG_GAP,
      anchor: 'start',
    },
  ] as const
  return (
    <>
      <ChipDrawing
        maxWidth={width}
        width={width}
        height={feet}
        label="parlor signal path"
      >
        {arrow => (
          <>
            {chainPaths(chain, mid).map((d, i) => (
              <Wire key={d} arrow={arrow} d={d} look={i < 2 ? 'plain' : flow} />
            ))}
            {drops.map(([opens, d]) => (
              <Bend
                key={opens}
                name={`${opens} wire`}
                opens={opens}
                pick={pick}
                hit={d}
              >
                <Wire d={d} look="dash" />
              </Bend>
            ))}
            {bends.map(({ tag, knob, opens, d, x, anchor }) => {
              const lit = r.touched(knob)
              return (
                <Bend
                  key={tag}
                  name={`${tag} wire`}
                  opens={opens}
                  pick={pick}
                  hit={d}
                >
                  {lit ? (
                    <path
                      d={d}
                      className={styles.jumper}
                      strokeDasharray="3 2"
                      markerEnd={`url(#${arrow}-alarm)`}
                    />
                  ) : (
                    <Wire arrow={arrow} d={d} look="dash" />
                  )}
                  <text
                    x={x}
                    y={busMid + 3}
                    textAnchor={anchor}
                    className={lit ? styles.tagOpen : styles.tag}
                  >
                    {tag}
                  </text>
                </Bend>
              )
            })}
            {boxes.map(b => (
              <BoxView
                key={b.id}
                box={b}
                selected={b.id === pick.selected}
                onSelect={pick.toggle}
              />
            ))}
          </>
        )}
      </ChipDrawing>
      {open && (
        <OpenBox name={open.name} onHide={() => pick.toggle(open.id!)}>
          {close}
          <BoxRows
            title={open.name}
            keys={open.keys}
            beside={besideOf(OPENS, PARLOR_WIRED, open.id)}
            verbs={part && verbs(part)}
          />
        </OpenBox>
      )}
    </>
  )
}
