import { ROM_ADDR_LINES } from '../dsp/stages/roms.ts'
import { keyOf, type CardStage } from './cards.ts'
import { sliderFor } from './controls/index.ts'
import { MEMORY_FAULTS } from './controls/monoCard.ts'

import type { ControlKey } from '../controls.ts'
import type { CardSuffix } from '../monoCard.ts'

// Each bus a fault can reach, one trace a bit with the lowest on top. The
// drawing reads the faulted trace and its fault off the board.

export interface Ribbon {
  line: ControlKey
  fault: ControlKey
  /** Which neighbouring pair of wires is crossed, 0 for none. */
  cross?: ControlKey
}

type Pin =
  | { link: number; line: number }
  | { chip: number; pin: string; line?: undefined }

// A wire soldered from one trace onto another trace or onto a chip's pin.
export interface Tap {
  /** 0 is no wire; n leaves from trace n − 1 of the link's last ribbon. */
  key: ControlKey
  also?: ControlKey
  link: number
  onto: (also: number) => Pin
  /** The label on the wire, whatever the knobs say. */
  name: string
  /** The wire's tooltip: what the knobs make it do. */
  says: (value: number, also: number) => string
}

// A wire into the top of a chip, from above the drawing or out of another chip
// or ribbon. Set `always` to draw the wire with its knob at zero.
export interface Feed {
  key: ControlKey
  chip: number
  from?: { chip: number } | { link: number }
  always?: boolean
  name: string
  says: (value: number) => string
}

// A wire from off the chip soldered across the lowest `value` traces of the
// link's first ribbon.
export interface Inject {
  key: ControlKey
  link: number
  name: string
  says: (value: number) => string
}

export interface BusRow {
  /** A stack in a column puts one chip beside each ribbon of the link after it. */
  chips: (string | string[])[]
  links: Ribbon[][]
  taps?: Tap[]
  feeds?: Feed[]
  injects?: Inject[]
}

export interface BusSpec {
  label: string
  cut: ControlKey
  rows: BusRow[]
}

export const choice = (key: ControlKey, value: number) =>
  sliderFor(key).choices![Math.round(value)]!

const ribbon = (
  line: ControlKey,
  fault: ControlKey,
  cross?: ControlKey,
): Ribbon => ({ line, fault, cross })

// A voice card's melody memory: the counter's step number in, the note word
// with its accent and slide bits out, and the write enable that leaks the word
// back into the next cell.
function memoryBus(stage: CardStage): BusSpec {
  const k = <S extends CardSuffix>(suffix: S) => keyOf(stage, suffix)
  return {
    label: `${stage.toLowerCase()} memory bus wiring`,
    cut: k('SeqBusCut'),
    rows: [
      {
        chips: ['counter', 'RAM', 'voice'],
        links: [
          [ribbon(k('SeqAddrLine'), k('SeqAddrFault'), k('SeqAddrCross'))],
          [ribbon(k('SeqDataLine'), k('SeqDataFault'))],
        ],
        feeds: [
          {
            key: k('SeqCarry'),
            chip: 0,
            name: 'carry',
            says: v => `carry cut, ${choice(k('SeqCarry'), v)}`,
          },
          {
            key: k('SeqLeak'),
            chip: 1,
            from: { link: 1 },
            name: 'write enable',
            says: v => `write enable leaks ${Math.round(v * 100)}%`,
          },
        ],
      },
    ],
  }
}

export const BUS_SPECS: Record<string, BusSpec> = {
  [`Growler|${MEMORY_FAULTS}`]: memoryBus('Growler'),
  [`Howler|${MEMORY_FAULTS}`]: memoryBus('Howler'),
  'Plinky|fault on the bus': {
    label: 'plinky bus wiring',
    cut: 'chipBusCut',
    rows: [
      {
        chips: [['song select', 'counter'], 'ROM', 'note table', 'divider'],
        links: [
          [
            ribbon('chipBankLine', 'chipBankFault'),
            ribbon('chipAddrLine', 'chipAddrFault'),
          ],
          [ribbon('chipDataLine', 'chipDataFault')],
          [ribbon('chipDivLine', 'chipDivFault')],
        ],
        taps: [
          {
            key: 'chipLoopFrom',
            also: 'chipLoopTo',
            link: 1,
            onto: to =>
              to < ROM_ADDR_LINES
                ? { link: 0, line: to }
                : { chip: 0, pin: 'reset' },
            name: 'loop wire',
            says: (from, to) =>
              `loop wire ${choice('chipLoopFrom', from)} → ${choice('chipLoopTo', to)}`,
          },
        ],
      },
    ],
  },
  'Clatter|fault on the bus': {
    label: 'drum machine bus wiring',
    cut: 'drumBusCut',
    rows: [
      {
        chips: ['counter', 'pattern memory', 'voices'],
        links: [
          [ribbon('drumAddrLine', 'drumAddrFault')],
          [ribbon('drumDataLine', 'drumDataFault')],
        ],
        taps: [
          {
            key: 'drumReset',
            link: 1,
            onto: () => ({ chip: 0, pin: 'clear' }),
            name: 'reset',
            says: v => `reset ${choice('drumReset', v)}`,
          },
        ],
        feeds: [
          {
            key: 'drumSlip',
            chip: 0,
            always: true,
            name: 'clock',
            says: v => (v > 0 ? 'clock slips' : 'clock'),
          },
          {
            key: 'drumLoop',
            chip: 1,
            from: { link: 1 },
            name: 'loop',
            says: v => `loop ${choice('drumLoop', v)}`,
          },
        ],
      },
    ],
  },
  'Clatter|Sample ROM': {
    label: 'drum sample ROM bus wiring',
    cut: 'drumBusCut',
    rows: [
      {
        chips: ['voice counters', 'sample ROM', 'DAC'],
        links: [
          [ribbon('drumRomAddrLine', 'drumRomAddrFault')],
          [ribbon('drumRomDataLine', 'drumRomDataFault')],
        ],
      },
    ],
  },
  'Parlor|fault on the bus': {
    label: 'parlor bus wiring',
    cut: 'pcmBusCut',
    rows: [
      {
        chips: ['counter', 'sample ROM', 'DAC'],
        links: [
          [ribbon('pcmAddrLine', 'pcmAddrFault', 'pcmAddrCross')],
          [ribbon('pcmDataLine', 'pcmDataFault', 'pcmDataCross')],
        ],
      },
    ],
  },
  'Crusher|fault on the bus': {
    label: 'crusher bus wiring',
    cut: 'crushBusCut',
    rows: [
      {
        chips: ['converter', 'DAC'],
        links: [[ribbon('crushDataLine', 'crushDataFault')]],
      },
    ],
  },
  'Glitch buffer|fault on the bus': {
    label: 'glitch buffer bus wiring',
    cut: 'glitchBusCut',
    rows: [
      {
        chips: ['controller', 'anti-skip RAM'],
        links: [[ribbon('glitchAddrLine', 'glitchAddrFault')]],
      },
    ],
  },
  'Glint|fault on the bus': {
    label: 'glint bus wiring',
    cut: 'fmBusCut',
    rows: [
      {
        chips: ['processor', 'registers'],
        links: [
          [
            ribbon('fmDataLine', 'fmDataFault'),
            ribbon('fmAddrLine', 'fmAddrFault'),
          ],
        ],
        feeds: [
          {
            key: 'fmStrobe',
            chip: 1,
            from: { chip: 0 },
            always: true,
            name: 'strobe',
            says: v => (v > 0 ? 'strobe slips' : 'strobe'),
          },
        ],
        injects: [
          {
            key: 'fmToyBus',
            link: 0,
            name: 'toy out',
            says: v => `toy out on D0–D${v - 1}`,
          },
          {
            key: 'fmSelfBus',
            link: 0,
            name: 'Glint out',
            says: v => `Glint out on D0–D${v - 1}`,
          },
        ],
      },
      {
        chips: ['instrument', 'patch table', 'operators'],
        links: [
          [ribbon('fmPatchLine', 'fmPatchFault')],
          [ribbon('fmPatchDataLine', 'fmPatchDataFault')],
        ],
      },
      {
        chips: ['phase', 'sine table', 'output'],
        links: [
          [ribbon('fmWaveLine', 'fmWaveFault')],
          [ribbon('fmWaveDataLine', 'fmWaveDataFault')],
        ],
      },
      {
        chips: ['adder', 'exp table'],
        links: [[ribbon('fmExpLine', 'fmExpFault')]],
      },
      {
        chips: ['multiplier', 'accumulator'],
        links: [[ribbon('fmIncLine', 'fmIncFault')]],
        feeds: [
          {
            key: 'fmCarry',
            chip: 1,
            name: 'carry',
            says: v => `carry cut, ${choice('fmCarry', v)}`,
          },
        ],
      },
    ],
  },
  'Prattle|fault on the bus': {
    label: 'prattle bus wiring',
    cut: 'talkBusCut',
    rows: [
      {
        chips: ['frame ROM', 'coefficient ROM', 'lattice'],
        links: [
          [ribbon('talkAddrLine', 'talkAddrFault')],
          [ribbon('talkDataLine', 'talkDataFault')],
        ],
      },
    ],
  },
  'Prattle|pitch latch': {
    label: 'prattle pitch latch wiring',
    cut: 'talkBusCut',
    rows: [
      {
        chips: ['frame ROM', 'pitch latch'],
        links: [[ribbon('talkPitchLine', 'talkPitchFault')]],
      },
    ],
  },
}
