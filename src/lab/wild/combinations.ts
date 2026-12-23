import { phraseControls } from '../../prattle.ts'
import { choiceValue } from '../../ui/controls/index.ts'
import { kit, line } from '../../ui/presets/write.ts'
import { chain, wires, type WildShelf } from './wild.ts'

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
  ],
}
