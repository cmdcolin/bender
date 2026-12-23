import { ROCK } from '../src/drums.ts'
import { DAC_REF_TOY } from '../src/dsp/stages/toyDrum.ts'
import { TAP_MIC } from '../src/engine/params.ts'
import { lineFor, lineOf } from '../src/jacks.ts'

import type { Controls } from '../src/controls.ts'

// Every pedal wet, tape on, the supply dying, four wires in the bay and the
// faults rolling — and the bend slots named outright.
//
// Naming them matters: the rack has six slots for eleven bends, so five always
// sit out, and a mix turned up on one that is out costs nothing at all.
// Left to the stock slots this board set shiftMix and shiftFb on a shifter that
// was in no slot, which quietly kept the dearest bend on the board out of every
// number this script has ever printed. Glitch buffer sits out instead, as the
// cheapest of the ten — swap it in for whichever you want to read.
export const HEAVY: Partial<Controls> = {
  bendSlot0: 1,
  bendSlot1: 2,
  bendSlot2: 3,
  bendSlot3: 4,
  bendSlot4: 6,
  bendSlot5: 7,
  chipLevel: 0.6,
  chipAccomp: 1,
  chipStarve: 0.3,
  chipBattery: 0.4,
  chipBendSpot: 1,
  chipBendPot: 0.3,
  chipDrift: 0.5,
  chipLatch: 0.2,
  drumLevel: 0.6,
  ...ROCK,
  drumLadder: 0.5,
  drumRetrigHz: 20,
  fmLevel: 0.5,
  fmVoice: 1,
  fmFeedback: 4,
  pcmLevel: 0.5,
  pcmVoice: 1,
  pcmEnv: 2,
  pcmVibrato: 1,
  monoLevel: 0.5,
  monoSync: 1,
  monoLoop: 0.3,
  drumCross: 2,
  drumCrossAmt: 0.4,
  oscLevel: 0.3,
  oscXmod: 0.4,
  noiseLevel: 0.2,
  crackleAmp: 0.3,
  ringMix: 0.5,
  crushMix: 0.5,
  srHz: 12000,
  srJitter: 0.3,
  bits: 8,
  distMix: 0.5,
  subLevel: 0.4,
  filtMix: 0.5,
  filtRes: 1.2,
  combMix: 0.5,
  glitchMix: 0.5,
  shiftMix: 0.5,
  shiftFb: 0.4,
  stompMix: 0.6,
  stompLevel: -6,
  stompSag: 0.5,
  dlyMix: 0.5,
  wowDepthMs: 3,
  flutter: 0.4,
  echoLevel: 0.5,
  echoMode: 1,
  revMix: 0.4,
  ensMix: 0.5,
  ensMode: 1,
  ensDepth: 0.6,
  ampMix: 0.6,
  ampVoice: 1,
  ampGain: 0.6,
  tapeMix: 0.7,
  tapeDrop: 0.3,
  tapeSqueal: 0.6,
  tapePrint: 0.5,
  tapeAzimuth: 0.3,
  brownAmt: 0.4,
  brownCrackle: 0.3,
  humLevel: 0.3,
  fbAmt: 0.5,
  heatAmt: 0.5,
  faultCluster: 0.4,
  jointChatter: 0.3,
  relayRate: 0.2,
  couple: 0.5,
  modLfoHz: 3,
  mod0Src: 1,
  mod0Dest: 0,
  mod1Src: 3,
  mod1Dest: 8,
  mod2Src: 2,
  mod2Dest: 2,
  mod3Src: 9,
  mod3Dest: 6,
}

const PLAYING: Partial<Controls> = {
  ...ROCK,
  chipLevel: 0.6,
  drumLevel: 0.6,
  fmLevel: 0.4,
  sheetLevel: 0.5,
  sheetStrikes: 0.4,
}

const ROUTES: Record<string, Partial<Controls>> = {
  'route one machine': {
    ...PLAYING,
    echoLevel: 0.6,
    echoFb: 0.5,
    echoLines: lineFor('toyDrum'),
    crushMix: 0.7,
    bits: 5,
    crushLines: lineFor('toyDrum'),
  },
  'route kit feeds the toy': {
    ...PLAYING,
    drumRef: DAC_REF_TOY,
    drumRefDepth: 0.8,
    stompMix: 0.8,
    stompLines: lineFor('toyChip'),
  },
  'route one unit on two machines': {
    ...PLAYING,
    echoLevel: 0.6,
    echoFb: 0.5,
    echoLines: lineFor('toyDrum', 'toyChip'),
  },
  'route nested sets': {
    ...PLAYING,
    echoLevel: 0.6,
    echoFb: 0.5,
    echoLines: lineFor('toyDrum', 'toyChip'),
    revMix: 0.7,
    revLines: lineFor('toyDrum', 'toyChip', 'sheet'),
  },
  'route mic and a machine': {
    ...PLAYING,
    micLevel: 1,
    micPatch: 0,
    revMix: 0.7,
    revLines: lineOf(TAP_MIC) | lineFor('sheet'),
  },
  'route mic': {
    ...PLAYING,
    micLevel: 1,
    micPatch: 0,
    revMix: 0.7,
    revLines: lineOf(TAP_MIC),
  },
}

export const BOARDS: Record<string, Partial<Controls>> = {
  heavy: HEAVY,
  stock: {},
  ...ROUTES,
}
