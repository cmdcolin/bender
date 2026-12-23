import { phraseControls } from '../../prattle.ts'
import { choiceValue } from '../../ui/controls/index.ts'
import { kit, line } from '../../ui/presets/write.ts'
import { chain, wires, type WildShelf } from './wild.ts'

export const NOISE: WildShelf = {
  name: 'Noise',
  wilds: [
    {
      id: 'scratched',
      name: 'Scratched disc, flat cells',
      blurb:
        'The toy and its beat play off a scratched disc that skips and buzzes while the cells under them go flat.',
      stages: ['plinky', 'clatter', 'glitch', 'brownout'],
      board: {
        ...kit({
          kick: 'x.....x...x.....',
          snare: '....x.......x..x',
          hat: 'x.x.x.x.x.x.x.xx',
        }),
        ...chain('Glitch buffer'),
        ...wires(
          ['LFO', 'glitch sled', 0.4],
          ['drum hit', 'glitch ratchet', 0.5],
        ),
        modLfoShape: choiceValue('modLfoShape', 'S&H'),
        modLfoHz: 3.1,
        drumBpm: 118,
        glitchMix: 1,
        glitchClock: choiceValue('glitchClock', '1 step'),
        glitchRepeat: 8,
      },
      across: {
        name: 'scratches',
        moves: [
          ['glitchDamage', 0.1, 1],
          ['glitchProb', 0.2, 1, 'early'],
          ['glitchRatchet', 0, 0.9],
          ['glitchSled', 0, 0.8, 'late'],
          ['glitchAddrLine', 0, 12, 'late'],
        ],
      },
      up: {
        name: 'cells dying',
        moves: [
          ['chipStarve', 0, 0.29],
          ['brownAmt', 0.05, 0.37],
          ['brownRate', 1, 11, 'late'],
          ['outGain', 0, 12],
          ['glitchSpindle', 0, 1, 'early'],
        ],
      },
      start: [0.1, 0.1],
      move: {
        places: [
          [0.1, 0.1],
          [0.6, 0.25],
          [0.9, 0.5],
          [1, 1],
          [0.35, 0.7],
        ],
        bars: 8,
      },
      throws: ['stutter', 'reboot', 'unplug'],
    },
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
        filtMix: 0.8,
        fbAmt: 1.45,
        fbCross: 0.7,
        fbSag: 0.5,
        fb2Ms: 61,
        fb3Ms: 2.3,
        shiftMix: 0.5,
      },
      across: {
        name: 'loops',
        moves: [
          ['fb2Amt', 0.6, 1.5],
          ['outGain', 3, -5, 'early'],
          ['fb3Amt', 0, 1.3, 'late'],
          ['filtRes', 0.75, 1.05],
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
        talkLevel: 1.3,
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
          ['glitchDamage', 0, 0.75, 'late'],
          ['glitchAddrLine', 0, 10, 'late'],
          ['modLfoHz', 1.3, 27],
        ],
      },
      up: {
        name: 'swarm',
        moves: [
          ['talkClock', 0.55, 2.4],
          ['ringHz', 45, 2900],
          ['ringMix', 0.1, 0.95, 'early'],
          ['glitchSmear', 0, 0.8, 'late'],
          ['rackSize', 0.5, 1.6],
          ['outGain', 2, 10],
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
      id: 'heldwall',
      name: 'Drums through a held wall',
      blurb:
        'A tune played through a broken codec opens only on the drum hits, then smears into a held cloud that climbs and tears.',
      stages: ['plinky', 'clatter', 'codec', 'gnash'],
      board: {
        ...kit({
          kick: 'x..x..x.x..x..x.',
          snare: '....x.......x...',
          hat: '..x....x..x....x',
        }),
        ...line(
          'C3 . G3 . | D#3 . A#3 . | C3 . G3 . | D#3 . A#3 .',
          'x.x.x.x.x.x.x.x.',
        ),
        ...chain('Codec'),
        ...wires(['LFO', 'codec sieve', 0.6], ['drum hit', 'codec climb', 0.3]),
        modLfoShape: choiceValue('modLfoShape', 'drunk'),
        drumBpm: 96,
        drumLevel: 0.8,
        codecMix: 1,
        codecStamp: choiceValue('codecStamp', 'Clatter'),
        stompMix: 0.8,
        stompLevel: 0.6,
        outGain: 8,
      },
      across: {
        name: 'climbing',
        moves: [
          ['codecClimb', 0, 0.9, 'early'],
          ['codecStuck', 0, 7],
          ['codecFb', 0, 0.9, 'late'],
          ['codecRate', 96, 4],
          ['codecErrors', 0, 0.45],
          ['modLfoHz', 0.3, 7],
        ],
      },
      up: {
        name: 'tearing',
        moves: [
          ['codecSieve', 0.75, -0.55],
          ['codecSmear', 0.12, 0.75, 'early'],
          ['stompDrive', 0.05, 1],
          ['codecScramble', 0, 0.8, 'late'],
          ['stompTone', 0.2, 0.85],
        ],
      },
      start: [0.1, 0.1],
      throws: ['stutter', 'crush', 'stop'],
    },
  ],
}
