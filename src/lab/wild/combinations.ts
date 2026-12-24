import { lineFor } from '../../jacks.ts'
import { phraseControls } from '../../prattle.ts'
import { choiceValue } from '../../ui/controls/index.ts'
import { kit, line, tune } from '../../ui/presets/write.ts'
import { chain, laneA, wires, type WildShelf } from './wild.ts'

export const COMBINATIONS: WildShelf = {
  name: 'Combinations',
  wilds: [
    {
      id: 'eatsitself',
      name: 'The board eats itself',
      blurb:
        'The output goes back into the input through a comb and a frequency shifter, so each lap rings and climbs until the beat is gone.',
      stages: ['clatter', 'comb', 'shifter', 'feedback'],
      board: {
        ...kit({
          kick: 'x.....x...x.....',
          snare: '....x.......x..g',
          hat: 'x.xxx.x.x.xxx.x.',
          tom: '..............x.',
        }),
        ...chain('Comb', 'Freq shifter'),
        ...wires(['drum hit', 'comb pitch', 0.4]),
        chipLevel: 0,
        drumBpm: 112,
        drumTune: 0.8,
        combDampHz: 3500,
        shiftSplit: 1,
        fbSag: 0.4,
      },
      across: {
        name: 'fed back',
        moves: [
          ['fbAmt', 0.05, 1.3, 'early'],
          ['combFb', 0.5, 1.04, 'early'],
          ['combMix', 0.25, 0.8],
          ['shiftMix', 0.15, 0.75],
          ['drumLevel', 0.8, 0.45, 'end'],
        ],
      },
      up: {
        name: 'climb',
        moves: [
          ['shiftHz', 1.5, 330],
          ['combHz', 55, 520, 'late'],
          ['fbDelayMs', 260, 9],
          ['shiftFb', 0, 0.8, 'late'],
        ],
      },
      start: [0.1, 0.15],
      move: {
        places: [
          [0.1, 0.15],
          [0.55, 0.2],
          [0.95, 0.6],
          [0.7, 0.95],
          [0.3, 0.5],
        ],
        bars: 8,
      },
      throws: ['stutter', 'drop', 'cut'],
    },
    {
      id: 'meltingtoy',
      name: 'A talking toy melts',
      blurb:
        'A speech chip says its warning on the beat while a failing codec re-encodes it, until the words turn to liquid.',
      stages: ['clatter', 'prattle', 'codec', 'rackverb'],
      board: {
        ...kit({
          kick: 'x.........x.....',
          'open hat': '......x.........',
          hat: 'x..x..x.x..x..x.',
        }),
        ...phraseControls('machine error reboot'),
        ...chain('Codec', 'Rack verb'),
        chipLevel: 0,
        drumBpm: 92,
        drumLevel: 0.45,
        talkLevel: 1.4,
        talkStruck: choiceValue('talkStruck', 'hat'),
        codecMix: 1,
        codecFrame: choiceValue('codecFrame', 'huge'),
        rackDecay: 0.8,
      },
      across: {
        name: 'codec failing',
        moves: [
          ['codecRate', 128, 5],
          ['codecErrors', 0, 0.55, 'late'],
          ['codecFb', 0, 1.05],
          ['codecAlias', 0, 0.8],
          ['rackMix', 0.1, 0.5],
        ],
      },
      up: {
        name: 'voice melting',
        moves: [
          ['talkClock', 1.1, 0.35],
          ['talkFrameDiv', 0, 6],
          ['talkOvershoot', 0, 0.7, 'late'],
          ['talkStackSlip', 0, 0.5, 'end'],
        ],
      },
      start: [0.05, 0.05],
      throws: ['stutter', 'crush', 'reboot'],
    },
    {
      id: 'echotakesover',
      name: 'The echo takes over',
      blurb:
        'A bass line and a beat play into a tape echo whose repeats grow until they push the players out of the mix.',
      stages: ['clatter', 'growler', 'gnash', 'wraith', 'boing'],
      board: {
        ...kit({
          kick: 'x...x...x...x...',
          clap: '....x.......x...',
          'open hat': '..x...x...x...x.',
        }),
        ...line(
          'C3 . . C3 | . D#3 . . | C3 . G2 . | . A#2 . C4',
          'x....x......x..x',
        ),
        ...wires(['LFO', 'delay filt', 0.35]),
        chipLevel: 0,
        drumBpm: 124,
        monoCutoff: 420,
        monoEmph: 0.75,
        modLfoHz: 0.11,
        dlySend: 1,
        dlyLoopMode: choiceValue('dlyLoopMode', 'LP'),
        dlyBump: 0.4,
        dlyHiss: 0.2,
        stompLevel: 0.7,
        revDecayS: 5,
      },
      across: {
        name: 'echo',
        moves: [
          ['dlyFb', 0.25, 1.4, 'early'],
          ['dlyMix', 0.2, 1, 'early'],
          ['drumLevel', 0.8, 0.08, 'late'],
          ['monoLevel', 0.9, 0.1, 'late'],
          ['revMix', 0.05, 0.45],
        ],
      },
      up: {
        name: 'tape speed',
        moves: [
          ['delayMs', 484, 45],
          ['dlyLoopHz', 900, 3800],
          ['dlyLoopRes', 0.3, 0.95],
          ['stompMix', 0, 0.8],
          ['dlyRing', 0, 0.5, 'end'],
        ],
      },
      start: [0.2, 0.05],
      throws: ['spin', 'brake', 'crash'],
    },
    {
      id: 'dissolve',
      name: 'A beat dissolves',
      blurb:
        'The hits drop out of the beat one by one into a long ringing room, then the pad comes round and the beat comes back.',
      stages: ['clatter', 'comb', 'rackverb', 'chorale'],
      board: {
        ...kit({
          kick: '?..?..?...?..?..',
          snare: '....?..?.?..?...',
          hat: '?.???.?.?.???.?.',
          bell: '..?.....?....?..',
        }),
        ...chain('Comb', 'Rack verb'),
        chipLevel: 0,
        drumBpm: 136,
        combHz: 65.4,
        combDampHz: 5000,
        rackSize: 1.4,
      },
      across: {
        name: 'hits lost',
        moves: [
          ['rackMix', 0.05, 0.95],
          ['drumChance', 1, 0.15],
          ['rackDecay', 0.4, 0.98, 'early'],
          ['drumRot', 0, 0.4, 'late'],
          ['drumLevel', 0.7, 1.2, 'late'],
        ],
      },
      up: {
        name: 'ringing',
        moves: [
          ['combMix', 0, 0.85],
          ['combFb', 0.6, 0.98, 'early'],
          ['drumDecay', 0.8, 4],
          ['ensMix', 0, 0.7],
          ['rackClock', 1, 0.45, 'end'],
        ],
      },
      start: [0, 0],
      move: {
        places: [
          [0, 0],
          [0.5, 0.2],
          [1, 0.9],
          [0.6, 0.5],
        ],
        bars: 8,
      },
      throws: ['stutter', 'stop', 'drop'],
    },
    {
      id: 'sings',
      name: 'A speech chip sings the bass line',
      blurb:
        'A talking toy takes its pitch from the bass line, so its counting comes out as a tune, then the words stretch into one long vowel in a big room.',
      stages: ['clatter', 'growler', 'prattle', 'wraith', 'rackverb'],
      board: {
        ...kit({ kick: 'x.....x...x.....', hat: 'x...x...x...x...' }),
        ...line(
          'C3 ~ ~ ~ D#3 ~ ~ ~ | G3 ~ ~ ~ F3 ~ ~ ~ | G#2 ~ ~ ~ C3 ~ ~ ~ | A#2 ~ ~ ~ G2 ~ ~ ~',
        ),
        ...phraseControls('one two three four'),
        ...chain('Rack verb'),
        chipLevel: 0,
        drumBpm: 84,
        talkStruck: choiceValue('talkStruck', 'hat'),
        talkSingFrom: choiceValue('talkSingFrom', 'Growler'),
        // One plain triangle, so it crosses zero once a cycle and the chip reads
        // its pitch cleanly.
        monoWave1: choiceValue('monoWave1', 'triangle'),
        monoMix2: 0,
        monoMix3: 0,
        monoContour: 0,
        monoCutoff: 900,
        dlySync: choiceValue('dlySync', 'dotted eighths'),
        dlyLines: lineFor('prattle'),
        rackDecay: 0.85,
        rackSize: 1.6,
      },
      across: {
        name: 'words stretch',
        moves: [
          ['talkLevel', 1.8, 2.6],
          ['talkFrameDiv', 0, 7],
          ['talkOvershoot', 0, 0.6, 'late'],
          ['talkStackSlip', 0, 0.6, 'late'],
        ],
      },
      up: {
        name: 'choir',
        moves: [
          ['rackMix', 0.12, 0.75],
          ['dlyMix', 0.1, 0.6],
          ['dlyFb', 0.3, 0.95],
          ['monoLevel', 0.35, 0.8],
          ['drumLevel', 0.6, 0.3],
        ],
      },
      start: [0.1, 0.15],
      move: {
        places: [
          [0.1, 0.15],
          [0.45, 0.2],
          [0.8, 0.6],
          [0.95, 0.95],
          [0.3, 0.5],
        ],
        bars: 8,
      },
      throws: ['stutter', 'spin', 'cut'],
    },
    {
      id: 'scribbles',
      name: 'A toy scribbles on the chip beside it',
      blurb:
        'A toy keyboard is soldered onto the wires that program the chip beside it, so its tune rewrites the pitch and tone of every note that chip plays.',
      stages: ['plinky', 'clatter', 'glint', 'ricochet'],
      board: {
        ...kit({
          kick: 'x.......x.x.....',
          snare: '....x.......x...',
          hat: '..x...x?..x...x.',
        }),
        ...tune('C3 ~ . G3 . D#3 ~ . | A#2 ~ . F3 . D3 ~ .'),
        drumBpm: 104,
        fmVoice: choiceValue('fmVoice', 'e.piano'),
        echoMs: 430,
      },
      across: {
        name: 'wires on the bus',
        moves: [
          ['fmLevel', 0.8, 1.5],
          ['fmToyBus', 0, 6],
          ['fmBright', 0.6, 2.4],
          ['chipLevel', 0.15, 0.5],
        ],
      },
      up: {
        name: 'bits leak',
        moves: [
          ['echoLevel', 0.1, 0.7],
          ['fmFeedback', 1, 7],
          ['fmRot', 0, 0.12, 'late'],
          ['echoFb', 0.2, 0.8],
        ],
      },
      start: [0.15, 0.1],
      move: {
        places: [
          [0.15, 0.1],
          [0.5, 0.2],
          [0.8, 0.55],
          [1, 0.95],
          [0.3, 0.4],
        ],
        bars: 8,
      },
      throws: ['stutter', 'reboot', 'cut'],
    },
    {
      id: 'plucked',
      name: 'The drums play a string',
      blurb:
        'The drum machine is silent, but each of its hits plucks a string that steps through a small tune and rings on into springs and an echo.',
      stages: ['comb', 'boing', 'ricochet'],
      board: {
        ...kit({
          kick: 'x..x..x.x.x..x..',
          bell: '..x....x..x....?',
          tom: '.....x.....x....',
        }),
        ...chain('Comb'),
        // At this depth the lane reads in semitones above the string's own C.
        ...wires(['lane A', 'comb pitch', 0.5]),
        ...laneA(0, 0, 7, 7, 3, 3, 10, 10, 12, 12, 7, 7, 5, 5, 3, 3),
        chipLevel: 0,
        drumLevel: 0,
        drumBpm: 96,
        combMix: 1,
        combHz: 130.8,
        combPluck: 1,
        echoMode: choiceValue('echoMode', 'analog'),
        echoMs: 470,
        revBoing: 0.7,
      },
      across: {
        name: 'string slackens',
        moves: [
          ['combDampHz', 9000, 4000],
          ['combFb', 0.96, 1.03],
          ['combRail', 0, 0.4, 'late'],
          // The hits reach the string only on the bucket-brigade chips.
          ['combChip', 1, 3],
        ],
      },
      up: {
        name: 'room',
        moves: [
          ['revMix', 0.1, 0.6],
          ['echoLevel', 0.15, 0.9],
          ['echoFb', 0.3, 0.98],
          ['revDecayS', 2, 12],
        ],
      },
      start: [0.15, 0.2],
      move: {
        places: [
          [0.1, 0.1],
          [0.45, 0.3],
          [0.8, 0.7],
          [1, 0.9],
          [0.2, 0.6],
        ],
        bars: 8,
      },
      throws: ['crash', 'stop', 'cut'],
    },
  ],
}
