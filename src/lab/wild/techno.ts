import { CONDS } from '../../drums.ts'
import { CODEC_STAMP } from '../../dsp/stages/codecCloud.ts'
import { GLITCH_CLOCK } from '../../dsp/stages/glitchBuf.ts'
import { SEQ_TO_FM } from '../../dsp/trigbus.ts'
import { lineFor } from '../../jacks.ts'
import { choiceValue } from '../../ui/controls/index.ts'
import { RAVE_STAB } from '../../ui/presets/rigs.ts'
import { kit, line } from '../../ui/presets/write.ts'
import { chain, type WildShelf } from './wild.ts'

const clock = (name: string) => GLITCH_CLOCK.indexOf(name)
const bars = (cond: (typeof CONDS)[number]) => CONDS.indexOf(cond)

// Glint's minor chord on one key, with its brightness left to the pad.
const {
  fmBright: _bright,
  fmFeedback: _feedback,
  fmLevel: _level,
  ...STAB
} = RAVE_STAB

export const TECHNO: WildShelf = {
  name: 'Techno',
  wilds: [
    {
      id: 'rewind',
      name: 'The beat rewinds',
      blurb:
        'A disc player replays slices from the last five seconds on the beat, then winds each one into a buzz.',
      stages: ['clatter', 'growler', 'glitch', 'comb'],
      board: {
        ...kit({
          kick: 'x...x...x...x...',
          clap: '....x.......x...',
          hat: 'x?x?x?x?x?x?xxx?',
          'open hat': '..x...x...x...x.',
          tom: '..........?..?.?',
          bell: '...x..x.........',
        }),
        ...line(
          'A2 . A3 A2 | . A2 C3 . | A2 . A3 A2 | . G2 . E3',
          '..x.......x.....',
        ),
        ...chain('Glitch buffer', 'Comb'),
        combHz: 220,
        combDampHz: 9000,
        glitchLines: lineFor('toyDrum', 'monoSynth'),
        glitchClock: clock('1 step'),
        chipLevel: 0,
        drumBpm: 128,
        drumLevel: 0.85,
        drumChance: 0.5,
        drumWander: 0.2,
        drumBellCond: bars('2:2'),
        monoLevel: 1.3,
        monoContour: 2.4,
        monoDrive: 1.8,
      },
      across: {
        name: 'rearranged',
        moves: [
          ['glitchProb', 0.06, 0.9],
          ['glitchSled', 0.2, 1, 'early'],
          ['glitchMix', 0.8, 1],
          ['glitchDamage', 0, 0.25, 'end'],
          ['monoCutoff', 420, 3200],
          ['drumTune', 1, 1.6],
          ['drumDecay', 1, 2.6],
        ],
      },
      up: {
        name: 'wound up',
        moves: [
          ['glitchRatchet', 0, 0.9],
          ['glitchRepeat', 2, 7],
          ['monoEmph', 0.5, 0.85],
          ['combMix', 0, 0.9],
          ['combFb', 0.6, 0.92, 'early'],
        ],
      },
      start: [0.2, 0.1],
      move: {
        places: [
          [0.1, 0],
          [0.35, 0.1],
          [0.55, 0.45],
          [0.85, 0.95],
          [0.1, 0],
        ],
        bars: 8,
      },
      throws: ['stutter', 'drop', 'cut'],
    },
    {
      id: 'tornacid',
      name: 'The acid line tears',
      blurb:
        'The kick keeps time while the disc player skips and buzzes the bass line and nothing else.',
      stages: ['clatter', 'growler', 'glitch', 'crusher', 'clipper', 'comb'],
      board: {
        ...kit({
          kick: 'x...x...x...x...',
          hat: '..x?..x?..x?..xx',
          clap: '....x.......x..?',
          snare: '.......g.?....g.',
        }),
        ...line(
          'A2 A2 A3 A2 . C3 A2 D#3 | A2 . A3 G2 A2 C3 . A2',
          'x..x..x...x..x..',
          '..x....x...x....',
        ),
        ...chain('Glitch buffer', 'Crusher', 'Clipper', 'Comb'),
        combLines: lineFor('monoSynth'),
        combHz: 440,
        combDampHz: 9000,
        distLines: lineFor('monoSynth'),
        driveDb: 22,
        glitchLines: lineFor('monoSynth'),
        crushLines: lineFor('monoSynth'),
        glitchClock: clock('1/2 step'),
        glitchMix: 1,
        chipLevel: 0,
        drumBpm: 138,
        drumLevel: 0.6,
        drumHatLevel: 0.6,
        drumChance: 0.45,
        drumWander: 0.25,
        monoLevel: 1.2,
        monoWave1: 1,
        monoRange1: -1,
        monoMix1: 1,
        monoMix2: 0,
        monoMix3: 0,
        monoContour: 3,
        monoDrive: 2.2,
        monoAccent: 0.9,
        monoFD: 0.15,
        monoFS: 0,
        monoAD: 0.3,
        monoAS: 0.7,
        monoGlide: 0.06,
      },
      across: {
        name: 'torn',
        moves: [
          ['glitchProb', 0.1, 0.95],
          ['glitchDamage', 0, 0.25, 'end'],
          ['glitchSled', 0, 0.8],
          ['glitchRepeat', 2, 6],
          ['crushMix', 0, 1],
          ['srHz', 24_000, 1600],
          ['bits', 14, 3],
          ['combMix', 0, 0.85],
          ['combFb', 0.6, 0.93, 'early'],
        ],
      },
      up: {
        name: 'screaming',
        moves: [
          ['monoCutoff', 300, 3200],
          ['monoEmph', 0.7, 0.9],
          ['glitchRatchet', 0, 0.85],
          ['distMix', 0, 0.45],
          ['distToneHz', 1500, 9000],
        ],
      },
      start: [0.15, 0.2],
      throws: ['stutter', 'crush', 'drop'],
    },
    {
      id: 'kickchord',
      name: 'The kick plays a chord',
      blurb:
        'A held chord sounds where the drums open it, then hangs on, climbs and stutters between the hits.',
      stages: ['clatter', 'glint', 'codec', 'glitch'],
      board: {
        ...kit({
          kick: 'x...x...x...x...',
          hat: '..x...x...x...x?',
          tom: '......?..?....?.',
          clap: '....?.......x...',
          'open hat': '..........x.....',
        }),
        ...line('F2 ~ ~ ~ ~ ~ ~ ~ | ~ ~ ~ ~ D#2 ~ ~ ~'),
        monoSeqTo: SEQ_TO_FM,
        ...STAB,
        ...chain('Codec', 'Glitch buffer'),
        codecLines: lineFor('fmChip'),
        glitchLines: lineFor('fmChip'),
        glitchClock: clock('1 step'),
        glitchMix: 1,
        codecMix: 1,
        codecStamp: CODEC_STAMP.indexOf('Clatter'),
        chipLevel: 0,
        monoLevel: 0,
        fmLevel: 2.6,
        drumBpm: 122,
        drumLevel: 0.7,
        drumChance: 0.5,
        drumWander: 0.3,
        drumOpenCond: bars('2:2'),
      },
      across: {
        name: 'cloud',
        moves: [
          ['codecSmear', 0.45, 0.97],
          ['codecClimb', 0, 0.6, 'late'],
          ['codecSieve', 0, 0.65],
          ['codecRate', 64, 8],
          ['fmBright', 0.5, 2.6],
        ],
      },
      up: {
        name: 'stuttering',
        moves: [
          ['glitchProb', 0, 0.95],
          ['glitchRatchet', 0, 0.85],
          ['glitchRepeat', 2, 6],
          ['fmFeedback', 2, 7],
          ['codecAlias', 0, 0.8],
          ['drumTune', 1, 1.5],
          ['drumDecay', 1.2, 0.7],
          ['glitchPitch', 0, 3, 'late'],
        ],
      },
      start: [0.2, 0.15],
      move: {
        places: [
          [0.1, 0],
          [0.6, 0.15],
          [0.85, 0.5],
          [0.9, 0.95],
          [0.1, 0],
        ],
        bars: 8,
      },
      throws: ['stutter', 'drop', 'stop'],
    },
    {
      id: 'beatrot',
      name: 'The memory rots',
      blurb:
        'The drum and bass memories leak a little each bar, while the converter starves and rings.',
      stages: ['clatter', 'growler', 'crusher', 'comb'],
      board: {
        ...kit({
          kick: 'x...x...x...x...',
          hat: 'x.x?x.x?x.x?x.xx',
          clap: '....x.......x...',
          tom: '..........?...?.',
          bell: '......?.........',
          ratchet: '..............4.',
        }),
        ...line('E2 . E2 E3 . E2 . G2 | E2 . E2 . B2 . D3 .'),
        ...chain('Crusher', 'Comb'),
        crushLines: lineFor('toyDrum'),
        combLines: lineFor('toyDrum', 'monoSynth'),
        combHz: 82.4,
        combDampHz: 3500,
        crushMix: 1,
        chipLevel: 0,
        drumBpm: 134,
        drumLevel: 0.85,
        drumChance: 0.5,
        drumWander: 0.2,
        monoLevel: 0.9,
        monoEmph: 0.6,
        monoContour: 2.6,
        monoDrive: 1.8,
        monoSeqRot: choiceValue('monoSeqRot', 'every bar'),
      },
      across: {
        name: 'rotting',
        moves: [
          ['drumRot', 0.05, 0.8],
          ['monoSeqLeak', 0.05, 0.6],
          ['drumOutAddr', 0, 0.55, 'late'],
          ['drumTune', 1, 1.9],
          ['drumDecay', 1, 2.5],
          ['monoCutoff', 500, 1800],
        ],
      },
      up: {
        name: 'starved',
        moves: [
          ['srHz', 24_000, 2500],
          ['bits', 12, 5],
          ['combMix', 0.05, 0.75],
          ['combFb', 0.6, 0.94, 'early'],
        ],
      },
      start: [0.15, 0.15],
      throws: ['stutter', 'crush', 'cut'],
    },
  ],
}
