import { attach, chromePath, sleep, until } from './chrome.ts'
import { serveDev } from './serve.ts'

import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Films the lab playing itself through window.benderLab, with the page's
// sound. Each call in TAKE shows as a caption while it runs, and the caption
// is the text the page evaluates.
//
// Usage: pnpm labreel [--out=DIR] [--keep]
//   needs Xvfb, ffmpeg, pw-cli, pw-record and google-chrome on PATH.
//
// Xvfb is its own root window, and Chrome plays into a null PipeWire sink of
// its own, so the clip holds only the lab and its sound.

const args = process.argv.slice(2)
const flag = (name: string, fallback: string) =>
  args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback

const outDir = flag('out', 'clips')
const keep = args.includes('--keep')

const SINK = `labreel-${process.pid}`
const PORT = 5213
const CDP_PORT = 9400 + (process.pid % 500)
const WIDTH = 1280
const HEIGHT = 720
const FPS = 30

/** Each step: the call, then the seconds to listen before the next. */
const TAKE: readonly (readonly [string, number])[] = [
  [`benderLab.play()`, 4],
  [`benderLab.open('filter')`, 2],
  [`benderLab.sweep([[0.15, 0.3], [0.85, 0.9], [0.5, 0.5]], { bars: 2 })`, 6],
  [`benderLab.open('wraith')`, 1.5],
  [`benderLab.sweep([[0.1, 0.4], [0.6, 0.85]], { bars: 1 })`, 4],
  [`benderLab.hold('spin', 2500)`, 4],
  [`benderLab.open('crusher')`, 1.5],
  [
    `benderLab.sweep([[0.9, 0.9], [0.1, 0.2], [0.4, 0.6], [0.05, 0.05]], { bars: 4 })`,
    6,
  ],
  [`benderLab.open('glitch')`, 1.5],
  [`benderLab.pad(0.3, 0.9, 2)`, 4],
  [`benderLab.hold('stutter', 1500)`, 3],
  [`benderLab.open('tape')`, 1.5],
  [`benderLab.sweep([[0.2, 0.1], [0.9, 0.7]], { bars: 2 })`, 3],
  [`benderLab.hold('brake', 3000)`, 5],
  [`benderLab.still()`, 2],
  [`benderLab.allOff()`, 5],
]

const CAPTION = `{
  const el = document.createElement('div')
  el.id = 'reel-caption'
  el.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:9999;max-width:calc(100vw - 32px);padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:#0b0b0e;color:var(--fg);font:15px/1.4 ui-monospace,"DejaVu Sans Mono",monospace;white-space:pre-wrap'
  document.body.append(el)
}`

const die = (msg: string): never => {
  console.error(`labreel: ${msg}`)
  process.exit(1)
}

for (const bin of ['Xvfb', 'ffmpeg', 'pw-cli', 'pw-record']) {
  if (spawnSync('which', [bin]).status !== 0) die(`${bin} is not on PATH`)
}

const freeDisplay = () => {
  const taken = (n: number) =>
    existsSync(`/tmp/.X11-unix/X${n}`) || existsSync(`/tmp/.X${n}-lock`)
  return `:${Array.from({ length: 80 }, (_, i) => 120 + i).find(n => !taken(n))}`
}
const display = flag('display', freeDisplay())

const tmp = mkdtempSync(join(tmpdir(), 'labreel-'))
mkdirSync(outDir, { recursive: true })
const mp4 = resolve(outDir, 'lab.mp4')
const poster = resolve(outDir, 'lab-poster.webp')
const grab = join(tmp, 'grab.mkv')
const wav = join(tmp, 'audio.wav')

const kids: ChildProcess[] = []
const spawnKid = (
  cmd: string,
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
) => {
  const kid = spawn(cmd, argv, { stdio: 'ignore', env })
  kids.push(kid)
  return kid
}

spawnSync('pw-cli', [
  'create-node',
  'adapter',
  `{ factory.name=support.null-audio-sink node.name=${SINK} media.class=Audio/Sink object.linger=true audio.position=[FL FR] }`,
])
const sinkId = spawnSync('pw-cli', ['ls', 'Node'])
  .stdout.toString()
  .split(/\n(?=\s*id \d+, type)/)
  .find(block => block.includes(`node.name = "${SINK}"`))
  ?.match(/id (\d+),/)?.[1]

const served = await serveDev(PORT)
const labUrl = served.url.replace(/app\/$/, 'lab/')

const cleanUp = () => {
  for (const kid of kids.toReversed()) {
    try {
      kid.kill()
    } catch {
      // already exited
    }
  }
  if (sinkId !== undefined) spawnSync('pw-cli', ['destroy', sinkId])
}
process.on('exit', cleanUp)
process.on('SIGINT', () => {
  cleanUp()
  process.exit(130)
})

spawnKid('Xvfb', [
  display,
  ...['-screen', '0', `${WIDTH}x${HEIGHT}x24`],
  ...['-nolisten', 'tcp'],
])
await sleep(2000)

spawnKid(
  chromePath(),
  [
    `--user-data-dir=${join(tmp, 'chrome')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--test-type',
    '--ozone-platform=x11',
    '--autoplay-policy=no-user-gesture-required',
    '--window-position=0,0',
    `--window-size=${WIDTH},${HEIGHT}`,
    `--remote-debugging-port=${CDP_PORT}`,
    `--app=${labUrl}`,
  ],
  { ...process.env, DISPLAY: display, PULSE_SINK: SINK },
)

const page = await attach(CDP_PORT)
const run = <T>(expression: string) =>
  page
    .send<{ result: { value?: T } }>('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    .then(r => r.result.value)

await until(
  page,
  `!!window.benderLab && !!document.querySelector('main h1')`,
  60_000,
)
await run(CAPTION)
await run(`window.bender.start()`)
await sleep(2000)

console.log('labreel: recording')
const recStart = Date.now()
const rec = spawnKid('ffmpeg', [
  ...['-y', '-v', 'error'],
  ...['-f', 'x11grab', '-framerate', String(FPS)],
  ...['-video_size', `${WIDTH}x${HEIGHT}`, '-draw_mouse', '0', '-i', display],
  ...['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18'],
  ...['-pix_fmt', 'yuv420p', grab],
])
const audio = spawnKid('pw-record', [
  ...['--target', SINK, '-P', 'stream.capture.sink=true'],
  ...['--rate', '48000', '--channels', '2', wav],
])
await sleep(1500)

let posterAt = 0
for (const [call, seconds] of TAKE) {
  await run(
    `document.getElementById('reel-caption').textContent = ${JSON.stringify(call)}; void (${call})`,
  )
  if (call.includes(`'brake'`)) posterAt = (Date.now() - recStart) / 1000 - 1
  await sleep(seconds * 1000)
}
await run(`window.bender.stop()`)
await sleep(1500)

const grabExit = new Promise(done => rec.once('exit', done))
rec.kill('SIGINT')
audio.kill('SIGINT')
await Promise.race([grabExit, sleep(60_000)])
await sleep(500)

const loud = spawnSync(
  'ffmpeg',
  ['-i', wav, '-af', 'volumedetect', '-f', 'null', '-'],
  { encoding: 'utf8' },
).stderr.match(/(mean|max)_volume: (-?[\d.]+) dB/g)
console.log(`labreel: audio levels ${loud?.join(', ') ?? 'unreadable'}`)

const encode = spawnSync('ffmpeg', [
  ...['-y', '-v', 'error', '-i', grab, '-i', wav],
  ...['-map', '0:v', '-map', '1:a'],
  ...['-c:v', 'libx264', '-preset', 'slow', '-crf', '26'],
  ...['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k'],
  ...['-shortest', '-movflags', '+faststart', mp4],
])
if (encode.status !== 0)
  die(`the encode failed: ${encode.stderr?.toString().slice(-2000)}`)

spawnSync('ffmpeg', [
  ...['-y', '-v', 'error', '-ss', posterAt.toFixed(1), '-i', mp4],
  ...['-frames:v', '1', '-quality', '80', poster],
])

cleanUp()
await served.stop()
if (!keep) rmSync(tmp, { recursive: true, force: true })
console.log(`labreel: ${mp4} (${(statSync(mp4).size / 1e6).toFixed(1)}MB)`)
console.log(`labreel: ${poster}`)
process.exit(0)
