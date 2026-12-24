# AI usage

bender publishes `window.bender`, a JavaScript API for the page. A browsing
agent such as Claude in Chrome calls it to read and change the board, write
melodies and drum patterns, and measure the sound. The app page carries a
`<meta name="ai-instructions">` tag and logs a console message, and each says to
read `bender.help` first. `bender.help` returns an overview and lists the
topics, and `bender.guide(topic)` documents the calls in each.

![bender in Chrome with the Claude side panel open on the right. The panel shows the request "This page is bender, a circuit-bent toy keyboard, and it has a scripting API on window.bender. Load the dying toy preset, write a C minor arpeggio into the melody memory with a kick on every beat, play both, and tell me what bender.listen hears", followed by the steps Claude took: capturing the page, clicking, reading page text. On the left, the Toy keyboard section is open with its tune set to yours and the notes of the arpeggio in the piano roll.](img/claude-in-chrome.jpg)

The screenshot shows Claude in Chrome with Sonnet 5 in the side panel, partway
through a request. It has loaded the dying toy preset and is entering a C minor
arpeggio into the melody memory. The bar across the top of the page and the Stop
Claude button show that the extension is controlling the tab.

[Techno with an AI agent](AGENT-TECHNO.md) walks through building a groove and
bending it, request by request.

## Claude in Chrome

1. Install the
   [Claude in Chrome](https://chromewebstore.google.com/detail/fcoeoabgfenejglbffodgkkbkcdhcgfn)
   extension and sign in.
2. Open https://cmdcolin.github.io/bender/app/.
3. Click the Claude icon in the toolbar to open the side panel.
4. Describe a sound, and mention `window.bender` so Claude knows the API exists.

The extension can run JavaScript in the page, where `window.bender` is defined,
so bender needs no setup beyond the extension. Example requests:

- load the dying toy preset, then starve the rail until the chip reboots
- write an eight-step melody in A minor into the memory, with a
  four-on-the-floor kit under it
- find the controls that make the delay feed back, and raise them over five
  seconds

Claude takes one of two routes:

- **API route:** in the [eval runs](#testing), the prompt told Claude to
  evaluate `bender.help`. Every session read the help and a guide topic with
  JavaScript, then made its changes with calls such as `bender.load`,
  `bender.tune` and `bender.set`.
- **Clicking route:** in the side-panel session in the screenshot, the request
  only mentioned `window.bender`. Claude loaded the preset by clicking its chip
  and entered the notes by clicking cells in the piano roll.

Both routes change the same controls, and the clicking route takes many more
steps. A request that asks Claude to run `bender.help` with JavaScript points it
at the API route.

## Claude Code

The chrome-devtools-mcp server connects Claude Code to Chrome over the DevTools
protocol, and its `evaluate_script` tool calls `window.bender` in the page:

```sh
claude mcp add chrome-devtools -- npx -y chrome-devtools-mcp@latest
```

Then ask Claude Code to open the public URL, or
`http://localhost:4321/bender/app/` while `pnpm dev` runs.

## The API

| Call                                   | Effect                                                                                                                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bender.guide(topic)`                  | the calls for one topic, such as `read`, `change`, `music`, `route` or `sound`; `bender.help` lists them all                                                                                                      |
| `bender.summary()`                     | audio state, what is playing, the preset and the undo depth                                                                                                                                                       |
| `bender.board()`                       | changed controls as `key = value`, and the melody and drum pattern as text                                                                                                                                        |
| `bender.heard()`                       | resolves with the controls the arc or a cue holds away from the written board, and what each patch-bay wire pushes now                                                                                            |
| `bender.find(words)`                   | ranked search over control keys, labels, groups and help text                                                                                                                                                     |
| `bender.describe(key)`                 | one control's range, unit, choices and help, and what a patch-bay wire on it does                                                                                                                                 |
| `bender.set(values, glide?)`           | sets controls and returns `{ applied, adjusted, unknown, failed }`; `glide` is seconds, or `{ bars: 8 }` at the kit's tempo. A number for a bar count, as `arcBars: 8`, means bars                                |
| `bender.route(lines?)`                 | puts effects on sets of machines, as `{ Ricochet: ['Clatter', 'Plinky'], Boing: ['Sheet'] }`, and reads back each unit and machine                                                                                |
| `bender.wire(from, into, amount?)`     | patches a bay wire from a source such as `'lfo'` onto a destination, with the amount in the destination's own unit: `{ octaves: 1 }`, `{ settings: 2 }`, `{ by: 0.3 }` or a raw depth                             |
| `bender.unwire(wire)`                  | frees a wire by number or by the destination it is patched into                                                                                                                                                   |
| `bender.presets(search?)`              | lists presets                                                                                                                                                                                                     |
| `bender.load(name, glide?)`            | loads a preset                                                                                                                                                                                                    |
| `bender.reset(glide?)`                 | restores the board a new tab opens with                                                                                                                                                                           |
| `bender.undo()`, `bender.redo()`       | steps through the history, which gains one step per call that changes the board                                                                                                                                   |
| `bender.say(text)`                     | heads the activity panel, which lists and traces each call that changes the board, and glows as each bend lands                                                                                                   |
| `bender.tune(text)`                    | writes the melody memory from note names, such as `'C4 E4 G4 ~ . C5'`, or three lanes from an array                                                                                                               |
| `bender.drums(rows)`                   | writes drum rows such as `{ kick: 'x(3,8)', hat: 'g.[xxx]' }` (`g` is a ghost), the ratchet, nudge, retrig, event, echo and bar condition rows, `mute` and `fill`                                                 |
| `bender.move(name, opts?)`             | rewrites the pattern with one of the panel's moves, such as `'vary'` or `'turnaround'`; `seed` repeats a roll                                                                                                     |
| `bender.line(text, flags?)`            | writes Growler's bassline memory on the kit's sixteenths, with `accent` and `slide` rows; `on: 'Howler'` writes Howler's lead                                                                                     |
| `bender.speak(text, opts?)`            | loads Prattle's phrase and says it; `struck: 'hat'` speaks a syllable a hit, `repeat: true` loops it                                                                                                              |
| `bender.tape(what?)`                   | loads Spool's tape: a shelf such as `'78s'` rolls a random one, other words search archive.org, a link goes through yt-dlp on a dev server; no argument lists the shelves                                         |
| `bender.restore(on?)`                  | writes Growler's line, or Howler's with `'Howler'`, back over what a leaking write enable or bit rot did to the memory                                                                                            |
| `bender.start()`                       | starts audio, or reports that the page needs a click first                                                                                                                                                        |
| `bender.play(which?)`, `bender.stop()` | starts and stops the melody and drum sequencers                                                                                                                                                                   |
| `bender.listen(ms)`                    | peak, limiter, rail, reboots, the machines heard, their peaks and notes, drum hits, five-band levels and shares, buried leads and each effect's return peak                                                       |
| `bender.listen(ms, { vs: 'last' })`    | lists what moved by 3 dB or more since the reading before, and which sources, hits and effects came or went                                                                                                       |
| `bender.hit(what, spot?)`              | strikes the Sheet or the Bottle, at `{ x, y }` on its face, or kit voices such as `['kick', 'open hat']`, by hand                                                                                                 |
| `bender.hold(what, span?)`             | pushes values such as `{ glitchMix: 1 }`, or a throw such as `'stutter'`, then lets go: after milliseconds, `{ bars: 1 }` from the next bar, or `{ bars: 1, every: 8 }` on every eighth bar. It adds no undo step |
| `bender.release(name?)`                | ends a hold, or all of them; `load`, `reset` and `stop` do too                                                                                                                                                    |
| `bender.link()`                        | a `#set=` URL for the current board                                                                                                                                                                               |
| `bender.position()`                    | the kit's counter as bar, beat and step, its bpm, and the bars queued writes wait for                                                                                                                             |
| `bender.next(bars?)`                   | resolves just after the next downbeat, or after the next bar divisible by `bars`; `'beat'` waits for a beat                                                                                                       |
| `bender.queue(write, when?)`           | lands the writes made inside `write` on the kit's step at the next bar, the next bar divisible by `when`, or `{ bar: 32 }`                                                                                        |
| `bender.unqueue()`                     | drops queued writes                                                                                                                                                                                               |

## The play view

The app's play view, at `/bender/app/#e=plinky`, puts one pad over the scope.
The pad plays one stage of the board, or a combination: a patch over several
stages whose pad moves many knobs at once. `window.benderLab` scripts it from
either view, and `benderLab.help` describes the calls. Its code is in
`src/lab/`, from when it was a page of its own; `/bender/lab/` goes to it.

The bench and the play view show one board, so switching between them changes no
sound. A combination puts up a board of its own and keeps the one it replaced,
with its moves. Opening one of its stages shows that stage on the combination's
board, and opening another combination still keeps the first board. _Put my
board back_, in both views, or `benderLab.back()`, returns to it.

| Call                                      | Effect                                                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `benderLab.stages()`                      | every combination and stage with its id, its shelf and whether it is on                                                             |
| `benderLab.stage(name?)`                  | one of them: the pad's axes and the knobs they move, its throws, its presets and a combination's stages                             |
| `benderLab.open(name)`                    | puts a stage on screen and brings it in, or puts up a combination's board and starts its move                                       |
| `benderLab.back()`                        | returns to the board, the moves and the stage from before a combination                                                             |
| `benderLab.turn(place?, seconds?)`        | opens the combinations at any place, 3.5 being the board halfway from the fourth to the fifth; with no place, says where they stand |
| `benderLab.roam(on?)`                     | keeps the pages turning, four bars on each and four to the next                                                                     |
| `benderLab.carry(name, on?)`              | takes a stage, set as it is, along to every combination                                                                             |
| `benderLab.on(name?)`, `off(name?)`       | switches a stage in or out, the one on screen when no name is given                                                                 |
| `benderLab.allOff()`                      | switches out every stage except the beat and the tune                                                                               |
| `benderLab.pad(x, y, seconds?)`           | moves the pad's puck, each axis 0 to 1, gliding if asked                                                                            |
| `benderLab.sweep(places, every?, stage?)` | plays a pad round a list of `[x, y]` places every `{ bars: 2 }` or every so many seconds, and keeps playing after the page moves on |
| `benderLab.moves()`, `still(name?)`       | lists the pads in motion; stops one, or all of them                                                                                 |
| `benderLab.hold(name, ms?)`               | holds a throw such as `'spin'`, or `'without'` for the board with the stage, or every effect of a combination, out                  |
| `benderLab.preset(name, stage?)`          | loads one of a stage's presets                                                                                                      |
| `benderLab.startOver(name?)`              | puts a stage's knobs back where they started, or a combination's whole board and its move                                           |
| `benderLab.play()`                        | starts the beat and the tune when nothing is running                                                                                |
| `benderLab.link()`                        | the address of what is on screen with its board and the moves playing                                                               |

Opening a combination while sound runs takes a bar to turn. Each combination is
kept as you left it until the tab closes; `startOver()` puts one back.

### Adding a combination

A combination is a `Wild`, the type `src/lab/wild/wild.ts` documents. Add one to
the list in the file for its shelf in the same folder; `combinations.ts` holds
worked examples. `chain('Comb', 'Codec')` puts bends on the chain in order,
`wires(['LFO', 'comb pitch', 0.3])` patches the bay, and `kit`, `line`, `lead`
and `tune` from `src/ui/presets/write.ts` write the patterns.

```sh
pnpm test src/lab/wild/wild.test.ts src/lab/wild/sound.test.ts -t eatsitself
node src/lab/wild/report.ts eatsitself
```

The tests check the fields, then render the start and the corners of the pad: no
place may be silent or sit on the limiter, both axes have to change the sound,
every named stage and wire has to be heard, and the pad has to come back to
calm. The report prints the levels and changes the tests measure.
`turn.sound.test.ts` renders the board halfway to each neighbour in the list,
which must be heard and off the limiter too.

## Calm to wild

The arc carries the board toward a wild twin of itself and back over bars,
leaving the written board alone. This call swells out and back every eight bars,
and `arcDepth: 0` ends it:

```js
bender.set({ arcDepth: 1, arcShape: 'swell', arcBars: 8 })
```

`rise` builds and snaps back, `spikes` throws single bars wild and `weather`
wanders. `bender.guide('wild')` covers it with `bender.hold`.

## Effects on some machines

Each bend and pedal runs on master, the whole mix, or on a set of machines and
the mic before the mix bus. This call puts the echo on the kit and the toy and
the springs on the kit, the toy and the sheet, so the springs ring the echo:

```js
bender.route({
  Ricochet: ['Clatter', 'Plinky'],
  Boing: ['Clatter', 'Plinky', 'Sheet'],
})
```

The readback gives each unit its lines, its place in the chain, bypass, mix and
whether its return reached the last meter, and gives each machine its own units
and the shared ones on its line. `'master'` or `[]` puts a unit back on master.

## Limitations

- The browser keeps audio suspended until the page receives a click or key
  press. The Claude in Chrome click tool and the chrome-devtools-mcp `click`
  tool send real input events. In our evals, extension clicks in the middle of
  the page sometimes left audio suspended, and the agent clicked again near the
  top of the page. A Chrome started with
  `--autoplay-policy=no-user-gesture-required` needs no click.
- `bender.set` with a glide runs on animation frames, and Chrome pauses
  animation frames in a hidden tab. Without one, `set` posts the new values to
  the audio worklet immediately, in any tab.
- `bender.next` resolves off the meters, up to about 16 ms after the downbeat.
  `bender.queue` lands its controls in the audio worklet on the sample the kit
  steps onto the bar, so the downbeat plays the new pattern; a stage that reads
  its controls once a block takes them up within 128 samples. A glide or a
  `bender.hit` inside a queue starts from the meters, within about 20 ms of the
  bar. Play and stop have no queue.
- A screenshot shows the panel and the scope. `bender.listen` measures the sound
  from the meters.
- The Claude in Chrome JavaScript tool cuts a returned string at 1000 characters
  and replaces some longer strings with `[BLOCKED: Cookie/query string data]`.
  The help, each guide topic and each result row stay under that length. A link
  to a board with a long melody can exceed it.
- The API covers the controls, presets, sequencers and meters. Sign-in, saved
  voices, recording, the microphone and sample loading have no API calls.

## Testing

`src/ui/agentApi.test.ts` runs the API in jsdom. `pnpm agent` serves the app,
opens it in headless Chrome, starts audio with a synthesized gesture, writes a
tune and a kit, and checks the readings from `bender.listen`, including that the
board goes quiet after `bender.stop()` and that `bender.hit` rings the Sheet,
and that `bender.next` and `bender.queue` land on the bars after the one
`bender.position` reports. The script exits non-zero when a check fails.

`pnpm agent:eval` builds and serves the site, then runs one `claude -p --chrome`
session per task in `scripts/agent-eval.ts`. Each session opens the app in a tab
of the Chrome that runs the Claude extension. A script injected into the served
page reads `window.bender` in that tab to grade the task, then stops the audio
and blanks the tab. The script prints tool calls, clicks, blocked and truncated
results, cost and time per task. The extension has to be signed in to the same
claude.ai account as `claude`, or `list_connected_browsers` returns an empty
list.

`agent-docs/reference/agent-interface.md` records the eval runs and what each
fixed.
