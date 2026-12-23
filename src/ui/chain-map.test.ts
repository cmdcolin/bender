import { expect, test } from 'vitest'

import { HEAVY } from '../../scripts/boards.ts'
import { renderDiagrams } from '../../scripts/chain-svg.ts'
import { DEFAULT_CONTROLS, type Controls } from '../controls.ts'
import { VOICE_LABELS } from '../drums.ts'
import { N_DEST } from '../dsp/modbus.ts'
import { ANY_CHOICE, STEP_CHOICE } from '../dsp/trigbus.ts'
import { lineFor } from '../jacks.ts'
import { PEDALS, pedalOrderAt } from '../pedals.ts'
import {
  buildMap,
  drawMap,
  drawNode,
  groupAnchor,
  onBoard,
  PANEL,
  type ChainMap,
  WIRE_TARGET,
} from './chain-map.ts'
import { BENDS, GROUPS } from './controls/index.ts'
import { serialize, textWidth } from './svg.ts'

import { readFileSync } from 'node:fs'

const hop = (map: ChainMap, from: string, to: string) =>
  map.wires.find(w => w.from === from && w.to === to)

const box = (map: ChainMap, id: string) => map.nodes.find(n => n.id === id)

// Every box lands inside the drawing, no two on the path overlap, and every
// wire starts somewhere and ends somewhere. A layout by hand has no solver to
// catch it putting a stage on top of another one, so the suite is the solver.
function checkLayout(map: ChainMap) {
  expect(map.width).toBeGreaterThan(0)
  for (const n of map.nodes) {
    const left = n.kind === 'label' ? leftOf(n.x, n.w, n.anchor) : n.x
    expect(left).toBeGreaterThanOrEqual(0)
    expect(n.y).toBeGreaterThanOrEqual(0)
    expect(left + n.w).toBeLessThanOrEqual(map.width)
    expect(n.y + n.h).toBeLessThanOrEqual(map.height)
  }
  // Frames and chips are left out: the toy board's whole job is to contain the
  // three boxes inside it, and the rack's is to carry the bends in none of its
  // slots, so both overlap what they hold on purpose.
  const inside = new Set(['label', 'frame', 'chip'])
  const boxes = map.nodes.filter(n => !inside.has(n.kind))
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(
        a.x + a.w <= b.x ||
          b.x + b.w <= a.x ||
          a.y + a.h <= b.y ||
          b.y + b.h <= a.y,
      ).toBe(true)
  const ids = new Set([...map.nodes.map(n => n.id), 'toy_board'])
  for (const w of map.wires) {
    expect(ids).toContain(w.from)
    expect(ids).toContain(w.to)
    expect(w.d).toMatch(/^M[\d.-]+ [\d.-]+/)
  }
  const containers = new Set(['label', 'frame', 'rack'])
  const solid = map.nodes.filter(n => !containers.has(n.kind))
  for (const s of labelSpans(map))
    for (const n of solid)
      expect(
        s.right <= n.x ||
          n.x + n.w <= s.left ||
          s.bottom <= n.y ||
          n.y + n.h <= s.top,
        `${s.id} on ${n.id}`,
      ).toBe(true)
}

const leftOf = (x: number, width: number, anchor?: string) =>
  anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2

const labelSpans = (map: ChainMap) => [
  ...map.wires.flatMap(w => {
    if (!w.label) return []
    const { text, x, y, anchor } = w.label
    const left = leftOf(x, textWidth(text, 10), anchor)
    const right = left + textWidth(text, 10)
    return [{ id: w.id, left, right, top: y - 10, bottom: y }]
  }),
  ...map.nodes
    .filter(n => n.kind === 'label')
    .map(n => {
      const left = leftOf(n.x, n.w, n.anchor)
      return { id: n.id, left, right: left + n.w, top: n.y, bottom: n.y + n.h }
    }),
]

test('the path is drawn, wired and inside its own box', () => {
  for (const wrap of [false, true]) {
    const map = buildMap(DEFAULT_CONTROLS, { wrap })
    checkLayout(map)
    expect(serialize(drawMap(map))).toContain('<svg')
  }
})

test('a short path hangs narrower than the drawing, with the mix bus its width', () => {
  const map = buildMap(DEFAULT_CONTROLS, {
    wrap: true,
    shown: new Set(['Plinky', 'Clatter', 'Glint', 'Wraith', 'Output']),
  })
  const [mix, out] = [box(map, 'mix')!, box(map, 'Output')!]
  expect(mix.label).toBe('Mix bus')
  expect(mix.w).toBe(out.w)
  expect(out.w).toBeLessThan(map.width * 0.8)
  expect(out.x + out.w / 2).toBeCloseTo(mix.x + mix.w / 2)
})

test.each([
  ['Clatter', 'Plinky', ['Plinky', 'Glint', 'Parlor', 'Clatter']],
  ['Growler', 'Parlor', ['Plinky', 'Glint', 'Parlor', 'Growler']],
])(
  'a lone box on the lower row keeps the width of the one above: %s',
  (lone, above, names) => {
    const map = buildMap(DEFAULT_CONTROLS, {
      wrap: true,
      shown: new Set([...names, 'Board parts', 'Mix bus', 'Output']),
    })
    checkLayout(map)
    const [low, up] = [box(map, lone)!, box(map, above)!]
    expect(low.w).toBe(up.w)
    expect(low.x).toBe(up.x)
    expect(low.w).toBeLessThan(map.width * 0.6)
  },
)

test('the tape machine draws where Tape at puts it', () => {
  const at = (tapeAt: number) =>
    buildMap({ ...DEFAULT_CONTROLS, tapeMix: 1, tapeAt })
  expect(hop(at(0), 'Brownout', 'Tape_machine')).toBeTruthy()
  const bends = at(2)
  checkLayout(bends)
  expect(hop(bends, 'mix', 'Tape_machine')).toBeTruthy()
  expect(box(bends, 'Tape_machine')!.y).toBeLessThan(box(bends, 'rack')!.y)
  expect(hop(bends, 'Brownout', 'Output')).toBeTruthy()
  const pedals = at(1)
  checkLayout(pedals)
  const first = PEDALS[pedalOrderAt(DEFAULT_CONTROLS.pedalOrder)[0]!]!
  expect(
    hop(pedals, 'Tape_machine', first.group.replaceAll(' ', '_')),
  ).toBeTruthy()
  expect(hop(pedals, 'Brownout', 'Output')).toBeTruthy()
})

test('bend slots draw in their live order, under the rack they sit in', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    bendSlot0: 5,
    bendSlot1: 1,
    bendSlot2: 0,
  })
  expect(hop(map, 'mix', 'Glitch_buffer')).toBeTruthy()
  expect(box(map, 'rack')!.y).toBeLessThan(box(map, 'Glitch_buffer')!.y)
  expect(hop(map, 'Glitch_buffer', 'Ring_mod')).toBeTruthy()
})

test('a duplicated bend runs once, at its first slot', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    bendSlot0: 1,
    bendSlot1: 1,
    bendSlot2: 2,
  })
  expect(map.nodes.filter(n => n.id === 'Ring_mod')).toHaveLength(1)
  expect(hop(map, 'Ring_mod', 'Crusher')).toBeTruthy()
})

test('the feedback bus stays on the map at zero, greyed out', () => {
  const map = buildMap(DEFAULT_CONTROLS)
  expect(box(map, 'Feedback_bus')?.active).toBe(false)
  expect(hop(map, 'Output', 'Feedback_bus')?.color).toBe(PANEL.dim)
})

test('the feedback wire lands on its destination', () => {
  const toOsc = buildMap({ ...DEFAULT_CONTROLS, fbAmt: 0.4, fbDest: 1 })
  const home = hop(toOsc, 'Feedback_bus', 'Chaos_osc')
  expect(home?.color).toBe(PANEL.accent2)
  expect(home?.label?.text).toBe('0.40')
  expect(hop(toOsc, 'Feedback_bus', 'mix')).toBeUndefined()
})

test('the wires are doors too — feedback to the bus, a patch wire to the bay', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    fbAmt: 0.4,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
  })
  expect(hop(map, 'Output', 'Feedback_bus')?.door).toBe('Feedback bus')
  expect(hop(map, 'Feedback_bus', 'mix')?.door).toBe('Feedback bus')
  expect(hop(map, 'wire0', 'Wraith')?.door).toBe('Patch bay')
})

test('a box links to the anchor the panel renders, and the shelf does not', () => {
  const live = serialize(drawMap(buildMap(DEFAULT_CONTROLS)))
  expect(live).toContain(`href="#${groupAnchor('Wraith')}"`)
  expect(live).toContain('data-door="Wraith"')
  expect(
    serialize(drawMap(buildMap(DEFAULT_CONTROLS, { live: false }))),
  ).not.toContain('href=')
})

test('doors name what they open, mark the open stage and come before wires', () => {
  const svg = serialize(drawMap(buildMap(DEFAULT_CONTROLS, { open: 'Wraith' })))
  expect(svg).toContain('aria-label="Wraith controls"')
  const current = [...svg.matchAll(/data-door="([^"]+)"[^>]*aria-current/g)]
  expect(new Set(current.map(m => m[1]))).toEqual(new Set(['Wraith']))
  expect(svg.indexOf('data-door="Wraith"')).toBeLessThan(
    svg.indexOf('data-wire="mix-path"'),
  )
})

test('touched controls show a count', () => {
  const map = buildMap({ ...DEFAULT_CONTROLS, ringMix: 0.5, ringHz: 100 })
  expect(box(map, 'Ring_mod')?.count).toBe(2)
  expect(box(map, 'Ring_mod')?.w).toBeGreaterThan(0)
})

test('the open stage is lit, and nothing else is', () => {
  const map = buildMap(DEFAULT_CONTROLS, { open: 'Wraith' })
  expect(box(map, 'Wraith')?.open).toBe(true)
  expect(map.nodes.filter(n => n.open)).toHaveLength(1)
})

test('each source is a box of its own, and a door of its own', () => {
  const map = buildMap(DEFAULT_CONTROLS)
  for (const name of ['Plinky', 'Glint', 'Parlor', 'Chaos osc', 'Spool'])
    expect(box(map, name.replace(/\W+/g, '_'))?.kind).toBe('inst')
  expect(hop(map, 'Chaos_osc', 'mix')).toBeTruthy()
  const svg = serialize(drawMap(map))
  expect(svg).toContain(`href="#${groupAnchor('Chaos osc')}"`)
  expect(svg).toContain('Noise &amp; crackle')
})

// The five boxes on the toy board share one supply, and three share a key line;
// the map says so with a frame round them and a run along the row.
test('the toy board frames its boxes, and wires the key line', () => {
  const map = buildMap(DEFAULT_CONTROLS)
  const frame = box(map, 'toy_board')!
  expect(frame.kind).toBe('frame')
  // The lip opens the parts the outline is round — the ones that are hardware
  // rather than a stage, and so have no box of their own — and is named for
  // them, the way every other door on the drawing is named for what it opens.
  expect(frame.door).toBe('Board parts')
  expect(frame.label).toBe('board parts')
  const framed = ['Plinky', 'Glint', 'Parlor', 'Clatter']
  for (const id of framed) {
    const chip = box(map, id)!
    expect(chip.x).toBeGreaterThanOrEqual(frame.x)
    expect(chip.x + chip.w).toBeLessThanOrEqual(frame.x + frame.w)
  }
  // The bar drops onto every box in the frame, which is what one supply means.
  for (const id of framed)
    expect(hop(map, 'toy_board', id)?.color).toBe(PANEL.dim)
  // Soldered, so it is on the map whatever the board is set to — and it is the
  // warm colour, because a patched cable is the cool one.
  const key = hop(map, 'Plinky', 'Glint')!
  expect(key.color).toBe(PANEL.accent2)
  expect(key.dash).toBeUndefined()
  expect(key.label?.text).toBe('keyboard notes')
  expect(key.door).toBe('Trigger patch')
  // And on along the row to the third chip clipped onto the same gate.
  expect(hop(map, 'Glint', 'Parlor')?.color).toBe(PANEL.accent2)
})

// The gate line is a bus with a jumper at each chip, so a run goes dashed only
// once every jumper beyond it is cut.
test('cutting the jumpers dims the key line from the far end in', () => {
  const live = (c: Partial<typeof DEFAULT_CONTROLS>) => {
    const map = buildMap({ ...DEFAULT_CONTROLS, ...c })
    return [
      hop(map, 'Plinky', 'Glint')!,
      hop(map, 'Glint', 'Parlor')!,
      hop(map, 'Parlor', 'Growler')!,
      hop(map, 'Growler', 'Howler')!,
    ].map(w => w.dash === undefined)
  }
  expect(live({})).toEqual([true, true, true, true])
  expect(live({ leadKeyGate: 1 })).toEqual([true, true, true, false])
  expect(live({ leadKeyGate: 1, monoKeyGate: 1 })).toEqual([
    true,
    true,
    false,
    false,
  ])
  expect(live({ leadKeyGate: 1, monoKeyGate: 1, pcmKeyGate: 1 })).toEqual([
    true,
    false,
    false,
    false,
  ])
  expect(live({ fmKeyGate: 1, pcmKeyGate: 1 })).toEqual([
    true,
    true,
    true,
    true,
  ])
  const cut = buildMap({
    ...DEFAULT_CONTROLS,
    fmKeyGate: 1,
    pcmKeyGate: 1,
    monoKeyGate: 1,
    leadKeyGate: 1,
  })
  expect(hop(cut, 'Plinky', 'Glint')?.label?.text).toBe('notes cut')
})

test('a bridge from the kit names the chip it strikes', () => {
  const map = buildMap({ ...DEFAULT_CONTROLS, fmStruck: 1, monoStruck: 2 })
  expect(hop(map, 'Clatter', 'Glint')?.label?.text).toBe('kick → Glint')
  expect(hop(map, 'Clatter', 'Growler')?.label?.text).toBe('snare → Growler')
})

// One row, and which one the chip stands next to is the whole of what
// the drawing has left to say about the key line: it is soldered to the
// keyboard's gate and to nothing else, so it sits against the keyboard and the
// drums sit the far side of it.
test('the toy board makes one row, the FM chip against the keyboard', () => {
  const map = buildMap(DEFAULT_CONTROLS)
  const keys = box(map, 'Plinky')!
  const drums = box(map, 'Clatter')!
  const fm = box(map, 'Glint')!
  expect(fm.y).toBe(keys.y)
  expect(drums.y).toBe(keys.y)
  const pcm = box(map, 'Parlor')!
  expect(pcm.y).toBe(keys.y)
  expect(keys.x + keys.w).toBeLessThanOrEqual(fm.x)
  expect(fm.x + fm.w).toBeLessThanOrEqual(pcm.x)
  expect(pcm.x + pcm.w).toBeLessThanOrEqual(drums.x)
  // By its label and not the row's: the one you do not play should not come out
  // the size of the two you do.
  expect(fm.w).toBeLessThan(keys.w)
})

// A bridge you patch runs across the lane under the row, and the frame has to
// grow to hold it rather than draw over it.
test.each([
  ['stock', DEFAULT_CONTROLS],
  ['with the four-track', { ...DEFAULT_CONTROLS, fourLevel: 0.5 }],
])('the toy board drops onto the mix between its boxes: %s', (_, c) => {
  const map = buildMap(c, { wrap: true, loop: true, shown: onBoard(c) })
  const [kb, drums] = [box(map, 'Plinky')!, box(map, 'Clatter')!]
  const x = Number(/^M([\d.-]+)/.exec(hop(map, 'toy_board', 'mix')!.d)![1])
  expect(x).toBeGreaterThan(kb.x + kb.w)
  expect(x).toBeLessThan(drums.x)
})

test('a patched trigger bridge deepens the board rather than crossing it', () => {
  const plain = buildMap(DEFAULT_CONTROLS)
  const bridged = buildMap({ ...DEFAULT_CONTROLS, trigToKeys: 1 })
  expect(box(bridged, 'toy_board')!.h).toBeGreaterThanOrEqual(
    box(plain, 'toy_board')!.h,
  )
  const trig = hop(bridged, 'Clatter', 'Plinky')!
  expect(trig.color).toBe(PANEL.hits)
  // The row itself does not move: the lane is under it, and what is in the lane
  // is what the frame grows for.
  expect(box(bridged, 'Glint')!.y).toBe(box(plain, 'Glint')!.y)
})

test('Plinky’s AUDIO cord runs as a grey bridge that opens the synth', () => {
  const c = { ...DEFAULT_CONTROLS, monoLevel: 1, monoToyIn: 1, monoToyDiv: 2 }
  const map = buildMap(c, { wrap: true, loop: true, shown: onBoard(c) })
  checkLayout(map)
  const cordOf = (m: ChainMap) => m.wires.find(w => w.key === 'monoToyIn')
  const cord = cordOf(map)!
  expect([cord.from, cord.to]).toEqual(['Plinky', 'Growler'])
  expect(cord.color).toBe(PANEL.audio)
  expect(cord.door).toBe('Growler')
  expect(cord.label?.text).toBe('audio ÷4 → Growler')
  expect(cordOf(buildMap(DEFAULT_CONTROLS))).toBeUndefined()
})

test('a cord leaves the machine it is plugged into, and a synth’s own cord draws no bridge', () => {
  const cordOf = (m: ChainMap) => m.wires.find(w => w.key === 'monoToyIn')
  const kit = {
    ...DEFAULT_CONTROLS,
    monoLevel: 1,
    monoToyIn: 1,
    monoCordFrom: 1,
  }
  const map = buildMap(kit, { wrap: true, loop: true, shown: onBoard(kit) })
  checkLayout(map)
  expect([cordOf(map)?.from, cordOf(map)?.to]).toEqual(['Clatter', 'Growler'])
  expect(cordOf(buildMap({ ...kit, monoCordFrom: 4 }))).toBeUndefined()
})

test('a source box carries how far up its fader is, on its own travel', () => {
  const level = (c: Controls, id: string) => box(buildMap(c), id)!.level
  expect(level(DEFAULT_CONTROLS, 'Plinky')).toBeCloseTo(
    DEFAULT_CONTROLS.chipLevel,
  )
  expect(box(buildMap(DEFAULT_CONTROLS), 'Glint')!.active).toBe(false)
  // The bar counts up to the top of the normal stretch, so ×1 fills it and an
  // overdriven fader stays full.
  expect(level({ ...DEFAULT_CONTROLS, sampleLevel: 0.5 }, 'Spool')).toBeCloseTo(
    0.5,
  )
  expect(level({ ...DEFAULT_CONTROLS, fmLevel: 3 }, 'Glint')).toBeCloseTo(3)
})

test('every source box draws its fader travel at one length', () => {
  const c = { ...DEFAULT_CONTROLS, fmLevel: 0.6, pcmLevel: 0.5 }
  const map = buildMap(c, { wrap: true, shown: onBoard(c) })
  const insts = map.nodes.filter(n => n.level !== undefined)
  expect(new Set(insts.map(n => n.w)).size).toBeGreaterThan(1)
  const tracks = [
    ...serialize(drawMap(map)).matchAll(
      /<rect [^>]*width="([\d.]+)"[^>]*height="2"[^>]*fill-opacity="0.3"/g,
    ),
  ].map(m => m[1])
  expect(tracks.length).toBe(insts.length)
  expect(new Set(tracks).size).toBe(1)
})

// Every source draws its own glyph, and the one that is running draws it in the
// warm colour — which is the only thing on the box that says so since the run
// lamp became the glyph itself.
test('each source box carries its own glyph, lit while it plays', () => {
  const map = buildMap(DEFAULT_CONTROLS, { playing: ['Clatter'] })
  const insts = map.nodes.filter(n => n.kind === 'inst')
  expect(insts.filter(n => n.playing).map(n => n.label)).toEqual(['Clatter'])
  for (const n of insts) {
    const svg = serialize(drawNode(n, PANEL, false))
    expect(svg).toContain('class="glyph"')
    expect(svg.includes(PANEL.accent2)).toBe(n.playing === true)
  }
})

test('a box edge follows whether the stage is doing anything, and a moved stage only adds the dot', () => {
  const map = buildMap(
    { ...DEFAULT_CONTROLS, ampBass: 0.9, dlyMix: 0.5 },
    { live: true },
  )
  const edgeOf = (id: string) =>
    /class="box"[^>]*stroke="([^"]+)"/.exec(
      serialize(drawNode(box(map, id)!, PANEL, true)),
    )?.[1]
  const dotted = (id: string) =>
    serialize(drawNode(box(map, id)!, PANEL, true)).includes('data-touched')
  expect(edgeOf('Ember')).toBe(PANEL.border)
  expect(dotted('Ember')).toBe(true)
  expect(edgeOf('Wraith')).toBe(PANEL.dim)
  expect(edgeOf('Output')).toBe(PANEL.dim)
  expect(dotted('Output')).toBe(false)
})

// The mic is the one source that does not have to reach the mix: six of its
// seven settings solder it into the middle of something else. Turned right
// down it is still soldered there, so it stays on the map greyed rather than
// leaving the panel with no way in — the rule the feedback bus already follows.
test('the mic draws as a wire onto wherever it is patched', () => {
  const off = buildMap(DEFAULT_CONTROLS)
  expect(box(off, 'mic')?.label).toBe('mic')
  expect(box(off, 'mic')?.active).toBe(false)
  expect(hop(off, 'mic', 'mix')?.color).toBe(PANEL.dim)
  expect(off.doors).toContain('Mic')
  const toMix = buildMap({ ...DEFAULT_CONTROLS, micLevel: 1 })
  expect(box(toMix, 'mic')?.label).toBe('mic')
  expect(box(toMix, 'mic')?.value).toBe('1.00')
  expect(hop(toMix, 'mic', 'mix')?.color).toBe(PANEL.mod)
  const toRail = buildMap({ ...DEFAULT_CONTROLS, micLevel: 1, micPatch: 1 })
  expect(hop(toRail, 'mic', 'Plinky')).toBeTruthy()
  expect(box(toRail, 'mic')?.door).toBe('Mic')
})

// Soldered onto a bend in none of the slots, the wire has somewhere to go all
// the same: in through the rack's edge, onto the chip riding in it — greyed,
// because nothing runs through what it is soldered to.
test('a mic on a bend that is in no slot lands on it in the rack', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    micLevel: 0.5,
    micPatch: 4,
    bendSlot0: 0,
  })
  expect(box(map, 'Ring_mod')?.kind).toBe('chip')
  expect(hop(map, 'mic', 'Ring_mod')?.color).toBe(PANEL.dim)
  expect(box(map, 'mic')?.active).toBe(false)
  // The label still hangs in the gutter, off the box the wire goes in through.
  expect(box(map, 'mic')!.x).toBeLessThan(box(map, 'rack')!.x)
})

// The touched mark is read state only, everywhere it is drawn: on a stage of
// the path, on a source in the rack, and on a part on the shelf, which the
// panel draws itself.
test('a stage off stock draws a touched mark', () => {
  const board = {
    ...DEFAULT_CONTROLS,
    ringMix: 0.5,
    chipShort: 0.3,
    chipStarve: 0.3,
  }
  const svg = serialize(drawMap(buildMap(board)))
  expect(svg).toContain('data-touched="Ring mod"')
  expect(svg).toContain('data-touched="Plinky"')
  expect(svg).toContain('data-touched="Power supply"')
  expect(svg).not.toContain('data-touched="Crusher"')
  // The README's copy takes no clicks at all, so it draws none of them.
  expect(serialize(drawMap(buildMap(board, { live: false })))).not.toContain(
    'data-touched',
  )
})

test("the README's diagrams are what the chain draws today — else `pnpm diagram`", () => {
  for (const [path, svg] of Object.entries(renderDiagrams())) {
    expect(
      readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'),
    ).toBe(svg)
  }
})

// Six slots and eleven bends, so five are always in none of them. The rack heads
// the run and carries those beside it, each a door of its own — which is what
// stops a stage that is on the board and not in the path from going missing
// off the map, without drawing it in the signal's way.
test('the rack heads the run and carries the bends in no slot beside it', () => {
  const map = buildMap({ ...DEFAULT_CONTROLS, bendSlot0: 7 })
  expect(box(map, 'rack')?.door).toBeUndefined()
  expect(hop(map, 'mix', 'Freq_shifter')).toBeTruthy()
  expect(map.wires.some(w => w.from === 'rack' || w.to === 'rack')).toBe(false)
  const ring = box(map, 'Ring_mod')!
  expect(ring.kind).toBe('chip')
  expect(ring.door).toBe('Ring mod')
  expect(map.doors).toContain('Ring mod')
  // Inside the rack, which is the only place a box may sit over another one.
  const rack = box(map, 'rack')!
  expect(ring.y).toBeGreaterThan(rack.y)
  expect(ring.y + ring.h).toBeLessThanOrEqual(rack.y + rack.h)
  expect(ring.x).toBeGreaterThan(rack.x + rack.w / 2)
})

test('a patch wire draws onto the group it is soldered to', () => {
  expect(box(buildMap(DEFAULT_CONTROLS), 'wire0')).toBeUndefined()
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
  })
  expect(box(map, 'wire0')?.label).toBe('body X')
  expect(box(map, 'wire0')?.value).toBe('0.80')
  expect(hop(map, 'wire0', 'Wraith')).toBeTruthy()
  checkLayout(map)
})

test('a wire onto a stage that is not in the path is left undrawn', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    bendSlot4: 0,
    mod0Src: 1,
    mod0Dest: 2,
    mod0Depth: 1,
  })
  expect(box(map, 'wire0')).toBeUndefined()
})

// The map is the panel's only index, so a group with no door on it is a group
// with no way in. Boards that push the drawing about: nothing patched, an empty
// bend rack, and a board with both wires soldered.
const BOARDS: Record<string, Controls> = {
  stock: DEFAULT_CONTROLS,
  bare: {
    ...DEFAULT_CONTROLS,
    bendSlot0: 0,
    bendSlot1: 0,
    bendSlot2: 0,
    bendSlot3: 0,
    bendSlot4: 0,
    bendSlot5: 0,
  },
  bridged: { ...DEFAULT_CONTROLS, trigToKeys: ANY_CHOICE, trigToDrum: 1 },
  // The lane with only the chip's wire in it: the note that says the lane is
  // empty is gone, so whatever draws the wire has to be the trigger patch's
  // door as well or the group goes off the map.
  struck: { ...DEFAULT_CONTROLS, fmStruck: ANY_CHOICE },
  wired: {
    ...DEFAULT_CONTROLS,
    tapeMix: 0.5,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
    mod1Src: 1,
    mod1Dest: 0,
    mod1Depth: 0.4,
  },
  loaded: {
    ...DEFAULT_CONTROLS,
    fbAmt: 0.5,
    fbDest: 3,
    trigToKeys: 1,
    trigToDrum: STEP_CHOICE,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
    mod1Src: 1,
    mod1Dest: 0,
    mod1Depth: 0.4,
    mod2Src: 6,
    mod2Dest: 8,
    mod2Depth: 0.3,
    mod3Src: 9,
    mod3Dest: 4,
    mod3Depth: 0.9,
  },
}

// The map is the panel's only index, and the shelf under it is what a drawing
// that missed something looks like. Nothing on the board is off it now: the
// rack carries the bends in none of its slots, the lane under the toys says
// when nothing is bridged, the frame's lip opens the parts inside it, the mic
// draws at any level, and the bay and the pad sit at the foot with the loom.
test.each(Object.entries(BOARDS))('every group has a door: %s', (_, board) => {
  const { doors } = buildMap(board, { wrap: true })
  for (const g of GROUPS) expect(doors).toContain(g.name)
})

// A door the map claims but never draws is worse than no door at all: the panel
// shelves what the doors leave out, so the group would go missing from both.
test.each(Object.entries(BOARDS))('every door is drawn: %s', (_, board) => {
  const map = buildMap(board, { wrap: true })
  const names = new Set(GROUPS.map(g => g.name))
  const svg = serialize(drawMap(map))
  for (const name of map.doors) {
    expect(names).toContain(name)
    expect(svg).toContain(`#${groupAnchor(name)}`)
  }
  checkLayout(map)
})

test.each(Object.entries(BOARDS))(
  'every wire opens a group: %s',
  (_, board) => {
    const map = buildMap(board, { wrap: true, loop: true })
    const names = new Set(GROUPS.map(g => g.name))
    for (const w of map.wires) expect(names, w.id).toContain(w.door)
  },
)

test('hops open Signal order, out-bars their source, rail drops the supply', () => {
  const map = buildMap(DEFAULT_CONTROLS, { wrap: true, loop: true })
  expect(hop(map, 'Ring_mod', 'Crusher')?.door).toBe('Signal order')
  expect(map.wires.find(w => w.id === 'fold')?.door).toBe('Signal order')
  expect(map.wires.find(w => w.id === 'Spool-out')?.door).toBe('Spool')
  expect(map.wires.find(w => w.id === 'rail-Plinky')?.door).toBe('Power supply')
  expect(map.wires.find(w => w.id === 'collect-mix')?.door).toBe('Mix bus')
})

test('a machine off the shared cells drops no tap onto their rail', () => {
  const map = buildMap({ ...DEFAULT_CONTROLS, chipSupply: 2, drumSupply: 1 })
  const drops = map.wires.filter(w => w.id.startsWith('rail-')).map(w => w.id)
  expect(drops).not.toContain('rail-Plinky')
  expect(drops).not.toContain('rail-Clatter')
  expect(buildMap(DEFAULT_CONTROLS).wires.map(w => w.id)).toContain(
    'rail-Clatter',
  )
})

const OPEN_HAT = VOICE_LABELS.indexOf('open hat') + 1

test.each(
  Object.entries({
    ...BOARDS,
    'one bridge down': { ...DEFAULT_CONTROLS, trigToDrum: OPEN_HAT },
    'chips keyed, nothing bridged': {
      ...DEFAULT_CONTROLS,
      fmLevel: 0.6,
      pcmLevel: 0.5,
      monoLevel: 0.5,
    },
    'a wire into the middle of the row': {
      ...DEFAULT_CONTROLS,
      fmLevel: 0.6,
      pcmLevel: 0.5,
      monoLevel: 0.5,
      trigToKeys: 1,
      mod0Src: 1,
      mod0Dest: 27,
      mod1Src: 3,
      mod1Dest: 29,
    },
  }),
)('no two labels overlap: %s', (_, board) => {
  for (const live of [true, false]) {
    const map = buildMap(board, { wrap: true, loop: true, live })
    checkLayout(map)
    const spans = labelSpans(map)
    for (const [i, a] of spans.entries())
      for (const b of spans.slice(i + 1))
        expect(
          a.right <= b.left ||
            b.right <= a.left ||
            a.bottom <= b.top ||
            b.bottom <= a.top,
          `${a.id} and ${b.id}`,
        ).toBe(true)
  }
})

test.each(Object.entries(BOARDS))(
  'the drawing holds together: %s',
  (_, board) => checkLayout(buildMap(board, { wrap: false })),
)

// What is in a slot is a stage of the path; what is in none of them is a chip
// in the rack. Every bend is one or the other, whatever the slots are set to.
test('a bend is a stage of the path or a chip in the rack, never neither', () => {
  for (const board of Object.values(BOARDS)) {
    const map = buildMap(board)
    for (const bend of BENDS) {
      const drawn = box(map, bend.group.replace(/\W+/g, '_'))!
      expect(['stage', 'chip']).toContain(drawn.kind)
    }
  }
})

test('every bend rides in an empty rack', () => {
  const map = buildMap(BOARDS.bare!)
  expect(box(map, 'rack')!.door).toBeUndefined()
  const bends = new Set<string>(BENDS.map(b => b.group))
  expect(
    map.nodes.filter(n => n.kind === 'chip' && bends.has(n.door ?? '')),
  ).toHaveLength(BENDS.length)
})

test('a wire label opens what it picks up, the wire itself the bay', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
  })
  expect(box(map, 'wire0')?.door).toBe('Body contact')
  expect(hop(map, 'wire0', 'Wraith')?.door).toBe('Patch bay')
})

test('a wire aims at the knob it sets, and so does a depth reading', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
    fbAmt: 0.4,
  })
  expect(hop(map, 'wire0', 'Wraith')?.key).toBe('mod0Depth')
  expect(box(map, 'wire0')).toMatchObject({
    valueDoor: 'Patch bay',
    valueKey: 'mod0Depth',
  })
  expect(hop(map, 'Output', 'Feedback_bus')?.key).toBe('fbAmt')
  const svg = serialize(drawMap(map))
  expect(svg).toMatch(
    /data-door="Patch bay" data-key="mod0Depth"[^>]*>\s*<text[^>]*>0\.80/,
  )
})

test('a bridged trigger line draws between the two boxes', () => {
  const stock = buildMap(DEFAULT_CONTROLS)
  expect(hop(stock, 'Clatter', 'Plinky')).toBeUndefined()
  // Nothing bridged, so the lane the bridges would run across says so rather
  // than the part coming off the map — as a chip, because it is a door and the
  // drawing keeps its plain captions in plain text.
  const note = box(stock, 'no_trig')!
  expect(note.door).toBe('Trigger patch')
  expect(note.kind).toBe('chip')

  const both = buildMap({
    ...DEFAULT_CONTROLS,
    trigToKeys: 1,
    trigToDrum: STEP_CHOICE,
  })
  const up = hop(both, 'Clatter', 'Plinky')!
  const down = hop(both, 'Plinky', 'Clatter')!
  expect(up.label?.text).toBe('kick → Plinky')
  expect(down.label?.text).toBe('Plinky → the step')
  expect(up.color).toBe(PANEL.hits)
  expect(down.color).toBe(PANEL.accent2)
  expect(up.dash).toBeTruthy()
  expect(up.door).toBe('Trigger patch')
  expect(both.doors).toContain('Trigger patch')
  expect(box(both, 'no_trig')).toBeUndefined()
})

// The third box on the board is on the end of two of these wires, and neither
// of them was on the drawing: the chip has no sequencer, so every note it plays
// arrives over one of them.
test('the kit’s line onto the FM chip is a bridge like the other two', () => {
  const struck = buildMap({ ...DEFAULT_CONTROLS, fmStruck: ANY_CHOICE })
  const trig = hop(struck, 'Clatter', 'Glint')!
  expect(trig.label?.text).toBe('any hit → Glint')
  expect(trig.color).toBe(PANEL.hits)
  expect(trig.dash).toBeTruthy()
  // It opens the trigger patch with the other two, which is where all four of
  // the board's trigger wires are drawn — a lane where one wire opened
  // somewhere else would be a lane you have to click to find out about.
  expect(trig.door).toBe('Trigger patch')
  expect(box(struck, 'no_trig')).toBeUndefined()
  checkLayout(struck)
})

// The wire off the toy's gate is the one that was always drawn, and it is not
// one of these: it came soldered, so it is neither dashed nor in the patch
// colour.
test('the key line is soldered and the bridges are patched', () => {
  const map = buildMap({ ...DEFAULT_CONTROLS, fmStruck: ANY_CHOICE })
  const key = hop(map, 'Plinky', 'Glint')!
  expect(key.color).toBe(PANEL.accent2)
  expect(key.dash).toBeUndefined()
})

// The bay and the pad are bolted to the board whether or not you have patched
// anything, the same as the feedback bus, so they sit at the foot of the
// drawing — where everything that goes round the path rather than along it is —
// with the one wire between them, since the pad reaches the board through the
// bay and nowhere else.
test('the bay and the pad sit at the foot, greyed until a wire is in one', () => {
  const off = buildMap(DEFAULT_CONTROLS)
  expect(box(off, 'Patch_bay')?.active).toBe(false)
  expect(box(off, 'Body_contact')?.active).toBe(false)
  expect(hop(off, 'Body_contact', 'Patch_bay')?.color).toBe(PANEL.dim)
  expect(box(off, 'Patch_bay')!.y).toBeGreaterThan(box(off, 'Feedback_bus')!.y)

  const wired = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 5,
    mod0Dest: 6,
    mod0Depth: 0.8,
  })
  expect(box(wired, 'Patch_bay')?.active).toBe(true)
  expect(box(wired, 'Body_contact')?.active).toBe(true)
  expect(hop(wired, 'Body_contact', 'Patch_bay')?.color).toBe(PANEL.mod)
})

// A wire onto another wire's depth lands in the bay rather than on any stage,
// which used to be a wire the map could not draw at all.
test("a wire onto another wire's depth draws onto the bay itself", () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 1,
    mod0Dest: 18,
    mod0Depth: 0.5,
  })
  expect(hop(map, 'wire0', 'Patch_bay')).toBeTruthy()
})

test.each([
  ['the bay', { mod0Src: 1, mod0Dest: 18, mod0Depth: 0.5 }],
  ['the middle of the top row', { fmLevel: 0.6, pcmLevel: 0.5, mod0Src: 3 }],
])('a wire label onto %s hangs in the gutter, clear of every box', (_, set) => {
  const map = buildMap(
    { ...DEFAULT_CONTROLS, mod0Dest: 29, ...set },
    { wrap: true, live: true },
  )
  const label = box(map, 'wire0')!
  const left = label.anchor === 'end' ? label.x - label.w : label.x
  const boxes = map.nodes.filter(b => b.kind === 'stage' || b.kind === 'inst')
  for (const n of boxes)
    expect(
      left + label.w <= n.x ||
        n.x + n.w <= left ||
        label.y + label.h <= n.y ||
        n.y + n.h <= label.y,
      n.id,
    ).toBe(true)
})

test('a wire off a trigger line opens the box it picks up from', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 9,
    mod0Dest: 0,
    mod0Depth: 1,
    filtMix: 0.5,
  })
  expect(box(map, 'wire0')?.label).toContain('drum hit')
  expect(box(map, 'wire0')?.door).toBe('Clatter')
})

test('a wire onto the feedback amount draws onto the bus', () => {
  const map = buildMap({
    ...DEFAULT_CONTROLS,
    mod0Src: 6,
    mod0Dest: 8,
    mod0Depth: 1,
  })
  expect(hop(map, 'wire0', 'Feedback_bus')).toBeTruthy()
})

// Folding lets the panel's column hold the map: two columns of about
// equal height, and the source row snaked onto two lines.
// Folded, the four sources off the rail stack two and two, so the band is a
// row deeper than it is straight and the height saves less than the width.
test('the fold halves the drawing and hands the path across', () => {
  const straight = buildMap(DEFAULT_CONTROLS, { wrap: false })
  const folded = buildMap(DEFAULT_CONTROLS, { wrap: true })
  expect(folded.height).toBeLessThan(straight.height * 0.86)
  expect(folded.width).toBeLessThan(straight.width)
  const fold = folded.wires.find(w => w.id === 'fold')!
  expect(fold.color).toBe(PANEL.accent)
  expect(box(folded, fold.to)!.x).toBeGreaterThan(box(folded, fold.from)!.x)
})

test('the folded drawing centres its boxes in the svg', () => {
  const map = buildMap(DEFAULT_CONTROLS, { wrap: true })
  const boxes = map.nodes.filter(n => n.kind === 'stage')
  const left = Math.min(...boxes.map(n => n.x))
  const right = Math.max(...boxes.map(n => n.x + n.w))
  expect(left).toBeCloseTo(map.width - right, 0)
})

test.each(Object.entries(BOARDS))('the loop holds together: %s', (_, board) =>
  checkLayout(buildMap(board, { wrap: true, loop: true })),
)

test('the loop runs the second column up, with the feedback bus above Output', () => {
  const map = buildMap(DEFAULT_CONTROLS, { wrap: true, loop: true })
  const [mix, bus, out] = ['mix', 'Feedback_bus', 'Output'].map(id =>
    box(map, id)!,
  )
  expect(out!.x).toBe(bus!.x)
  expect(bus!.y + bus!.h).toBeLessThan(out!.y)
  expect(mix!.y + mix!.h).toBeLessThan(bus!.y)
  const fold = map.wires.find(w => w.id === 'fold')!
  expect(box(map, fold.to)!.y).toBeGreaterThan(out!.y)
  expect(hop(map, 'Feedback_bus', 'mix')).toBeTruthy()
  expect(map.wires.find(w => w.id === 'fb-out')!.from).toBe('Output')
  checkLayout(map)
})

test('the folded band is an even grid, with a caption over the foot row', () => {
  const map = buildMap(DEFAULT_CONTROLS, { wrap: true, loop: true })
  const chaos = box(map, 'Chaos_osc')!
  const noise = box(map, 'Noise_crackle')!
  const sampler = box(map, 'Spool')!
  const tape = box(map, 'Layercake')!
  expect(sampler.x).toBe(chaos.x)
  expect(sampler.w).toBe(chaos.w)
  expect(tape.x).toBe(noise.x)
  expect(noise.y).toBe(chaos.y)
  const caption = box(map, 'fittings')!
  const bay = box(map, 'Patch_bay')!
  expect(caption.label).toBe('fittings')
  expect(caption.y + caption.h).toBeLessThanOrEqual(bay.y)
})

test('the loop folds the usual way where the feedback lands off the mix bus', () => {
  const to = (loop: boolean) =>
    buildMap({ ...DEFAULT_CONTROLS, fbDest: 1 }, { wrap: true, loop })
  expect(to(true).nodes.map(n => [n.id, n.x, n.y])).toEqual(
    to(false).nodes.map(n => [n.id, n.x, n.y]),
  )
})

test('a patch wire onto any destination draws onto that destination’s box', () => {
  const board: Controls = {
    ...DEFAULT_CONTROLS,
    ...HEAVY,
    oscLevel: 0.5,
    noiseLevel: 0.5,
    sampleLevel: 0.5,
    echoLevel: 0.5,
  }
  const slottedIn = (group: string) => {
    const bend = BENDS.findIndex(b => b.group === group) + 1
    return bend ? { bendSlot4: bend } : {}
  }
  expect(WIRE_TARGET.length).toBe(N_DEST)
  const undrawn: string[] = []
  for (let dest = 0; dest < N_DEST; dest++) {
    if (!WIRE_TARGET[dest]) continue
    const map = buildMap({
      ...board,
      ...slottedIn(WIRE_TARGET[dest]!),
      mod0Src: 1,
      mod0Dest: dest,
      mod0Depth: 1,
    })
    const wire = map.wires.find(w => w.from === 'wire0')
    const want = WIRE_TARGET[dest]!.replace(/\W+/g, '_')
    if (wire?.to !== want)
      undrawn.push(`${dest}→${WIRE_TARGET[dest]} (${wire?.to})`)
  }
  expect(undrawn).toEqual([])
})

test('a pedal with its face on the bench says so on its box and the others do not', () => {
  const drawn = (benched: string[]) =>
    serialize(drawMap(buildMap(DEFAULT_CONTROLS, { benched })))
  expect(drawn([])).not.toContain('on the bench')
  const one = drawn(['Ember'])
  expect(one.match(/on the bench/g)).toHaveLength(1)
  expect(one).toContain('class="benched"')
})

test('the panel palette matches the tokens it copies', () => {
  const css = ['node_modules/skillet-shared/dist/tokens.css', 'src/theme.css']
    .map(f => readFileSync(f, 'utf8'))
    .join('\n')
  const token = (name: string) =>
    new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(css)?.[1]
  expect({
    bg: PANEL.bg,
    fg: PANEL.fg,
    dim: PANEL.dim,
    border: PANEL.border,
    accent: PANEL.accent,
    accent2: PANEL.accent2,
    hits: PANEL.hits,
    audio: PANEL.audio,
    mod: PANEL.mod,
    raise: PANEL.raise,
  }).toEqual({
    bg: token('surface'),
    fg: token('fg'),
    dim: token('fg4'),
    border: token('border-hover'),
    accent: token('accent'),
    accent2: token('accent2'),
    hits: token('hits'),
    audio: token('audio'),
    mod: token('mod'),
    raise: token('surface-raised'),
  })
})

test('a bypassed pedal and a muted source draw idle whatever their level', () => {
  const on = buildMap({ ...DEFAULT_CONTROLS, dlyMix: 0.5, fmLevel: 1 })
  expect(box(on, 'Wraith')!.active).toBe(true)
  expect(box(on, 'Glint')!.active).toBe(true)
  const off = buildMap({
    ...DEFAULT_CONTROLS,
    dlyMix: 0.5,
    dlyMute: 1,
    fmLevel: 1,
    fmMute: 1,
  })
  expect(box(off, 'Wraith')!.active).toBe(false)
  expect(box(off, 'Glint')!.active).toBe(false)
})

test('a unit patched into a machine leaves the path and hangs under it', () => {
  const board = {
    ...DEFAULT_CONTROLS,
    drumLevel: 0.8,
    fmLevel: 0.6,
    ampMix: 0.8,
    combMix: 0.5,
    crushMix: 0.5,
    ampLines: lineFor('toyDrum'),
    combLines: lineFor('toyDrum'),
    crushLines: lineFor('fmChip'),
  }
  for (const wrap of [true, false]) {
    const map = buildMap(board, { wrap, loop: wrap })
    checkLayout(map)
    expect(box(map, 'into_Clatter')?.door).toBe('Clatter')
    expect(box(map, 'Ember')?.kind).toBe('chip')
    expect(box(map, 'Crusher')?.kind).toBe('chip')
    expect(hop(map, 'into_Clatter', 'Comb')).toBeDefined()
    expect(hop(map, 'Comb', 'Ember')).toBeDefined()
    expect(hop(map, 'into_Glint', 'Crusher')).toBeDefined()
    expect(box(map, 'Ember')!.y).toBeLessThan(box(map, 'mix')!.y)
  }
  expect(onBoard(board)).toContain('Clatter')
})

test('a unit on several machines hangs under a head that names them all', () => {
  const board = {
    ...DEFAULT_CONTROLS,
    drumLevel: 0.8,
    echoLevel: 0.6,
    echoLines: lineFor('toyDrum', 'toyChip'),
  }
  for (const wrap of [true, false]) {
    const map = buildMap(board, { wrap, loop: wrap })
    checkLayout(map)
    const head = box(map, 'into_Plinky_Clatter')
    expect(head?.label).toBe('Plinky + Clatter')
    expect(head?.door).toBe('Plinky')
    expect(hop(map, 'into_Plinky_Clatter', 'Ricochet')).toBeDefined()
  }
  expect(onBoard(board)).toContain('Clatter')
  expect(onBoard(board)).toContain('Plinky')
})

const BOTH_ROWS = new Set([
  'Plinky',
  'Glint',
  'Clatter',
  'Growler',
  'Howler',
  'Prattle',
])

test.each(Object.entries({ ...BOARDS, 'both rows': DEFAULT_CONTROLS }))(
  'the board drops onto the mix bus: %s',
  (name, board) => {
    const map = buildMap(board, {
      wrap: true,
      loop: true,
      ...(name === 'both rows' && { shown: BOTH_ROWS }),
    })
    const mix = box(map, 'mix')!
    const drop = map.wires.find(w => w.id === 'collect-mix')!
    const x = Number(/L([\d.]+) [\d.]+$/.exec(drop.d)![1])
    expect(x).toBeGreaterThan(mix.x)
    expect(x).toBeLessThan(mix.x + mix.w)
  },
)

test.each([
  ['every stage', undefined],
  ['both rows', new Set([...BOTH_ROWS, 'Mix bus', 'Output'])],
  ['the top row', new Set(['Plinky', 'Glint', 'Parlor', 'Mix bus', 'Output'])],
] as const)('a wire onto any destination lays out clean: %s', (_, shown) => {
  for (const [dest, target] of WIRE_TARGET.entries()) {
    if (!target) continue
    const board = {
      ...DEFAULT_CONTROLS,
      mod0Src: 1,
      mod0Dest: dest,
      mod0Depth: 0.5,
    }
    for (const live of [true, false])
      checkLayout(buildMap(board, { wrap: true, loop: true, live, shown }))
  }
})
