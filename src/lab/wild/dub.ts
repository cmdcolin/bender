import { lineFor } from '../../jacks.ts'
import { choiceValue } from '../../ui/controls/index.ts'
import { kit, line, tune } from '../../ui/presets/write.ts'
import { wires, type WildShelf } from './wild.ts'

export const DUB: WildShelf = {
  name: 'Dub',
  wilds: [
    {
      id: 'sharpechoes',
      name: 'The echoes come back sharp',
      blurb:
        'A bass stab drops into an echo whose loud repeats drag its clock, so each one comes back bent out of pitch.',
      stages: ['clatter', 'growler', 'ricochet', 'boing'],
      board: {
        ...kit({
          kick: 'x.......x.......',
          snare: '....x.......x...',
          hat: '..x...x...x...x?',
        }),
        ...line('D2 . . . . . D3 . | . . A2 . . . . .'),
        ...wires(['drum hit', 'echo time', 0.15]),
        chipLevel: 0,
        drumBpm: 88,
        monoCutoff: 700,
        monoContour: 2.5,
        echoMode: choiceValue('echoMode', 'analog'),
        echoLines: lineFor('monoSynth', 'toyDrum'),
        revBoing: 0.8,
      },
      across: {
        name: 'clock dragged',
        moves: [
          ['echoFb', 0.2, 1.35, 'early'],
          ['echoLevel', 0.35, 1, 'early'],
          ['echoPull', 0, 1],
          ['monoLevel', 1.3, 0.4, 'late'],
          ['drumLevel', 0.9, 0.2, 'late'],
          ['echoToneHz', 3000, 11000],
        ],
      },
      up: {
        name: 'shorter',
        moves: [
          ['echoMs', 510, 23],
          ['revMix', 0.1, 0.65],
          ['revDecayS', 2, 14],
          ['monoEmph', 0.6, 0.95],
          ['revHowl', 0, 0.55, 'late'],
        ],
      },
      start: [0.2, 0.1],
      move: {
        places: [
          [0.2, 0.1],
          [0.75, 0.15],
          [0.95, 0.55],
          [0.6, 0.9],
          [0.15, 0.45],
        ],
        bars: 8,
      },
      throws: ['spin', 'drop', 'cut'],
    },
    {
      id: 'readsthechip',
      name: 'A keyboard reads the chip beside it',
      blurb:
        'A home keyboard is soldered onto the sound chip next to it, so its choir turns into whatever numbers that chip is holding.',
      stages: ['clatter', 'glint', 'parlor', 'ricochet'],
      board: {
        ...kit({
          kick: 'x.........x.....',
          'open hat': '......x.......x.',
        }),
        ...tune('C4 ~ ~ . ~ . D#4 ~ | ~ . . . G3 ~ ~ .'),
        chipLevel: 0,
        drumBpm: 80,
        pcmVoice: choiceValue('pcmVoice', 'choir'),
        pcmEnv: choiceValue('pcmEnv', 'pad'),
        pcmChord: choiceValue('pcmChord', 'min9'),
        pcmRelease: 0.8,
        fmVoice: choiceValue('fmVoice', 'bell'),
        echoMode: choiceValue('echoMode', 'analog'),
        echoMs: 560,
      },
      across: {
        name: 'wires across',
        moves: [
          ['fmLevel', 0.15, 0.9],
          ['pcmGlint', 0, 8],
          ['fmFeedback', 0, 9, 'late'],
          ['pcmLevel', 2, 1.2],
          ['pcmLatch', 0, 1, 'late'],
          ['fmBright', 0.4, 2.8],
        ],
      },
      up: {
        name: 'echo',
        moves: [
          ['echoLevel', 0.2, 1],
          ['echoFb', 0.25, 1.1],
          ['pcmClockX', 1, 0.3],
          ['pcmWrite', 0, 0.35, 'end'],
          ['drumLevel', 0.6, 1],
        ],
      },
      start: [0.25, 0.2],
      move: {
        places: [
          [0.1, 0.2],
          [0.6, 0.3],
          [1, 0.55],
          [0.75, 0.9],
          [0.2, 0.6],
        ],
        bars: 8,
      },
      throws: ['spin', 'stutter', 'stop'],
    },
  ],
}
