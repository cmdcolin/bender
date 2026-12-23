// What a combination does across its pad, in numbers, for tuning one by.
//
//   node src/lab/wild/report.ts eatsitself
//   scripts/ada.sh exec node src/lab/wild/report.ts eatsitself
import { deviation } from '../../dsp/testRender.ts'
import { EXPERIMENTS, isOn, switchPatch } from '../experiments.ts'
import { WILDS } from './index.ts'
import { change, levelDb, play, walk } from './listen.ts'
import { wildBoard } from './wild.ts'

const SECONDS = 4
const asked = process.argv.slice(2)

for (const w of WILDS.filter(x => asked.length === 0 || asked.includes(x.id))) {
  const places = {
    start: w.start,
    'bottom left': [0, 0],
    'bottom right': [1, 0],
    'top left': [0, 1],
    'top right': [1, 1],
    middle: [0.5, 0.5],
  } as const
  console.log(`\n${w.id}: level, limiter, change from the bottom left`)
  const calm = play(wildBoard(w, [0, 0]), SECONDS).out
  for (const [name, at] of Object.entries(places)) {
    const { out, pinned } = play(wildBoard(w, at), SECONDS)
    console.log(
      `  ${name.padEnd(13)} ${levelDb(out).toFixed(1)} dB  ${pinned.toFixed(2)}  ${change(calm, out).toFixed(1)} dB`,
    )
  }
  console.log(
    '  what taking a stage out changes, at the start and the top right',
  )
  for (const e of EXPERIMENTS.filter(x => w.stages.includes(x.id))) {
    const heard = ([w.start, [1, 1]] as const).map(at => {
      const c = wildBoard(w, at)
      const out = play({ ...c, ...switchPatch(e, c, false) }, SECONDS).out
      const d = deviation(out, play(c, SECONDS).out)
      return isOn(e, c) ? `${(20 * Math.log10(d + 1e-9)).toFixed(0)} dB` : 'off'
    })
    console.log(`  ${e.id.padEnd(13)} ${heard.join('  ')}`)
  }
  const back = walk(
    w,
    [
      [0, 0],
      [1, 1],
      [1, 1],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    2,
  ).out
  console.log(
    `  after a trip to the top right and back  ${change(calm, back.subarray(-2 * 48_000)).toFixed(1)} dB from calm`,
  )
}
