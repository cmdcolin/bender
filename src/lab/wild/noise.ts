import { lineFor } from '../../jacks.ts'
import { phraseControls } from '../../prattle.ts'
import { choiceValue } from '../../ui/controls/index.ts'
import { kit, line, tune } from '../../ui/presets/write.ts'
import { chain, wires, type WildShelf } from './wild.ts'

export const NOISE: WildShelf = {
  name: 'Noise',
  wilds: [
    {
      id: 'noinput',
      name: 'Nothing plugged in',
      blurb:
        'With nothing playing, the output is patched back into the input and three loops squeal, wander and break up against each other.',
      stages: ['filter', 'shifter', 'feedback'],
      board: {
        ...chain('Screech filter', 'Freq shifter'),
        ...kit({ tom: 'x..x..x.x...x.x.', hat: '....?.......?..?' }),
        ...wires(
          ['LFO', 'filt cut', 0.9],
          ['drum hit', 'fb amount', -0.9],
          ['LFO', 'fb time', 0.5],
          ['LFO', 'shift Hz', 0.6],
        ),
        drumBpm: 108,
        modLfoShape: choiceValue('modLfoShape', 'S&H'),
        chipLevel: 0,
        drumLevel: 0,
        noiseLevel: 0.25,
        // The output volume is inside the feedback loop, so the filter rings by
        // itself and the squeal holds with the volume down.
        filtMix: 1,
        fbAmt: 1.45,
        fbCross: 0.7,
        fbSag: 0.5,
        fb2Ms: 61,
        fb3Ms: 2.3,
        shiftMix: 0.4,
      },
      across: {
        name: 'loops',
        moves: [
          ['fb2Amt', 0.6, 1.5],
          ['fb3Amt', 0, 1.3, 'late'],
          ['filtRes', 1, 1.1],
          ['fbRails', 0, 0.9],
          ['fbSlew', 0, 0.6, 'end'],
          ['modLfoHz', 1.7, 13],
        ],
      },
      up: {
        name: 'pitch',
        moves: [
          ['filtHz', 90, 3200],
          ['fbDelayMs', 180, 1.1],
          ['shiftHz', 2, 410],
          ['shiftFb', 0, 0.8, 'late'],
        ],
      },
      start: [0.15, 0.15],
      throws: ['dive', 'stop', 'cut'],
    },
    {
      id: 'insects',
      name: 'A speech chip into insects',
      blurb:
        'A talking toy is cut into slivers that the disc player shuffles and ratchets until the words are a swarm of chirps.',
      stages: ['prattle', 'glitch', 'ring', 'rackverb'],
      board: {
        ...kit({ hat: 'x..x.x..xx..x.x.' }),
        ...phraseControls('machine error reboot'),
        ...chain('Glitch buffer', 'Ring mod', 'Rack verb'),
        ...wires(['LFO', 'glitch ratchet', 0.8], ['LFO', 'ring car', 0.5]),
        modLfoShape: choiceValue('modLfoShape', 'S&H'),
        chipLevel: 0,
        drumLevel: 0,
        drumBpm: 104,
        talkStruck: choiceValue('talkStruck', 'hat'),
        glitchMix: 1,
        glitchClock: choiceValue('glitchClock', '1/2 step'),
        glitchRepeat: 8,
        rackMix: 0.25,
        rackDecay: 0.6,
      },
      across: {
        name: 'shredding',
        moves: [
          ['glitchProb', 0.1, 1],
          ['glitchRatchet', 0, 1],
          ['glitchDamage', 0, 0.6, 'late'],
          ['glitchAddrLine', 0, 10, 'late'],
          ['modLfoHz', 1.3, 27],
        ],
      },
      up: {
        name: 'swarm',
        moves: [
          ['talkClock', 0.55, 2.4],
          ['talkLevel', 1.8, 4, 'early'],
          ['ringHz', 45, 2900],
          ['ringMix', 0.1, 0.8, 'early'],
          ['glitchSmear', 0, 0.8, 'late'],
          ['rackSize', 0.5, 1.6],
        ],
      },
      start: [0.15, 0.15],
      move: {
        places: [
          [0.15, 0.15],
          [0.5, 0.4],
          [1, 0.75],
          [0.8, 1],
          [0.3, 0.55],
        ],
        bars: 8,
      },
      throws: ['stutter', 'crush', 'reboot'],
    },
    {
      id: 'sharedconverter',
      name: 'Two machines on one wire',
      blurb:
        'A talking toy is forced through a converter that only plays the bits where its words and a keyboard’s choir disagree.',
      stages: ['clatter', 'prattle', 'parlor', 'crusher'],
      board: {
        ...kit({ hat: 'x..x.x..x..xx.x.', kick: 'x.......x.......' }),
        ...phraseControls('machine error reboot'),
        ...tune('C3 ~ ~ ~ ~ ~ ~ ~ | G#2 ~ ~ ~ ~ ~ ~ ~'),
        ...chain('Crusher'),
        chipLevel: 0,
        drumBpm: 100,
        talkStruck: choiceValue('talkStruck', 'hat'),
        talkLevel: 1.6,
        pcmVoice: choiceValue('pcmVoice', 'choir'),
        pcmEnv: choiceValue('pcmEnv', 'organ'),
        pcmChord: choiceValue('pcmChord', 'min7'),
        crushLines: lineFor('prattle'),
        crushWith: choiceValue('crushWith', 'keys'),
        crushLogic: choiceValue('crushLogic', 'XOR'),
      },
      across: {
        name: 'joined',
        moves: [
          ['crushMix', 0.15, 1],
          ['pcmLevel', 0.5, 2.2],
          ['bits', 14, 6],
          ['srHz', 24_000, 5000],
        ],
      },
      up: {
        name: 'bus faults',
        moves: [
          ['pcmClockX', 1, 0.12],
          ['talkClock', 1.1, 0.4],
          ['crushDataLine', 0, 14],
          ['crushDataFault', 0, 2],
          ['pcmCpuBus', 0, 0.8, 'late'],
          ['drumLevel', 0.5, 1.1],
        ],
      },
      start: [0.3, 0.15],
      move: {
        places: [
          [0.15, 0.1],
          [0.65, 0.2],
          [1, 0.6],
          [0.7, 0.95],
          [0.2, 0.5],
        ],
        bars: 8,
      },
      throws: ['stutter', 'reboot', 'cut'],
    },
    {
      id: 'melodyclock',
      name: 'The tune drives the drum machine',
      blurb:
        'The drum machine counts its steps off the toy’s melody, so the beat speeds up into a buzz that follows the notes.',
      stages: ['plinky', 'clatter', 'ring'],
      board: {
        ...kit({
          kick: 'x.....x...x.....',
          snare: '....x.......x...',
          hat: 'x.x.x.xxx.x.x.x.',
          tom: '.......x......x.',
          bell: '...x.....x......',
        }),
        ...tune('C3 ~ G3 ~ D#3 ~ A#2 ~ C4 ~ G2 ~ F3 ~ . .'),
        ...chain('Ring mod'),
        drumBpm: 104,
        chipTone: 1,
        ringFrom: choiceValue('ringFrom', 'toy step late'),
        ringLines: lineFor('toyDrum'),
      },
      across: {
        name: 'clocked by the tune',
        moves: [
          ['drumStepTap', 0, 1],
          ['chipLevel', 0.4, 0.9],
          ['drumLevel', 0.7, 1.3],
          ['drumDecay', 1, 0.5],
        ],
      },
      up: {
        name: 'clanging',
        moves: [
          ['ringMix', 0, 0.85],
          ['chipClockX', 0.5, 3],
          ['drumTune', 0.8, 2.6],
          ['tuneRate', 2, 11, 'late'],
          ['chipCrosstalk', 0, 0.8, 'late'],
        ],
      },
      start: [0.15, 0.15],
      move: {
        places: [
          [0.1, 0.1],
          [0.45, 0.3],
          [0.8, 0.45],
          [1, 0.9],
          [0.1, 0.4],
        ],
        bars: 8,
      },
      throws: ['stutter', 'drop', 'stop'],
    },
    {
      id: 'station',
      name: 'The drums steal the station',
      blurb:
        'A bass line goes out over the radio while the drum box broadcasts beside it, and the set plays whichever is stronger and tears where they tie.',
      stages: ['clatter', 'growler', 'radio'],
      board: {
        ...kit({
          kick: 'x..x..x...x.....',
          snare: '....x.......x..?',
          hat: 'x.x.x.x.x.x.x.xx',
        }),
        ...line('C2 ~ . C2 D#2 . C3 . | C2 . G2 ~ . C2 . D#2'),
        chipLevel: 0,
        drumBpm: 122,
        monoLevel: 1.1,
        ...chain('Radio'),
        radioMix: 1,
        radioRival: choiceValue('radioRival', 'Clatter'),
      },
      across: {
        name: 'the rival',
        moves: [
          ['radioPower', -24, 0],
          ['radioGap', 200, 15000],
          ['monoCutoff', 420, 5200],
          ['radioFade', 0, 0.8, 'late'],
        ],
      },
      up: {
        name: 'losing it',
        moves: [
          ['radioDist', 0, 0.35],
          ['drumDecay', 1, 0.3],
          ['radioRail', 0, 1, 'early'],
          ['radioDev', 10000, 90000, 'late'],
          ['radioDial', 0, 0.45, 'end'],
        ],
      },
      start: [0.15, 0.1],
      move: {
        places: [
          [0.15, 0.1],
          [0.6, 0.2],
          [0.9, 0.55],
          [0.55, 0.9],
          [0.2, 0.45],
        ],
        bars: 4,
      },
      throws: ['stutter', 'drop', 'cut'],
    },
    {
      id: 'leakykit',
      name: 'The drums leak into each other',
      blurb:
        'Loose wires inside the drum machine let the kick growl through the hats and the snare hum through the kick, until every hit is part of every other.',
      stages: ['clatter', 'rackverb'],
      board: {
        ...kit({
          kick: 'x..x..x...x.x...',
          snare: '....x..g.g..x...',
          hat: 'x.xxx.x.x.xxx.x?',
          clap: '............x...',
          tom: '......?...?..x..',
        }),
        ...chain('Rack verb'),
        chipLevel: 0,
        drumBpm: 100,
        drumTune: 0.8,
        drumDecay: 1.2,
        rackDecay: 0.6,
      },
      across: {
        name: 'wires between drums',
        moves: [
          ['drumKickBias', 0, 1],
          ['drumHissKick', 0, 0.9],
          ['drumBankFm', 0, 0.33, 'late'],
          ['drumTankBank', 0, 0.8, 'late'],
        ],
      },
      up: {
        name: 'grit',
        moves: [
          ['drumRing', 0.4, 0.75],
          ['drumBits', 12, 5],
          ['drumTankFold', 0, 0.8],
          ['rackMix', 0.05, 0.4],
          ['drumLevel', 1.1, 0.9],
        ],
      },
      start: [0.2, 0.1],
      move: {
        places: [
          [0.1, 0.05],
          [0.6, 0.15],
          [0.95, 0.5],
          [0.7, 0.95],
          [0.2, 0.4],
        ],
        bars: 8,
      },
      throws: ['stutter', 'crush', 'drop'],
    },
  ],
}
