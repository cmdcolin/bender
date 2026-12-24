import { choiceValue } from '../../ui/controls/index.ts'
import { kit, lead, line, tune } from '../../ui/presets/write.ts'
import { chain, wires, type WildShelf } from './wild.ts'

import type { Controls } from '../../controls.ts'

// Small tunes on a worn cassette. The hiss holds one level and the pitch holds
// still: what wears is the top end, the level and the room.

const EIGHTHS: Partial<Controls> = {
  chipSync: choiceValue('chipSync', 'eighths'),
  monoSeqSync: choiceValue('monoSeqSync', 'eighths'),
  leadSeqSync: choiceValue('leadSeqSync', 'eighths'),
}

/** Parlor playing the memory's three lanes as chords, each ringing over the
    next. */
const CHORDS: Partial<Controls> = {
  pcmKeyGate: choiceValue('pcmKeyGate', 'all lanes'),
  pcmEnds: choiceValue('pcmEnds', 'as written'),
  pcmPoly: choiceValue('pcmPoly', '8'),
}

const CASSETTE: Partial<Controls> = {
  tapeMix: 1,
  tapeFormat: choiceValue('tapeFormat', 'cassette'),
  tapeSpeed: choiceValue('tapeSpeed', '1⅞ ips'),
  tapeWow: 0.02,
  tapeFlutter: 0.08,
}

/** Growler as one soft triangle under or over the chords. */
const TRIANGLE: Partial<Controls> = {
  monoWave1: choiceValue('monoWave1', 'triangle'),
  monoRange1: choiceValue('monoRange1', '8′'),
  monoMix1: 0.9,
  monoMix2: 0,
  monoMix3: 0,
  monoContour: 0,
  monoCutoff: 1100,
  monoEmph: 0.1,
  monoDrive: 0.8,
  monoGate: 0.9,
  monoAA: 0.03,
  monoAR: 0.9,
}

export const WORN_TAPE: WildShelf = {
  name: 'Worn tape',
  wilds: [
    {
      id: 'feltroom',
      name: 'A felt piano on an old cassette',
      blurb:
        'A felt piano picks out broken chords while a soft synth doubles the tune, and the tape under them loses its top and falls apart.',
      stages: ['parlor', 'growler', 'comb', 'rackverb', 'tape'],
      board: {
        ...tune(
          'C4 G#4 G4 . C4 . D#4 . | C4 F4 . G#3 C4 . F4 . | C#4 F4 . A#3 G#4 . F4 . | D#4 A#3 . G3 C#4 . C4 .',
          'G#3 ~ ~ ~ ~ ~ ~ . | F3 ~ ~ ~ ~ ~ ~ . | F3 ~ ~ ~ ~ ~ ~ . | D#3 ~ ~ ~ ~ ~ ~ .',
          'F2 ~ ~ ~ C3 ~ ~ ~ | C#3 ~ ~ ~ ~ ~ ~ ~ | A#2 ~ ~ ~ F2 ~ ~ ~ | D#3 ~ ~ ~ ~ ~ C3 ~',
        ),
        ...line(
          '. . G4 ~ ~ ~ D#4 ~ | C4 ~ ~ ~ . . . . | . . F4 ~ ~ ~ G#4 ~ | G4 ~ ~ ~ . .',
        ),
        ...EIGHTHS,
        ...CHORDS,
        ...TRIANGLE,
        ...CASSETTE,
        ...chain('Comb', 'Rack verb'),
        chipLevel: 0,
        drumLevel: 0,
        drumBpm: 64,
        pcmVoice: choiceValue('pcmVoice', 'felt piano'),
        pcmTone: 3800,
        pcmRelease: 0.9,
        monoLevel: 0.9,
        combHz: 87.3,
        combFb: 0.93,
        rackSize: 1.4,
        rackDamp: 0.6,
        rackWander: 0.2,
      },
      across: {
        name: 'worn',
        moves: [
          ['tapeDirt', 0.15, 1],
          ['tapeDrive', 4, 15],
          ['tapeHiss', 0.4, 0.75],
          ['tapeDrop', 0, 0.8, 'late'],
          ['tapeAzimuth', 0, 0.8, 'late'],
          ['pcmClockX', 1, 0.5, 'end'],
        ],
      },
      up: {
        name: 'washed out',
        moves: [
          ['rackMix', 0.22, 0.85],
          ['rackDecay', 0.75, 0.98],
          ['combMix', 0.1, 0.5, 'late'],
          ['pcmAttack', 0, 1.2, 'late'],
          ['pcmLevel', 1.3, 1.9],
        ],
      },
      start: [0.25, 0.2],
      move: {
        places: [
          [0.25, 0.2],
          [0.5, 0.35],
          [0.3, 0.65],
          [0.7, 0.45],
        ],
        bars: 32,
      },
      throws: ['brake', 'stop', 'cut'],
    },
    {
      id: 'slowtide',
      name: 'Slow chords under a drifting filter',
      blurb:
        'Chords swell into each other through a filter that wanders open and shut, while a line of a different length passes over them.',
      stages: ['parlor', 'howler', 'growler', 'chorale', 'rackverb', 'tape'],
      board: {
        ...tune(
          'G4 ~ F4 ~ | G4 ~ ~ ~ | F4 ~ ~ D4 | D#4 ~ ~ ~ | D#4 ~ ~ F4 | F4 ~ ~ ~ | D#4 ~ D4 ~ | G4 ~ ~ ~',
          'C4 ~ ~ ~ | G#3 ~ ~ ~ | A#3 ~ ~ ~ | G3 ~ ~ ~ | C4 ~ ~ ~ | C4 ~ ~ ~ | G#3 ~ ~ ~ | D#4 ~ ~ ~',
          'G#2 ~ ~ ~ | F2 ~ ~ ~ | G2 ~ ~ ~ | A#2 ~ ~ ~ | G#2 ~ ~ ~ | C#3 ~ ~ ~ | A#2 ~ ~ ~ | C3 ~ ~ ~',
        ),
        // Eleven steps against thirty-two, so the two only line up again after
        // eleven rounds of the chords.
        ...line('G4 ~ ~ A#4 ~ . . . F4 ~ .'),
        ...EIGHTHS,
        chipSync: choiceValue('chipSync', 'quarters'),
        ...CHORDS,
        ...TRIANGLE,
        monoRange1: choiceValue('monoRange1', '4′'),
        monoCutoff: 1600,
        ...CASSETTE,
        ...chain('Rack verb'),
        ...wires(['LFO', 'lead cutoff', 0.3]),
        modLfoHz: 0.07,
        modLfoShape: choiceValue('modLfoShape', 'sine'),
        chipLevel: 0,
        drumLevel: 0,
        drumBpm: 60,
        // Most of Parlor comes through Howler's filter, Howler's own
        // oscillators off.
        pcmLevel: 0.4,
        pcmEnv: choiceValue('pcmEnv', 'pad'),
        pcmVoice: choiceValue('pcmVoice', 'synth pad'),
        pcmAttack: 0.7,
        pcmRelease: 2.6,
        leadKeyGate: choiceValue('leadKeyGate', 'yes, soldered'),
        leadLevel: 2.6,
        leadToyIn: 2,
        leadCordFrom: choiceValue('leadCordFrom', 'Parlor'),
        leadMix1: 0,
        leadMix2: 0,
        leadMix3: 0,
        leadContour: 0,
        leadDrive: 1,
        leadAA: 0.05,
        leadAS: 1,
        leadAR: 8,
        leadLeak: 1,
        ensMode: choiceValue('ensMode', 'ensemble'),
        ensRate: 0.2,
        ensDepth: 0.25,
        rackSize: 2,
        rackDamp: 0.6,
        rackWander: 0.2,
      },
      across: {
        name: 'opened',
        moves: [
          ['leadCutoff', 700, 5200],
          ['ensMix', 0.3, 0.6],
          ['tapeDrive', 4, 15],
          ['tapeDirt', 0.2, 0.9, 'late'],
          ['leadEmph', 0.15, 0.8, 'late'],
          ['tapeHiss', 0.4, 0.75],
        ],
      },
      up: {
        name: 'far away',
        moves: [
          ['rackMix', 0.3, 0.9],
          ['rackDecay', 0.78, 0.95],
          ['rackPre', 20, 180],
          ['monoLevel', 1.1, 0.4],
          ['pcmTone', 4000, 1200],
          ['pcmClockX', 1, 0.5, 'end'],
          ['tapeDrop', 0, 0.9, 'late'],
          ['rackClock', 1, 0.45, 'end'],
        ],
      },
      start: [0.25, 0.25],
      move: {
        places: [
          [0.25, 0.25],
          [0.45, 0.5],
          [0.2, 0.7],
          [0.6, 0.3],
        ],
        bars: 28,
      },
      throws: ['brake', 'stop', 'cut'],
    },
    {
      id: 'nextroom',
      name: 'A beat from the next room',
      blurb:
        'A muffled kick and a few hats keep time under a worn pad and a small lead, as if a party were going on two doors down.',
      stages: ['clatter', 'parlor', 'howler', 'rackverb', 'tape'],
      board: {
        ...kit({
          kick: 'x...x...x...x...',
          hat: '..x...x...x...x?',
          'open hat': '..........x?....',
        }),
        ...tune(
          'D#4 ~ ~ ~ | ~ ~ ~ D4 | C4 ~ ~ ~ | ~ ~ A#3 ~ | C4 ~ ~ ~ | ~ ~ D#4 ~ | A#3 ~ ~ ~ | ~ ~ C4 ~',
          'G3 ~ ~ ~ | ~ ~ ~ ~ | G#3 ~ ~ ~ | ~ ~ F3 ~ | G#3 ~ ~ ~ | ~ ~ ~ ~ | F3 ~ ~ ~ | ~ ~ ~ ~',
          'C3 ~ ~ ~ | ~ ~ ~ ~ | F2 ~ ~ ~ | ~ ~ A#2 ~ | G#2 ~ ~ ~ | ~ ~ ~ ~ | G2 ~ ~ ~ | ~ ~ ~ ~',
        ),
        ...lead(
          '. . . G4 ~ ~ . D#4 ~ ~ . . . . . . | . . . C5 ~ A#4 ~ ~ G4 ~ ~ . . .',
        ),
        ...CHORDS,
        ...CASSETTE,
        ...chain('Rack verb'),
        chipSync: choiceValue('chipSync', 'quarters'),
        chipLevel: 0,
        drumBpm: 112,
        drumTune: 0.8,
        drumDecay: 1.2,
        pcmLevel: 1.1,
        pcmEnv: choiceValue('pcmEnv', 'pad'),
        pcmVoice: choiceValue('pcmVoice', 'strings'),
        pcmTone: 2200,
        pcmRelease: 2.5,
        pcmDuck: 0.4,
        leadWave1: choiceValue('leadWave1', 'triangle'),
        leadMix2: 0,
        leadMix3: 0,
        leadContour: 0.6,
        leadCutoff: 1400,
        leadEmph: 0.15,
        leadAA: 0.02,
        leadAR: 0.6,
        rackSize: 1.6,
        rackDamp: 0.65,
      },
      across: {
        name: 'door closes',
        moves: [
          ['tapeDirt', 0.2, 1],
          ['drumLevel', 0.55, 1.3],
          ['tapeDrive', 5, 15],
          ['tapeHiss', 0.4, 0.8],
          ['tapeDrop', 0, 0.7, 'late'],
        ],
      },
      up: {
        name: 'echoing hall',
        moves: [
          ['rackMix', 0.2, 0.85],
          ['rackDecay', 0.7, 0.97],
          ['leadLevel', 0.5, 1.1],
          ['drumRing', 0.4, 0.75, 'late'],
          ['rackPre', 20, 240],
        ],
      },
      start: [0.25, 0.2],
      move: {
        places: [
          [0.25, 0.2],
          [0.5, 0.5],
          [0.75, 0.3],
          [0.4, 0.7],
        ],
        bars: 32,
      },
      throws: ['brake', 'drop', 'cut'],
    },
    {
      id: 'lowroom',
      name: 'A low piano that never comes round',
      blurb:
        'A felt piano keeps to its lower half while three lines of different lengths slide past each other, so no two rounds are the same.',
      stages: ['clatter', 'parlor', 'growler', 'howler', 'rackverb', 'tape'],
      board: {
        ...kit({ kick: 'g.....?...g.....', hat: '....g..?....g...' }),
        ...tune(
          '. . C#4 ~ | . . A#3 ~ | . . A#3 ~ | . . G#3 ~ | . . C#4 ~ | . . G#3 ~ | . . A#3 ~ | . . G#3 A#3',
          '. F3 ~ ~ | . C#3 ~ ~ | . F#3 ~ ~ | . D#3 ~ ~ | . F3 ~ ~ | . C#3 ~ ~ | . F#3 ~ ~ | . D#3 ~ ~',
          'A#2 ~ ~ ~ | F#2 ~ ~ ~ | D#2 ~ ~ ~ | F2 ~ ~ ~ | G#2 ~ ~ ~ | F#2 ~ ~ ~ | B2 ~ ~ ~ | F2 ~ ~ ~',
        ),
        ...line(
          'F4 G#4 . C#5 ~ G#4 F4 . A#4 ~ . F4 G#4 . D#4 ~ F4 . . C#5 ~ A#4 . F4 D#4 ~ .',
        ),
        ...lead('. . F5 ~ ~ ~ D#5 ~ C#5 ~ ~ ~ ~ . . . . A#4 ~ C#5 ~ ~ .'),
        ...CHORDS,
        ...TRIANGLE,
        ...CASSETTE,
        ...chain('Rack verb'),
        chipSync: choiceValue('chipSync', 'quarters'),
        monoSeqSync: choiceValue('monoSeqSync', 'eighths'),
        // Growler's memory is the piano's right hand, and Growler doubles its bass.
        monoSeqTo: choiceValue('monoSeqTo', 'Parlor'),
        monoKeyGate: choiceValue('monoKeyGate', 'lane 3'),
        leadSeqSync: choiceValue('leadSeqSync', 'dotted eighths'),
        chipLevel: 0,
        drumBpm: 80,
        drumLevel: 0.5,
        drumTune: 0.8,
        drumDecay: 1.2,
        pcmVoice: choiceValue('pcmVoice', 'felt piano'),
        pcmRelease: 1.1,
        pcmLevel: 1.4,
        pcmDuck: 0.15,
        monoCutoff: 700,
        monoAR: 1.2,
        leadWave1: choiceValue('leadWave1', 'triangle'),
        leadMix1: 0.9,
        leadMix2: 0,
        leadMix3: 0,
        leadContour: 0,
        leadCutoff: 1500,
        leadEmph: 0.1,
        leadDrive: 0.8,
        leadAA: 0.04,
        leadAR: 0.9,
        rackSize: 1.4,
        rackDamp: 0.6,
        rackWander: 0.2,
      },
      across: {
        name: 'worn',
        moves: [
          ['tapeDirt', 0.2, 1],
          ['tapeDrive', 4, 14],
          ['tapeHiss', 0.4, 0.7],
          ['tapeDrop', 0, 0.6, 'late'],
        ],
      },
      up: {
        name: 'far away',
        moves: [
          ['rackMix', 0.2, 0.9],
          ['pcmTone', 3800, 1300],
          ['rackPre', 20, 160],
          ['pcmClockX', 1, 0.5, 'end'],
          ['rackClock', 1, 0.5, 'end'],
          ['rackDecay', 0.74, 0.96],
          ['pcmAttack', 0, 0.9, 'late'],
          ['leadLevel', 0.9, 1.8],
          ['monoLevel', 0.65, 0.3],
        ],
      },
      start: [0.25, 0.2],
      move: {
        places: [
          [0.25, 0.2],
          [0.5, 0.4],
          [0.3, 0.7],
          [0.65, 0.3],
        ],
        bars: 40,
      },
      throws: ['brake', 'drop', 'cut'],
    },
  ],
}
