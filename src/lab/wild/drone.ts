import { choiceValue } from '../../ui/controls/index.ts'
import { kit, line } from '../../ui/presets/write.ts'
import { chain, type WildShelf } from './wild.ts'

export const DRONE: WildShelf = {
  name: 'Drone',
  wilds: [
    {
      id: 'arguing',
      name: 'Two oscillators argue',
      blurb:
        'Two oscillators pull at each other through a valve amp while a cheap octave circuit tries to follow them and keeps losing its place.',
      stages: ['chaos', 'octave', 'ember', 'boing'],
      board: {
        chipLevel: 0,
        drumLevel: 0,
        drumBpm: 60,
        ...chain('Octave'),
        oscLevel: 0.6,
        octMix: 0.7,
        ampMix: 1,
        ampCab: 2,
        revMix: 0.3,
        revDecayS: 6,
      },
      across: {
        name: 'pulling',
        moves: [
          ['oscXmod', 8, 5200, 'late'],
          ['oscBHz', 0.7, 190],
          ['octBreakHz', 1200, 90],
          ['octBounce', 0, 2, 'end'],
          ['revWarble', 0, 0.7],
        ],
      },
      up: {
        name: 'pitch and gain',
        moves: [
          ['oscAHz', 62, 1400],
          ['ampGain', 0.3, 0.95],
          ['ampTreble', 0.3, 0.8],
          ['octDiv', 0, 3],
          ['revHowl', 0, 0.7, 'late'],
        ],
      },
      start: [0.15, 0.1],
      move: {
        places: [
          [0.15, 0.1],
          [0.45, 0.2],
          [0.9, 0.5],
          [0.8, 0.95],
          [0.3, 0.6],
        ],
        bars: 6,
      },
      throws: ['dive', 'stop', 'cut'],
    },
    {
      id: 'selfpatched',
      name: 'A synth plugged into itself',
      blurb:
        'One low note has the synth’s own output patched back into its tuning and filter, so it tears itself apart and comes back.',
      stages: ['growler', 'ember', 'rackverb'],
      board: {
        ...line('C2 ~ ~ ~ ~ ~ ~ ~ | ~ ~ ~ ~ G2 ~ ~ ~'),
        chipLevel: 0,
        drumLevel: 0,
        drumBpm: 64,
        monoLevel: 0.9,
        monoContour: 1,
        ...chain('Rack verb'),
        ampMix: 0.6,
        ampCab: 1,
        rackDecay: 0.8,
      },
      across: {
        name: 'fed to itself',
        moves: [
          ['monoLoopCutoff', 0, 1],
          ['monoLoopSync', 0, 0.75, 'late'],
          ['monoLoopPitch', 0, 0.8, 'late'],
          ['monoFold', 0, 0.8, 'end'],
          ['ampGain', 0.3, 0.8],
        ],
      },
      up: {
        name: 'opening',
        moves: [
          ['monoCutoff', 140, 2600],
          ['monoEmph', 0.4, 1.02],
          ['monoChoke', 0, 0.55, 'end'],
          ['rackMix', 0.15, 0.6],
          ['rackSize', 0.8, 2],
        ],
      },
      start: [0.2, 0.2],
      move: {
        places: [
          [0.15, 0.15],
          [0.5, 0.35],
          [0.9, 0.55],
          [0.95, 0.9],
          [0.15, 0.6],
        ],
        bars: 8,
      },
      throws: ['dive', 'crash', 'cut'],
    },
    {
      id: 'amphears',
      name: 'The amp hears itself',
      blurb:
        'A bottle is tapped into springs and a failing valve amp until the amp starts to hear itself and howls.',
      stages: ['bottle', 'boing', 'ember'],
      board: {
        chipLevel: 0,
        ...kit({ bell: 'x.....x...x.....' }),
        drumLevel: 0,
        drumBpm: 72,
        bottleStruckBy: choiceValue('bottleStruckBy', 'bell'),
        bottleStrikes: 0,
        bottleFill: 0.45,
        bottleHold: 0.6,
        ampMix: 1,
        ampCab: 1,
        revBoing: 0.85,
      },
      across: {
        name: 'springs',
        moves: [
          ['revDecayS', 2, 14],
          ['revMix', 0.2, 0.85],
          ['revWarble', 0, 0.9, 'late'],
          ['bottleHard', 0.3, 1],
          ['bottleSize', 1.2, 0.5],
        ],
      },
      up: {
        name: 'amp failing',
        moves: [
          ['ampGain', 0.2, 1],
          ['ampMicro', 0, 1],
          ['ampTube', 0, 0.7, 'late'],
          ['ampMaster', 0.4, 0.8],
          ['bottleLevel', 2.6, 1.2],
          ['ampCap', 0, 0.8, 'end'],
        ],
      },
      start: [0.2, 0.15],
      move: {
        places: [
          [0.1, 0.15],
          [0.7, 0.2],
          [0.85, 0.75],
          [0.4, 0.95],
          [0.15, 0.5],
        ],
        bars: 8,
      },
      throws: ['crash', 'stop', 'cut'],
    },
  ],
}
