# Bends

Every bend models a real hardware fault. A clock bend changes the toy's pitch,
tempo and envelopes together, because one RC oscillator feeds the divider for
all three.

## Where the buses run

<img src="img/buses.svg" alt="the address, data and wave buses on each chip" width="620">

The drawing shows the two blocks each bus joins and its width; the source is
[buses.dot](img/buses.dot).

- **Address bus:** a fault fetches the wrong thing, and the chip plays it
  perfectly at the same tempo.
- **Data bus:** a fault mangles a correct fetch.
- **Glint:** both buses run into the register file, so a fault stays until the
  processor rewrites that register.
- **Wire numbers:** on the drum data bus one wire is one voice, in row order. On
  Parlor's, one wire is one bit of the sample word.
- **Toy and FM data lines:** the toy line holds a note code and the FM line
  holds whichever byte the processor sent, so find useful wires by trying them.
- **Knives:** a knife is a fault on one bus wire, set by a line control and a
  fault control under _fault on the bus_, such as **Address line** and **Address
  fault**.
- **Harness faults:** **one hole along**, **reversed**, **bounce** and **probe
  drag** take every wire from the lowest up to the chosen one, at least two
  wires.
  - **One hole along:** each wire lands one pin up and the top one loops back to
    the bottom. Across a whole data bus every sample doubles and wraps round,
    and across an address bus the counter skips every other word.
  - **Reversed:** the wires arrive in reverse order. On an address bus every
    word still plays, in a fixed shuffle. On a full audio word the quiet low
    bits become the loud top ones, and the sound turns to hiss.
  - **Bounce:** when several wires fall on the same word, the ground lifts and
    every low wire in the run reads high for that word. It follows the traffic,
    so a busy bus spits and a quiet one barely moves.
  - **Probe drag:** a probe tip wanders up and down the run by itself, bridges
    the pair it rests between, touches one pin at a time on the way, and now and
    then lifts off. The fault keeps changing, so the sound does too. It bites
    hardest on slow buses such as the counters and Glint's registers.
  - The drawing shows reversed as a crossed bundle, one hole along as a jog with
    one wire looping back, bounce as a sprung ground, and probe drag as a probe
    over a dotted track.
- **Named cuts:** each cut under _fault on the bus_ saves one wire and fault
  worth keeping.
- **Panel drawing:** each chip's bus box (**pattern** on the drum machine) draws
  one trace per bit, lowest on top.
  - Fault rows, named cuts and drawing show while the box is open, and a faulted
    board opens it.
  - A cut turns the box's wire and the trace red, and the trace shows its line
    name.
  - A slash marks a cut, dotted while **Cut depth** leaves it conducting. A
    ground symbol or +V bar marks a short to a rail, and a solder blob marks a
    bridged pair.
  - The toy's loop wire, the drum kit's counter reset, the kit's clock and
    Glint's strobe each get a wire that turns red once the knob is up.
- **Toy on bus:** draws the toy's output soldered across Glint's lowest data
  lines, with a dot on each line reached.

## The shared power rail

The Power supply panel draws one rail from the cells to the machines. The cells
box opens first, then the reset chip and clip boxes.

- **Starve:** a resistor to ground that sags the rail the toy keyboard, drum
  machine and FM chip share.
  - A quarter up, the toy runs flat and dives.
  - At three-quarters, the watchdog resets the chip several times a second and
    the tune restarts where it was.
  - Resets hold 40 to 130 ms and the trip point drifts with heat, so reboots
    come irregularly.
  - The lamp above the keys shows the rail voltage (4.5 V fresh) and **reboot**
    when the watchdog fires.
- **Reservoir:** capacitance behind the supply. Stock, a dive is instant (under
  1 ms). Wound up, pitch sweeps down over 17 ms to 2 s, taking tempo and
  envelopes along.
- **Clip chatter:** a paperclip dragged across the supply pads. The rail dips in
  irregular clusters of a few tens of ms and recovers at the Reservoir rate.
- **Clip on clock:** a paperclip on the oscillator pin. Pitch, tempo and
  envelopes drop up to four octaves at the top of the knob, where Starve alone
  stops near two-thirds of an octave. Pitch falls slowly and returns instantly
  when the clip lifts.
- **Latch-up:** a brownout that does not reboot. The held note screams and dives
  for up to a second until the watchdog power-cycles the chip, and a heated toy
  latches more readily.
- **Crystal drift:** the toy's clock wanders off its ratio to the drum machine,
  swinging apart, back close and apart again.
- **Kit sync** and **Arp sync:** take the tune's and arpeggio's rates from the
  kit's beat, so every bend here still drags them. Arp sync on sixty-fourths
  trills at 120 bpm; a clock pot turned up on it buzzes at the strike rate, up
  to 800 Hz.
- **Junk in the counter:** after a brownout the program counter holds whatever
  its latch had, so the tune resumes mid-song as often as from the top.
- **Batteries:** flat cells have lower resting voltage and more internal
  resistance, so pitch, tempo and every envelope run low and stretch together.
- **Lead resistance:** a series resistor that drops voltage only under load. The
  rail sags on each attack and recovers between hits, so the toy whoops on every
  note and never runs low.
- **Ground bounce:** thins the ground trace every machine returns through.
  - Each loud attack lifts the ground under the logic, and a lift past a chip's
    threshold reads as an extra clock edge.
  - Plinky's tune jumps ahead a note and Clatter's counter takes an extra step.
    Clatter trips first.
  - A hit that fires the next step early can fire the one after it too. On the
    rock beat at the top of the knob, the kit runs at six times its tempo and
    the tune at twelve.
  - A quieter board bounces less.
- **Bend spot + pot:** solders a virtual pot onto the die at the clock, the
  counter (scrambles the melody), the DAC bias or the gate line.
- **Output stages:** the four keyboard voices have separate output stages on
  this rail, so a starved chord collapses raggedly. See **Part spread** under
  [the parts rack](#the-parts-rack) below.

Each machine's **Supply** picks the rail it runs off:

- **Shared cells:** the rail above, stock for all five.
- **Second cells:** a second rail with its own Starve, Batteries, Lead,
  Reservoir, clip and Latch-up, and its own watchdog. A reboot there restarts
  only the machines on it, so a paperclip can crash the kit while the toy plays.
- **Bench supply:** stiff and clean. It never sags, never reboots and ignores
  load.
- The brownout, the pedals' and loop amps' sag, the bay's supply source, the
  mic's supply jack and the chip-rail return all stay on the shared cells.

## The toy chip's pins

The Plinky panel draws the parts these bends reach, and a bend turns its part or
wire red.

- **Keyboard box:** top left, opens first, with the playing rows for tune,
  level, tone, accompaniment, arpeggio and key lock.
- **_clk_ tags:** mark each part the clock reaches and open the clock when
  pressed. The envelope's tag reads _PWM_ and the output pin's reads _scan_
  while those bends are on.
- **Bend spot** and **Bend pot:** the clock, tune ROM, envelope and output pin
  boxes open both rows. The pot hangs off its part, and pressing it opens that
  box.
- **Red feedback wires:**
  - **Step tap** runs from the voices to the tune ROM.
  - **PWM tap** runs from the voices to the envelope, and the envelope's tag
    goes back to _clk_.
  - **Envelope on divider** runs from the envelope to the voices.
  - **Envelope relax** loops over the envelope.
  - **Output on address** and **Output on data** light the tune ROM.
  - **Crosstalk** runs from the output to the clock.

Bends:

- **Crosstalk:** the output trace runs beside the timing pin, so the chip's
  sound frequency-modulates its clock, tempo and envelopes.
  - A lone note stays periodic, brightens and climbs in pitch.
  - A chord cross-modulates, and past halfway it measures as noise.
  - A decaying note sweeps its timbre.
- **Scan:** all ten voices (melody, bass, three chord notes, four keys, effect
  button) share one output pin, and a scan counter connects each sounding voice
  in turn at the chip clock rate.
  - A lone note holds the pin.
  - Low on the knob, a chord buzzes at the scan rate.
  - Around three quarters, a chord flutters.
  - At the top, a held chord arpeggiates, about six notes a second.
- **Loop wire:** a jumper from one note-latch pin back to the ROM.
  - **Onto an address pin:** the pair bridge and the low one wins, so the song
    takes a new path through the ROM, the same every lap.
  - **Onto reset:** each rising edge of that bit sends the counter to step zero,
    so the song loops the stretch before the bit first rises. On _für elise_ D1
    loops seven steps and D4 sixteen.
- **Song line:** a fault on the five wires that pick the song. The tune keeps
  its tempo and length and plays another song's notes. A wire already matching
  the fault changes nothing: _für elise_ is song 4, so S2 held high leaves it
  alone and S0 held high plays _ode to joy_.
- **Divider line:** a fault on the twelve-bit word each note loads into its
  pitch divider (A3 loads 512).
  - A low wire nudges the top of the keyboard.
  - A high wire moves notes by octaves: N8 held high turns 512 into 768, two
    thirds of the pitch.
  - A held note keeps its pitch until the next note loads.
- **Volume PWM:** the knob taps the carrier from 20 kHz down ten octaves,
  whining under every note, and a fade changes the tone.
- **Envelope cap:** swaps the capacitor each envelope runs on.
  - **Reversed:** each note is silent at the strike, swells to full, then cuts
    off.
  - **Leaky:** the cap stops draining below 0.3, so notes drone until a rest, a
    new note or a voice steal. Four held-and-released keys pile into a
    four-voice drone.
- **Voice short:** solders every voice output onto one node where the lowest
  driver wins, so a chord intermodulates into a buzz. The knob crossfades the
  mix into the short.
- **Ghost keys:** lifts the diodes off the key matrix. Two held keys in
  different rows and columns close the other two corners of their rectangle, and
  those sound as held keys. Four columns wide, A3 and F#4 add A#3 and F4.
- **Output on keys:** solders the output pin onto one column of the key matrix,
  C0 to C7.
  - Each time the key scanner catches the pin high, every key in that column
    reads as pressed. The scanner samples a waveform far faster than itself, so
    the column flutters in a rhythm set by the note's pitch against the scan.
  - The pressed keys sound through the output pin, so the pin presses them
    again. Once the loop catches, the toy plays on after the tune stops, until
    the knob comes off.
  - Ghost keys sets the row width, eight keys when it is off. Eight wide, the
    chord stacks minor sixths, and four wide, major thirds.
  - The keys go out on the gate line, so Glint, Parlor or the kit wired to it
    play them too.
  - **Key scan:** 5 to 1000 Hz, 60 stock. At the bottom each chord holds for
    about half a second, and the top buzzes. It counts off the chip clock.
- **Step tap:** clocks the tune's counter off a stage of the melody's pitch
  divider.
  - High notes rush and low notes linger, and a rest keeps the last note's rate.
  - The knob moves the wire from the ninth stage to the first. At the top the
    tune steps over a hundred times a second and plays as one buzzing tone.
- **Envelope relax:** a leak and a trigger across the envelope cap. The leak
  drains up to seven octaves faster and the trigger recharges the cap at a
  quarter, so each note restrikes until a rest, a new note or a voice steal.
  Notes stutter low on the knob and buzz around 200 Hz at the top.
- **Envelope on divider:** pitch falls up to three octaves as the envelope
  fades, so every note, bass, chord and key becomes a zap.
- **Output on address:** solders the output pin onto one ROM address line, A0 to
  A4. The ROM serves one of two neighbouring steps as the pin swings, and the
  divider loads whichever note returns without restriking it. A rest on one side
  gates the note at its pitch.
- **Output on data:** solders the output pin onto one note-code wire, D0 to D5.
  The melody flips at audio rate between its note and one a fixed interval away:
  D0 a semitone, D2 a major third, D3 eight semitones, D5 about two and a half
  octaves. A rest or hold on the other side gates it.
- **Kit on address:** solders Clatter's step counter onto the ROM's low address
  lines, A0 up to A4, one counter bit per wire.
  - In each bridged pair the low side wins, so an address bit survives only on
    steps where the kit's counter has that bit set.
  - On the kit's downbeat its counter holds every bridged line low, and the toy
    reaches its own addresses again as the kit counts up.
  - Each kit step strikes the note the ROM returns, so the tune plays in the
    kit's rhythm.
  - Clock slip, Counter reset and Step tap on the kit rearrange the tune with
    the beat.
- **PWM tap:** takes the Volume PWM carrier from the melody's pitch divider, one
  octave under the note at the bottom of the knob and six at the top. A fading
  note grows a sub-octave growl, and chords and keys chop at the melody's rate.
- **FM on clock:** wires the FM chip's output onto the toy's timing pin through
  the Crosstalk coupling, bending pitch, tempo and envelopes up to four octaves.
  - The toy receives Glint's output 2.7 ms late.
  - Glint plays the toy's notes, so each chip's timing moves the other's notes.
  - With **Toy on bus** up too, Glint's sound bends what the toy writes next.
  - It does nothing while Glint is down.
- **Output hold:** a latch strobed off the melody's pitch divider holds the
  output level between strobes.
  - Bottom of the knob, the strobe runs five octaves over the note and the sound
    turns gritty.
  - At the top it runs three octaves under, and each note becomes a coarse
    staircase.
  - Step tap, the clock pot and Crosstalk move the strobe with the tune.
  - Output on address and Output on data flip at the strobe rate.
- **Bodge to left:** lifts the melody's or the bass's resistor off the mixing
  network and wires it to the left jack. That voice plays hard left and the rest
  stay in the middle. The lifted voice skips the output pin, so the pin's faults
  and Output hold reach only the middle.
- **Bodge to right:** a second wire, from one voice to the right jack. Melody
  left and bass right splits the toy across the field; both wires on one voice
  put it in both jacks, off the mix.
- **Hard sync:** a free oscillator, 30 Hz at the bottom of the knob and four and
  a half octaves up at the top, resets every voice's divider each cycle.
  - A note above the oscillator sounds at the oscillator's pitch with a
    note-dependent edge.
  - Sweeping the knob across a held note produces the hard-sync scream.
  - A note below the oscillator falls silent, so the bass drops out first.
  - The oscillator follows the chip clock.
- **Voice XOR:** multiplies the mix by the sign of every sounding voice but the
  first. A chord becomes sum and difference tones, a ring-modulated clang. The
  knob crossfades the mix into the XOR.
- **Envelope bits:** a fade runs in steps, 32 at the bottom of the knob and one
  at the top, where a note is a gate that cuts at half. With Volume PWM up, each
  step is a different tone.
- **Duty on envelope:** a note strikes as a 4% spike and opens to the tone
  selector's width as it fades.
- **Charge pump:** the output pin drives the timing cap through a diode, with a
  bleed resistor across the cap.
  - Each swing of the output adds charge and speeds the clock, and a faster
    clock swings the output more often. The tune speeds up and climbs until it
    is a hiss.
  - Then the chip latches up: the cap empties, the toy is silent for 50 to 350
    ms, and the tune starts again from a random step.
  - The cap keeps a random amount of charge after each trip, so cycles differ:
    at 0.4 they run 1.7 to 4.3 s, at 0.2 about 6 to 15 s, at the top under a
    second with the toy silent about a third of the time.
  - Below about 0.12 the bleed drains the charge as fast as it arrives, and the
    clock settles a little fast.
- **Crash:** static hits knock the program counter into the wrong part of the
  ROM, up to three times a second at the top of the knob.
  - The crashed chip runs its firmware and the tune data as code, writes over
    its copy of the tune, and puts its accumulator on a 4-bit output, so the toy
    plays blocky glitch tones.
  - The tempo timer still interrupts it each step and sends it to a new place,
    so the glitch changes in time with the tune.
  - After 0.4 to 3 s the watchdog resets the chip and the tune starts again from
    a random step. At 0.3 the toy spends about 40% of the time crashed.
  - Clock bends speed up or slow down the crashed program.
- **Noise divider:** two stages of each pitch divider are wired back into its
  input through an XOR, so the counter runs as a shift register, as on the
  SN76489's noise channel. Each voice plays noise clocked by its own note.
  - The tune plays as a run of noise colours, high notes brighter than low.
  - At the bottom of the knob the register is two bits long and clocks at twice
    the note, so a note becomes a metallic buzz under its pitch (A4 buzzes at
    about 300 Hz).
  - Turning the knob up lengthens the register to fifteen bits and moves the
    clock to 32 times the note. On the Sakura board with backing, flatness rises
    from 0.04 at the bottom to 0.25 at 0.6 and 0.65 at the top, and the level
    stays within half a dB of the stock tune.
  - Each note keeps one noise colour while it sounds.
  - The effect voice, bass and chords run through the same registers.
- **Divider cascade:** the bass, chord, key and effect dividers count the melody
  divider's output in place of the master clock.
  - Each one counts with the top bits of the word it loaded, so it plays the
    melody's pitch divided by a whole number, and the backing follows the tune
    as undertones.
  - Low on the knob the chord sits at the melody's pitch or an octave under it.
    Higher settings take more bits, so the chord drops to sub-bass and the bass
    to clicks.
  - On the Sakura board with backing, the share of the level under 120 Hz goes
    from 0.36 to 0.64 at half way and 0.68 at three quarters.
  - Clock, envelope and divider bends on the melody reach every voice under it.
- **Divider leak:** the latch holding each divider's word sits on cells that
  leak toward +V.
  - After a note loads, its cells read high one at a time. The word grows and
    the note falls in steps, by cents, then semitones, then octaves, down to 27
    Hz with every cell high. The next strike loads the word again.
  - The knob sets the leak, from six seconds for the whole word to 12 ms.
  - Each latch has its own tolerances, so the notes of a chord fall by different
    steps.
  - The leak runs in seconds whatever the clock does, so a slower **Clock**
    gives each note longer to fall, and a held key sinks to the bottom and stays
    there.
  - On the Sakura board with backing, the share under 120 Hz goes from 0.36 to
    0.69 at half way, 0.86 at three quarters and 0.92 at the top.
- **Output on divider:** the output pin drives one wire of the divider word
  through a diode.
  - Each divider reads the wire as it reloads, so a cycle that ends with the
    output high loads the longer word.
  - A lone note reloads while its own pulse is low and plays clean. With a
    second voice sounding, the mix decides which word each cycle gets.
  - N0 to N8 roughen a chord. N9 and N10 pull notes down by fifths and octaves.
    N11 drops them between 33 and 53 Hz: on the Sakura board with backing the
    share under 120 Hz goes from 0.36 to 0.85, about 2 dB louder.
- **Effect buttons:** six programs for a sweep counter that loads the melody's
  divider, plus a noise register for bomb and gun.
  - Clock, a flat battery and a pot on the timing pin lower and stretch each
    effect together.
  - The divider fault, tone selector, Volume PWM, envelope bits and duty on
    envelope reach the effect voice too.
  - The sweep loads whole divider words, so laser and bird climb in steps near
    the top.
- **Effect wire:** solders the effect buttons to a kit trigger line, the toy's
  gate (every note, the tune included), the reset line, or holds one stuck down.
  - **Button it presses** picks the effect: one of the six, random, or the next
    one along.
  - A hat wired to gun is a machine gun in time with the pattern.
  - Reboot with a starved rail fires an effect every time the chip resets.

## Glint's register bus

A register keeps the last value the processor wrote, so a fault stays until a
write touches that register again.

- **Wire faults:** any bus wire can be forced **to ground**, forced **to +V**,
  **bridged** to its neighbour (the driver pulling low wins) or **cut**, or take
  one of the harness faults.
  - A cut wire floats, holds the last bus value for a word or two, then follows
    its neighbour's edges a lap behind. It is the only fault that drifts.
- **Cut depth:** how far the cut went. At partial depth the wire conducts some
  of the time, and the melody flickers between the version sent and the version
  the wire drifted to.
- **Data line:** the key-up bit held high never ends the note, and held low the
  chip plays nothing.
  - The frequency's top bit shares a byte with key-on, so a fault there moves
    pitch and whether the note sounds.
  - A stuck bit in the volume nibble leaves one of the four voices at the wrong
    level for good.
- **Address line:** the byte arrives intact and the chip writes it to the wrong
  register.
- **Slip the strobe:** the chip sometimes misses the pulse that latches a write,
  so the value commits to the register the last latched pulse named, one write
  late.
  - Two misses lag two writes. Wound all the way over, the chip never advances
    past the first register it latched.
  - Effects fire hundreds of writes a second, so a chirping cricket becomes one
    continuous drone.
- **Cut the wave ROM:** cuts the address wires of the 256-entry sine table. The
  next read after release is clean.
  - **Wave line** (address): holding the mirror bit runs the quarter-wave twice,
    giving a sawtooth edge and an extra octave. Holding the sign bit reads only
    the top half, giving an all-octave rectified tone. Low wires are nearly
    inaudible.
  - **Wave data line** (data): cuts a step into the amplitude at one bit
    position, with no change in pitch. The top pin held high keeps every sample
    at half scale or more, and parted it sounds like gravel.
- **Noise blob:** a solder bridge from the percussion shift register's output
  onto the table's eight pins, filling from the least significant up. A touch
  adds dirt to the note, and all the way across the output is the carrier's
  square gated by the register. It applies on every patch, under an effect and
  through a panic.
- **Patch line** and **Patch data line:** cut the patch table, sixteen rows of
  eight bytes. Row 0 is the register file, and rows 1 to 15 are the die's bank.
  - Byte lines P0 to P2: P0 to ground reads each even byte twice, so the carrier
    gets the modulator's settings.
  - Row lines P3 to P6: held at +V they put every channel on one of the die's
    patches. The processor only asks for row 0, so other row-line faults need a
    data-line fault to pick another row.
  - Data lines: each moves one bit in all eight bytes. B0 drops the note an
    octave, and B5 is the hold bit, so a struck voice rings while the key is
    down.
- **The hidden test register:** the driver clears it with every patch change. A
  **Data line** fault on that write sets bits no legal patch sets:
  - Every operator forced wide open turns envelopes into a plain gate.
  - The envelope counter at its fastest step collapses every note to the same
    four-millisecond click.
  - The output latch skips every other slot, halving the sample rate with full
    aliasing.
  - The latch's sign line held rectifies the output.
- **Rhythm:** gives the top two channels to the percussion bank. Every note
  strikes the bass drum, an octave under the bottom of the keyboard. **Kit voice
  that plays this chip** clips on the trigger lines the snare and hi-hat need.
  - Hi-hat: every shift register bit, like sand. Snare: one bit in eight, held,
    like a rattle with a body under it.
  - A frequency-register wire sets the hiss coarseness: low is a rumble, high is
    sand.
  - A wire held low disables the rhythm button. Held high, a drum never lifts.
  - A wire held high on the "no drums" byte switches the bank on with no button
    press, and the melody reaches the die as strikes. Patch-byte knives cannot
    reach the kit's rates.
  - An effect uses the same two channels, so each turns the other off.
  - **full kit** opens the bank to the die's full width: three channels, five
    drums, one voice left for the tune. The tom is a bare sine. The cymbal is
    phase bits gated together, some off the hi-hat channel's phase generator, so
    whatever retunes the hat retunes the cymbal.
- **Drums in the wave table:** the sine ROM's socket holds a RAM, with its write
  strobe on Clatter's trigger line. Each hit writes its first 21 ms over the
  sine, so every note plays with that drum as its wave, and the cells leak back
  over 0.04 to 1 second. Clatter has to be up and playing.
- **Vibrato:** the flag bits that wire an operator to the die's single LFO,
  tremolo at the top bit and vibrato below it. The button takes a patch write to
  apply, so a fault can leave it down with nothing wobbling. Tremolo is hard to
  hear with both operators wired, so switch the modulator off to hear it.
- **Key scaling:** two bits at the top of each of two level bytes make a patch
  lose level the higher it plays. A fourth bit shortens envelopes at the top of
  the keyboard.
- **The instrument nibble:** the high nibble of each channel's volume register
  picks the patch. 0 reads the register file, and 1 to 15 are patches burned
  into the die. The case has buttons for eight. The other seven are a violin,
  flute, oboe, trumpet, horn, harpsichord and vibraphone. A wire held high makes
  one channel read ROM mid-note while the others play what you asked for.
- **The effect ROM:** bird call, surf, wind, siren, crickets, phone, doorbell,
  steam train, applause and laser, each a processor program firing hundreds of
  register writes a second.
  - **Data line** scales with the traffic, so every write comes out wrong. Under
    **Cut** the drifting bit follows the effect's motion.
  - An effect borrows the whole patch and a fourth voice, so the keyboard drops
    to three voices.
  - With the rail starved, the chip dives and slurs while the effect keeps its
    rate.
  - **phone:** a bell struck twenty times a second in a double ring. The key
    wire held high makes one held tone.
  - **steam:** the one script that rewrites a patch byte, writing the feedback
    to zero for a whistle.
  - **applause:** noise struck up to seventy times a second. Through a 9-bit
    **Log adder** it is white noise.
  - **laser:** a note dropping six octaves in a sixth of a second, three shots a
    burst.
- **Effect wire:** the same wire as the toy's, onto Glint's effect buttons. Each
  press restarts the script from the top.
  - **Press length** sets how long a press holds the button, since the scripts
    loop. Short presses on a hat turn a bird call into chirps on the beat.
  - Stuck on random or next picks a new script each time Press length runs out.
- **Clock:** the chip's crystal. Pitch, envelope rates, LFO and shift register
  count off it, so turning it down transposes the chip without changing timbre.
  **lock** sets it to the toy's crystal.
- **CPU clock:** the processor's crystal. Note length and the effect scripts
  count off it, so a slow one holds notes longer and slows a bird call while the
  chip stays in tune. At 16× crickets comes out close to noise.
- **FM clock** and **FM CPU clock:** bay lanes for the two clocks, three octaves
  at a full push.
- **DAC slot** and **Slot slip:** the four channels share one converter, and a
  counter picks the slot each sample.
  - Stuck: only notes assigned to that slot sound, one voice four times as loud.
    **FM DAC slot** walks the slots through a chord.
  - Slipping: the counter sometimes reads a channel twice and skips the next. A
    touch is a flutter, the middle a buzz pitched by the slip rate, and the top
    folds notes into images a quarter of the sample rate apart.
- **Bodge to left:** a second latch on the converter, strobed in one slot and
  wired to the left jack. The voice in that slot plays hard left.
  - Notes land on whichever channel is free, so a chord spreads across the field
    as it is struck.
  - With **Slot slip** up the latch catches whichever channel the counter lands
    on, so voices jump sides.
  - **FM bodge** walks the latch through the slots.
- **Bodge to right:** a third latch, strobed in another slot and wired to the
  right jack. With the left bodge on a different slot two voices sit on opposite
  sides, and a chord struck note by note lands left, right and centre. The **FM
  bodge right** lane walks it.
- **Allocator:** the driver's channel picker. Stuck, every note goes to one
  channel, each note cuts off the last one's tail, and a chord comes out as its
  last note.
  - Stuck on 3 with **Rhythm** on: the tune retunes and strikes the bass drum.
  - Stuck on 4 with **Rhythm** on: the notes play on the snare and hi-hat
    channel, where frequency sets the shift register's gate rate.
  - With **full kit** the bank starts a channel lower: stuck on 3 the notes
    strike the hat and snare at their own pitch and drag the cymbal with them,
    and stuck on 4 they strike the tom and cymbal at their own pitch.
  - Stuck on 4 with an effect running: the song fights the script for the
    channel.
- **Cold boot:** the register file at power-on. On **garbage** the chip comes up
  holding random bytes, fresh on every switch-on and every panic.
  - A channel that boots with its key bit set drones at a random pitch and
    instrument until a note plays on it.
  - On the first boot, A0 to ground leaves the test register wide open, skewed
    and rectified.
  - A wire on **FM cold boot** power-cycles the chip each time it crosses
    halfway, so a square LFO on it stutters random chords.
- **Log adder:** replaces the multiplier with the real die's arithmetic. Any
  width switches every operator to a wrapping adder of that many bits, and
  envelopes and levels add as attenuation.
  - A decay that passes the adder's top returns at full scale, every 48 dB at 11
    bits and every 3 dB at 7.
  - A narrow adder folds the quiet middle of each sine into a harsh buzz at the
    note's pitch.
- **Exp line:** the twelve wires from the log adder onto the exp table (E0–E7)
  and the shifter after it (E8–E11). On linear the chip runs the log path
  unwrapped while a line is chosen.
  - E0–E3 are steps too small to hear. E7 is 3 dB, and each shifter line moves
    levels by whole octaves.
  - Every operator reads across these wires eight times a sample, so a parted
    shifter line hands each one another's octave: E9 parted at 0.7 is hiss over
    the tune, 0.69 flat.
  - E10 or E11 to +V puts everything 24 or 48 dB down.
- **Toy on bus:** solders the toy keyboard's output onto the low data bits,
  loudest toy bit on the lowest wire. The control counts bits, 1 to 8, and the
  toy must be sounding. The damage builds as the toy plays.
  - The register is usually a key register, whose low bits are the pitch's top
    bit, then the octave, then the key. One bit jumps the pitch at the toy's
    rate, four throw the note between octaves and five key it on and off.
  - At eight bits the register follows the toy's waveform and Glint comes out
    close to noise.
- **Glint on bus:** the same solder joint carrying Glint's own output, so the
  waveform writes the register that decides the waveform.
  - A low note changes the low bits slowly and a high one fast, so the loop
    spends its time in the bottom octaves. On the sakura tune the share of the
    stem under 120 Hz goes from 0.12 to 0.39 at one bit and 0.91 at four.
  - From five bits the output keys its own notes on and off, and the loop gets
    louder and grittier: flatness 0.07 at five bits, 0.10 at eight.
  - With nothing sounding the chip stays silent.
- **Register rot:** the register file's cells leak, and bits flip at random.
  - A register flips more often the longer it goes without a write. The
    processor rewrites the patch bytes only when a voice or tone knob moves, so
    damage builds up there. A note rewrites its own channel's pitch, key and
    volume.
  - Key, rhythm and test bits flip too, so notes and drums start and stop at
    random and the test register's faults come and go.
  - At 0.1 about two bits flip a second. At 0.4 about five hundred do, and the
    chip plays bursts and gaps. Measured in 43 ms frames, the centroid's
    standard deviation is 1.5 octaves, against 0.2 for the stock tune.
  - Its patch-bay lane moves every sample.
- **Heat:** lifts the heat sink off the die.
  - The die warms as it plays, faster when it plays loud. Its register bits flip
    faster as it warms, as with **Register rot**, starting about halfway to the
    trip point.
  - At the trip point a thermal cutout silences the chip for 0.6 to 1.4 s while
    it cools. The chip then starts again with clean registers and the processor
    sends the patch again.
  - Each cycle runs clean, then broken, then silent: about 8 s at the top of the
    knob, 30 s at 0.3 and two minutes at 0.1. The trip and restart temperatures
    change each time, so cycles differ in length.
  - At 0 the die cools and the bits stop flipping within a second.
  - Its patch-bay lane moves every sample.
- **Operator ring:** the latch between operator slots stops clearing.
  - Each modulator also takes the output of the carrier one slot before it, and
    the last carrier feeds the first modulator on the next sample, so every
    sounding operator sits in one feedback loop.
  - From 0.2 up some notes stay clean and others break into noise as the tune
    moves. More notes sounding at once put more operators in the loop. On a busy
    tune the top of the knob reaches flatness 0.94, close to the feedback
    booster. Measured in 43 ms frames, the centroid's standard deviation is a
    third of an octave, against 0.04 for the booster.
  - Its patch-bay lane moves every sample.
- **Increment line:** the nineteen wires from the multiplier to the phase
  accumulator, which carry every operator's step per sample.
  - A fault moves each operator by its own amount, so modulator and carrier stop
    sitting at whole-number ratios and a note clangs like a bell. Held high, a
    line only reaches operators whose step lacks that bit, so one note clangs
    and the next stays clean.
  - I0–I5 are inaudible. I9 to +V pulls a held organ note off its harmonics, I12
    to ground takes 375 Hz off every operator that had it, and I14 and up throw
    it into the top octave.
- **Carry:** breaks the carry out of one accumulator bit, so the bits below it
  wrap on their own.
  - C9 to C11 snap every note onto the overtones of one low pitch, about 190 Hz
    at C10, and neighbouring notes come out identical.
  - C12 and C13 stop low notes turning, and what is left is slivers of sine, 0.9
    of the stem in the air band.
- **Slot skew:** the latch in front of the accumulator runs a slot late. Each
  carrier takes its modulator's step and each modulator the step of the carrier
  on the channel before it, so the notes of a chord modulate each other.
  - At the top every sample is late. Below it the latch misses at random and the
    pitches smear into noise.
  - Its patch-bay lane moves every sample.
- **Mod into pitch:** a wire from each modulator's output onto its carrier's
  step, so the modulator moves frequency rather than phase.
  - The swing is up to 16 kHz in hertz, the same on every note, so low notes run
    through zero and high ones only buzz. A full swing with the brightness up
    puts an organ's centroid near 9 kHz.
  - A modulator on half a sine pushes one way only, so the clarinet and other
    half-sine patches slide off pitch, and the pitch follows the modulator's
    envelope.
  - Its patch-bay lane moves every sample.
- **Sign line:** moves the wave table's sign wire off the phase.
  - On ÷2 to ÷32 a divider counting each operator's wraps sets the sign, so a
    sine flips polarity once every 2 to 32 cycles and the note drops one to five
    octaves into a square-edged sub. The modulators divide too, and the FM swing
    lands the flips mid-wave, so the sub growls.
  - On the sakura tune the share of the stem under 120 Hz goes from 0.12 to 0.35
    at ÷2 and 0.83 at ÷32, at the same level.
  - On slot before, each operator takes the sign of the operator ahead of it on
    the table: each carrier is ring-modulated by its modulator's square, and
    each modulator by the carrier on the channel before.
  - Half-sine patches read silence on the half the new sign marks.
- **Ground loop:** the output stage shares a ground with the wave table. The
  output, low-passed at 80 Hz by the coupling capacitor, lifts every operator's
  phase, and the result goes back out through the output.
  - Low on the knob the bass thickens. From about 0.3 the loop oscillates under
    120 Hz by itself, and every note bends around the rumble: on the sakura tune
    0.79 of the stem sits under 120 Hz at 0.3 and 0.92 at the top, with flatness
    near 0.2.
  - Unfiltered, the same loop measured 0.98 flat, white noise, so the capacitor
    stays in.
  - With no note sounding the loop stays silent.
  - Its patch-bay lane moves every sample.
- **Latch clock:** clocks the output latch off one channel's carrier, once a
  cycle, so the output updates at that voice's pitch.
  - The other notes alias against it into their difference tones. A held organ
    chord goes from 0.29 of its level under 120 Hz to 0.94, centred at 104 Hz,
    about 4 dB quieter.
  - The clocking voice reads one point of its own wave each cycle, so it drops
    out and the rest of the chord carries the sound.
  - While that channel is silent the latch passes every sample, so a tune that
    never reaches the chosen channel plays clean.
  - With **Glint on bus** at four bits the sakura tune puts 0.91 of its level
    under 120 Hz, centred at 181 Hz.
- **Octave short:** joins the three octave wires of the four channels into one
  set. Every sounding channel drives the wires, and each reads back what is left
  on them.
  - On **low wins** a wire stays high only if every sounding note has that bit.
    A4 and A5 share no octave bit, so held together both sound at 55 Hz. A held
    organ chord goes from 0.29 of its level under 120 Hz to 0.57, centred at 207
    Hz, and the sakura tune from 0.12 to 0.41.
  - On **high wins** any note sets a wire. The same pair sounds at 7 kHz, and
    the sakura tune's centre moves from 1.7 kHz to 4.6 kHz.
  - A lone note plays at its pitch. A note jumps octave as the notes around it
    start and die away, so a long release holds the drop longer.
  - With **Rhythm** on, the drums drive the wires too. Each bass drum hit pulls
    the tune down while it rings and drops the hi-hat's hiss four octaves.
- **Output on key line:** wires the rectified output onto the key line through a
  capacitor.
  - When the output passes the trip level every key reads up and the notes
    release. Once the capacitor has drained the keys read down again, and every
    note the processor still holds restarts from the top of its wave.
  - A held organ note re-keys about 7 times a second low on the knob and 50 at
    the top. A patch with a slow release re-keys slower: the e.piano reaches 23
    a second.
  - A note under the trip level plays clean, so a quiet key or a faded bell
    passes and a loud chord stutters.
  - With **Rhythm** on, every drum the kit has struck fires again on each
    restart. One bass drum hit starts a roll that runs until the knob comes
    down. Low on the knob the tune with the kit clipped on goes from 0.35 of its
    level under 120 Hz to 0.67.
- **Envelope chain:** wires each channel's envelope to the key of the channel
  after it, round all four.
  - When a note falls under the trip level it strikes the next channel at the
    pitch last written there. That note strikes the one after, so the chip plays
    on round the ring after the tune stops, until the knob comes down.
  - The knob raises the trip level. Low on the knob each note waits for the one
    before to die away. At the top an organ strikes about 270 times a second and
    the notes run together into a buzz.
  - The patch's decay and release set the tempo: at the top a bell strikes 29
    times a second and strings 12.
  - A held note above the trip level passes nothing on until its key comes up. A
    channel no note has reached plays at 0 Hz, a rest in the ring.
  - With **Rhythm** on the ring runs through the drums, so the tune's notes fire
    the bass drum, snare and hi-hat. At the top the tune with the kit clipped on
    is 1.6 times as loud and reads 0.32 flat.
  - With **Octave short** on low wins the ring holds all four channels on the
    octave bits they share: at 0.9 the sakura tune puts 0.59 of its level under
    120 Hz, centred at 235 Hz.

## Inside the drum voices

The pads box at top left of the Clatter panel opens first and holds level,
tempo, swing, chance, tune, decay and mute.

- **Ring:** the fraction of each swing a bridged-T network (kick, tom, snare
  body) gives back.
  - Under about nine tenths of the travel the voice stays a drum.
  - At the crossing it rings forever.
  - Past the crossing it grows into clipping and becomes a note the pattern
    retunes.
- **Sweep:** the bias trimmer behind the pitch swoop, as a multiple of the
  shipped value.
  - 8 starts a kick several octaves up and falls like a Syndrum zap.
  - Below 0 the kick starts low and rises, down to three octaves under resting
    pitch.
- **Swoop cap:** a cap on the bias the swoop reads, which each hit charges and
  which drains in the set milliseconds.
  - At 0 there is no cap, and the swoop falls as fast as the drum runs down.
  - A few milliseconds with Sweep wound up chirps a kick down from high into a
    long sub: the hard kick of distorted techno.
- **Swoop leak:** a big cap on the bias of the kick, tom and snare networks,
  charged a slice by each hit and leaking away between them.
  - At the top, steady kicks settle well above rest and a fill climbs higher
    still; a gap lets them sink back.
  - Below zero the charge pulls the networks down, so busy bars dive.
  - Harder hits add more charge.
- **Tom sweep, Tom swoop:** the tom's network gets a bias trimmer of its own, in
  series with Sweep, and a cap of its own, charged off its trigger line.
  - The strike lands near rest and the tuning leaps a few milliseconds later, so
    a big sweep no longer smears the strike.
  - The charge runs the transistor hotter, so the tom rings on through the dive.
  - Tom sweep 200 with a 50 ms swoop starts a tom at 2.9 kHz and dives it to
    rest in about 250 ms, losing 5 dB on the way: a laser under a kick that
    keeps its own chirp.
- **Snare sweep, Snare swoop:** the same pair on the snare's two networks, which
  dive together and beat under the noise.
- **Motorboat:** the feedback transistor around the kick, tom and snare runs off
  a small local supply behind a resistor.
  - A ringing network pulls the supply down. Below a point the feedback stops
    and the networks go quiet; once the supply charges back up, the step in
    voltage strikes all four networks again.
  - The kit putters in bursts a few times a second, and each burst drops in
    pitch as the supply sags.
  - With **Ring** at half and Motorboat at full, a kit that latches into one
    held note at Ring 0.95 plays bursts with gaps: the level swings 15 dB inside
    a bar, and consecutive bars differ by 24 dB against 1 dB for the held note.
- **Bank FM:** the metal bank's squarer shakes the kick, tom and snare tuning.
  - A little makes a kick metallic.
  - Past about a third of the travel the kick becomes a quieter, brighter clang,
    centroid near 500 Hz against 67 Hz stock.
- **Bank sync:** resets all six metal oscillators each time the kick or tom
  swings up through zero.
  - While the drum rings, the hats, cowbell and cymbal repeat at its pitch and
    fall with its swoop.
  - Every hat struck with a kick comes out the same hat.
- **Tank coupling:** the kick's network drives the tom, which rings about an
  octave up.
  - Past a quarter of the travel the tom answers louder than the kick.
- **Hiss into kick:** the snare's and the clap's amplifiers leak into the kick's
  network, and their hiss bows it.
  - A snare alone pulls a hum out of the kick at its pitch, about two thirds as
    loud as a kick at the top of the travel, and no two hum alike.
  - A clap buzz bows it as loud as a kick.
- **Into kick:** a wire onto the base of the kick's feedback transistor, which
  rectifies what arrives.
  - From the kit, the kick hears itself through the converter. Low on the travel
    its tail rings longer; past about 0.6 it howls at its pitch, clipped and
    swooping, and every other hit lands on the howl. Ring and Decay bring the
    howl on sooner.
  - From the bus or the mic, every note or word thumps the kick at the kick's
    pitch.
- **Tank tap:** tunes the kick's and the tom's networks off a stage of Plinky's
  melody divider, so the kick plays the tune as a bass line. ÷8 sits near the
  stock pitch and ÷16 is a sub.
- **Kick on bank:** the kick's swing on the metal bank's supply, octaves either
  way at the front of a hit, so the hats, cowbell and cymbal under a kick warble
  at its pitch and fall with its swoop.
- **Kick on amps:** the kick's swing on every amplifier's control pin. The
  snare, clap, hats, cowbell and cymbal growl at the kick's pitch while it
  rings, and at full they drop out between kicks.
- **Bank on tanks:** the metal bank's squarer ring-modulates the kick, tom and
  snare networks on their way out.
  - The kick and tom turn to clang, with energy moving from under 100 Hz up to
    400 Hz–1.5 kHz.
  - The bank keeps turning between hits, so consecutive kicks differ more than
    consecutive metal hats.
- **Hiss on tuning:** the noise transistor's hiss on the kick, tom and snare
  tuning, up to three octaves either way.
  - The drums keep their band and turn to gravel, and each hit grinds
    differently.
  - Noise bias near the knee chops the gravel in and out.
- **Tank fold:** a folding stage on the networks' outputs.
  - Overtones sweep down through each hit as it dies away, at about the stock
    level.
  - At the top the kick is a buzzing zap.
- **Trigger pulse:** how long the one-shot holds the trigger down.
  - Narrow gives a click and a clean shock.
  - Wide gives no click and less body.
- **Pulse sharing:** all eight one-shots share a timing rail, so voices fired
  together steal charge and the swoop starts lower.
  - A kick struck with a hat and a clap starts at 75 Hz against 100 at the top.
- **Trigger load:** each one-shot drains the supply at the front of its hit.
  - At the top a kick drags a ringing cowbell or cymbal down an octave, back
    over about 60 ms. Kick, snare and hat together drag it nearly two.
  - The dip reaches the shared rail a block later, so Plinky goes flat under
    busy steps.
- **Snappy:** all the way up is the noise transistor alone. Lower, the two tuned
  networks come through and beat against each other, and Tune moves them.
- **Noise bias:** reverse bias on the one avalanche transistor behind the snare,
  both hats and the clap.
  - With plenty of bias it hisses steadily.
  - Toward the knee it latches in and out at random, holding each state between
    a third of a millisecond and a tenth of a second (popcorn noise).
  - All four voices break up together mid-hit, and near the bottom the kit
    spits.
- **Kick on bias:** the kick's network rides on the noise transistor's bias.
  - While the kick rings, the snare, hats and clap are cut on one half of each
    swing and doubled on the other, so they growl at the kick's pitch and fall
    with its swoop.
  - With Hiss into kick up as well, the chopped hiss bows the network that chops
    it.
- **Dice:** puts the kit's dice on the noise junction, which rolls while the
  junction conducts and holds its last answer otherwise.
  - A maybe step repeats its last answer 74% of the time at bias 0.5 against 51%
    free, and 97% at 0.3.
- **Clap gap:** the period of the clap's burst oscillator, 9 ms stock.
- **Clap bursts:** how many bursts fire before the clap rings out, three stock.
  - Under about 3 ms of gap the train becomes a noise buzz that needs dozens of
    bursts to last.
  - At a few hundred milliseconds each burst is a separate clap.
  - A sagging rail spreads the bursts into a flam.

## The metal bank

The cowbell, two hats and cymbal share six free-running square oscillators,
tuned so that no two share a harmonic.

- **Snare metal:** feeds the snare and the clap from the metal bank in place of
  the noise transistor.
  - The snare takes the two ringing bands the hats hear, the clap the six
    squares summed.
  - Bank spread, starve, squarer, sync and FM then move the snare and clap with
    the hats.
- **Hiss latch:** a latch on the noise transistor, clocked by every move of the
  bank's sum.
  - The snare, the clap and the noise half of the hats turn to stepped grit at
    the bank's rate, coarser up the travel.
  - Bank starve slows the clock; Bank gate stops it between hits.
- **Squarer bias:** stock, the six sum like the 808's. Winding it up parks the
  summing gate at its trip point, and the hats and cymbal turn to a spray of
  needles. The cowbell is unaffected.
- **Metal:** blends the metal bank with the noise transistor on the hats'
  amplifier. Down is a noise hat with every hit the same, and up no two hits
  match.
- **Bank spread:** widens the bank without transposing it, on all four metal
  voices. The cowbell detunes, the cymbal turns glassy and the hats get
  grittier.
- **Bank starve:** slows all six together by up to three octaves.
  - The cowbell drops and its beat stretches.
  - The hats and cymbal thin to a crackle.
  - Kick, tom and snare stay at the Tune pitch.
- **Bank gate:** the six run only while the chosen voice sounds.
  - Gated on the kick, the metal voices sound only under a ringing kick.
  - Gated on a metal voice, each hit starts where the last stopped, so two hats
    in a row differ.
- **Cymbal tone:** a wiper between two taps on the cymbal's filter. Down keeps
  the body the hats throw away, and up approaches a hat.
- **Choke:** the hat and open hat share a pedal cap, and a closed step drains a
  ringing open hat. Choke moves the draining resistor.
  - _Kick cuts the kit_ drains everything.
  - _Each cuts the next_ passes the choke round the ring.
  - The hat pair stays hard-wired.
- **Accent sag:** how much each accented step takes off the one accent cap that
  feeds every voice.
  - At 0 every accent is full.
  - Wound up, a step stacking four voices gives each less than a step stacking
    one.

## The sheet and the bottle

- **Room:** a second mic across a bare concrete room, which hears only the sheet
  or only the bottle.
  - At 0 there is no room mic.
  - Up, each hit hangs about three seconds, dark, while the rest of the board
    stays dry.

## Parlor's sample bus

A counter walks a ROM of one attack and loop per voice into a DAC. A fault
reaches the counter and the data.

- **Address line:** 14 counter wires into the memory. Every word is real but
  from the wrong place, and pitch holds.
  - A low wire held down reads each word more than once, so the voice drops an
    octave and coarsens.
  - A high wire folds the recording onto a fixed half, so a voice loops inside
    its attack.
  - The top two wires are never driven high on any voice but _sampled_.
- **Data line:** the sample comes back wrong on every word, so pitch holds and
  the surface changes.
  - D7 held high folds the bottom half of each wave onto the top, and a string
    pad becomes a rectified buzz.
  - Lower wires punch a notch through each word, which sounds as gravel.
  - A bridge puts the words on a lattice and the wave in steps.
- **Glint on bus:** solders the six low address wires and the top data wires
  onto Glint's register file, so each voice reads Glint's 64 registers as its
  wave.
  - The control counts data wires down from D7. At D7–D0 the wave is the
    register file alone.
  - Each Glint note rewrites the pitch and key bytes, and an effect script
    rewrites the wave hundreds of times a second.
  - The table sounds about six semitones over the key.
  - Glint's knives, Toy on bus and cold boot reach Parlor through the wires.
  - While Glint is down, Parlor reads the registers as Glint left them.
- **CPU on bus:** the keyboard's processor scans the keys 240 times a second
  over the same data bus, and this fault lets its cycles through to the voices.
  - During each scan every voice reads processor code in place of its sample.
    The knob sets how long each scan holds the bus, from a click at the bottom
    to most of each 4 ms scan at the top.
  - The code branches, so the bytes come in short loops and jumps. The result is
    a hiss over a 240 Hz buzz: at 0.6 on a held chord, flatness 0.24 and a
    centroid of 2.3 kHz, against 0.00 and 650 Hz for the clean chord.
  - With **Thermal runaway** up, the rate registers latch code bytes.
- _Tone:_ the two-pole filter against the images over every voice, since the ROM
  was cut at 9.9 kHz with no interpolation.
- _ROM clock:_ drags the counter, so pitch and aliasing move together.

Eight bends sit inside the die, between the counter and the DAC.

- **Loop overrun:** the loop comparator may miss at each loop end. The counter
  then runs on through every voice after it in the ROM, round the memory and
  back into its own attack, at the note's pitch. At full every voice plays the
  whole ROM end to end.
- **Write strobe:** the memory's write strobe fires on the DAC clock, so the mix
  word lands back at the address each voice just read.
  - The strobe writes a lone voice back unchanged.
  - With a chord down, it writes the sum of the voices into each wave. The
    memory takes the low eight bits of the sum, so a loud sum wraps round past
    zero and the chord turns into noise lap by lap: over about twenty seconds at
    0.05, two seconds at 0.2, and at once at the top.
  - A data line fault burns into memory and compounds each lap.
  - The chip reads clean memory again when the knob returns to zero or the rail
    reboots.
- **Sign on up/down:** each word's sign bit clocks a marginal flip-flop on the
  counter's up/down pin. When a wave climbs back above zero inside the loop, the
  counter may turn round, so a voice wanders back and forth through its loop. At
  full it rocks inside one lobe.
- **Shared latch:** the four voices share one address latch, and a slow one
  hands each voice the top address bits of the voice serviced before it. With a
  chord down, each voice reads from its neighbour's place at its own pitch. A
  lone note plays unchanged.
- **Thermal runaway:** sets how fast the die warms. Each sounding voice warms
  it, and it cools slowly.
  - Past a quarter of the way to the cutout, three faults start and grow with
    the temperature. The counter drops carries, so a voice stutters back over a
    short stretch or skips ahead. Each voice's rate register latches the word on
    the data bus, so pitches jump. The processor's cycles reach the bus, as with
    **CPU on bus**.
  - Each fault warms the die further, so the faults come faster and faster. At
    the cutout temperature the chip switches off for 30 to 530 ms, then the
    voices start again from the attack at the pitch of their keys.
  - Over a cycle the chord plays clean, then hisses and stutters more and more,
    then stops. With a three-note chord held, flatness climbs from 0.00 to about
    0.27 and the centroid from 650 Hz to 2.6 kHz before each cutout.
  - The first cutout comes after about 11 s at the top of the knob, 30 s at 0.4
    and three minutes at 0.1. Later ones come every 4 to 30 s, since the cutout
    point and the temperature after each restart are drawn at random. A lone
    note warms the die a third as fast.
  - At 0 the die is cold, and a held note keeps a jumped pitch until it is
    struck again.
  - Its patch-bay lane is read once a block.
- **Slot clock:** slows the clock that hands the DAC from voice to voice, so
  only the voice whose turn it is sounds.
  - Low, the turns chop a chord into a buzz.
  - At the top each turn lasts 125 ms: a held chord plays as an arpeggio, and a
    lone note sounds one turn in four.
  - ROM clock drags it too.
- **Word on rate:** the data bus shorts into the adder in front of each voice's
  rate divider, so the word the last voice read bends the next voice's pitch.
  - A lone note bends itself and growls.
  - A chord bends round the ring and tangles into noise: at full on a held
    chord, flatness 0.16 against 0.00 clean.
  - High notes bend furthest, since their dividers are smallest.
- **Refresh:** the memory goes unrefreshed, so its bits leak to zero one at a
  time.
  - A held note crackles as the top bits go, then fades to silence: in about 4 s
    at the top and 10 s at half.
  - It works on _sampled_ too, and stacks with Write strobe.
  - The memory reads clean again when this and Write strobe are both at zero, or
    the rail reboots.

## Growler's voice card

The voice card's faults are modelled on analog synth parts. The drawing under
the **voice card** box shows each fault as a red reading on its part.

- **Hot converter:** the exponential converter's transistor pair with no heater.
  The three oscillators drift apart and octave widths stretch. Low notes stay
  near in tune and high notes disagree.
- **Leaky VCA:** the amplifier stays slightly open, so the oscillators drone
  under and between notes.
- **Contour caps:** bigger timing capacitors stretch every attack, decay and
  release by one factor. A pluck becomes a swell.
- **Mismatched pair:** one ladder transistor pair sits up to three times off the
  cutoff of the other three stages. The resonant peak moves and widens, and the
  self-oscillation pitch shifts off the cutoff.
- **Pitch droop:** the pitch-hold capacitor leaks toward 0 V. A held note sinks,
  faster the higher it started, and each new key resets it.
- **Key DAC bit:** holds one bit of the key converter high. Keys with that bit
  set play as written, and every other key jumps up by the bit's weight in
  semitones.
- **Sag:** a weak regulator. Loud notes dip the pitch and close the filter on
  each hit, and both recover as the note fades. **Starve** and a brownout also
  drag the pitch, since the card shares the toy's rail.
- **Regulator trip:** the card's regulator sits on a poor heatsink and runs
  through a thermal cycle while the card is on.
  - Cold, the voice plays clean.
  - Past about two thirds of the way to its limit, the oscillators drift apart
    by up to six semitones, the emphasis climbs into self-oscillation, the
    ladder drive rises and the cutoff opens.
  - At the limit the regulator shuts off and on in bursts for three to five
    seconds. Each time the supply falls, the note drops up to two octaves.
  - Cool again, the voice plays clean and the cycle restarts.
  - The trip and restart temperatures and the warming rate change each cycle, so
    no two cycles match. The knob sets the warming rate: a cycle takes 25 to 45
    seconds near the bottom and 9 to 14 seconds at full. Loud playing warms it a
    little faster.
- **VCA thump:** the VCA's control voltage feeds through to its output, the
  thump of a VCA nobody trimmed.
  - Every attack lands with a click and a thud, and the note leans on the output
    stage under it for a moment. A short release kicks the other way.
  - An attack slower than about 0.1 s, or bigger contour caps, soften it. An
    accent hits harder.
  - **Feedback** carries the thump back into the ladder.
- **Folding pair:** the ladder's input transistor pair sits off centre, so a
  loud input folds back instead of clipping, the top side sooner than the
  bottom. The knob and **Drive** set how many times it folds.
  - The emphasis returns through the same pair, so the ladder folds its own
    ringing.
  - Up to about half way the note keeps its pitch and changes colour. Near full
    it drops into sub-octaves and bursts of noise, and locks back in for
    stretches. More emphasis gets there sooner.
- **Hold strobe:** the strobe of the pitch hold comes off osc 3. The pitch
  voltage, with its glide, modulation and **Out to pitch**, reaches the
  oscillators once per cycle of osc 3 and stays there until the next cycle.
  - With osc 3 on _lo_, notes arrive late and short ones go missing, so a line
    from the melody memory keeps its rhythm and loses some of its pitches.
  - With osc 3 _free_ or _keyed_, a glide climbs in steps, and **Out to pitch**
    settles into repeating figures.
  - Below the top of the knob the switch leaks, and the pitch creeps toward the
    key between strobes.
  - **Pitch droop** drains the held voltage and each strobe refills it, so the
    pitch falls and snaps back at the rate of osc 3.

More cables run from the output jack, under the **mixer** box beside
**Feedback**.

- **Out to pitch:** the output goes into the pitch inputs of osc 1 and osc 2
  through the jack's coupling cap. The oscillators chase their own filtered
  output, so a note with the cutoff open tears into noise as it swells and
  settles as it fades. With the cutoff low it roughens the note.
- **Out to gate:** the rectified output sits across the gate line. When the
  output passes a level the gate closes, the note releases, and the gate opens
  again when the output falls to a quarter of that level. A held key stutters at
  a rate set by the contours, the emphasis and **Feedback**. Higher settings
  close the gate at a lower level. A key struck while the gate is closed waits
  for it to open.
- **Out to sync:** the output goes into the sync input of osc 1 and osc 2. While
  it is above the sync comparator's threshold both oscillators sit at the start
  of their cycle, and they run again once it falls back. The loop runs through
  the ladder, so the cutoff and the contours move the pitch of a held key.
  - Near the bottom of the knob the threshold is high and only the loudest peaks
    reach it.
  - Around two thirds the note jumps above its key and follows the filter: a 110
    Hz saw sounds at 145 Hz with the cutoff at 200 Hz and at 227 Hz with it at
    1600 Hz.
  - At the top the threshold is at zero. A square parks high, the output's
    coupling cap takes a moment to let go, and a bass stalls into thuds near 30
    Hz.
- **Out to cutoff:** the output goes into the ladder's cutoff control input.
  Each upward swing opens the filter and each downward swing closes it, inside
  every cycle of the note.
  - The low end thickens as the knob comes up.
  - With **Emphasis** near the top, the ladder's ringing bends: a 220 Hz
    self-oscillation picks up a second harmonic a third as loud at 0.6, and at
    full it breaks into noise that follows the loudness contour.

One AUDIO cord comes into the mixer. It sits under the **mixer** box, and on the
bench it is the grey cord from a machine's AUDIO out to the synth's AUDIO in.
Plinky, Glint, Parlor, Growler and Howler have an AUDIO out under their CV jack,
and Clatter has one on its plate.

- **Cord in:** how much of the cord goes into the mixer. The ladder and the
  contours shape whatever it carries, and with the gate line soldered the
  contours fire on Plinky's notes.
  - With the three oscillators down, the source plays through the filter alone.
    With them up, Growler's bass follows Plinky's tune under it, and the two
    drive the ladder together.
  - Past 1 the cord overdrives the ladder.
- **Cord from:** which AUDIO out the cord is in.
  - Plinky's cord comes off its output pin, ahead of its volume and mute.
  - Every other machine's comes off its output, ahead of the desk's mute, so a
    muted source is heard only through the synth.
  - Clatter through the ladder opens on Plinky's notes, or on the kit's own hits
    with a TRIG cable from the kit into the synth.
  - A machine the board runs after the synth arrives a block late, so Howler
    into Growler is a block behind. A synth's cord from its own output is a
    feedback patch.
- **Cord divider:** a flip-flop chain on the cord. ÷2, ÷4 and ÷8 square up the
  source through a trigger and divide it one, two or three octaves down, through
  a coupling cap into the mixer, so Plinky's tune plays as a bass line. The
  jack's legend shows the division.
  - A sound that decays under the trigger stops the count, and the cap drains
    the cord to silence.
  - Chords and drums cross zero out of step, so they count into ragged
    subharmonics.

## The drum machine's pattern bus

The bus runs between the step counter and the pattern memory. The four wire
faults (to ground, to +V, bridged, cut) change which cell the memory answers
with.

- **Address line:** changes which step plays.
  - A0 held low files each odd step on the even one below it and halves the
    resolution.
  - A3 held high plays the back half of the bar.
- **Data line:** the trigger line itself, so other instruments on that line hear
  the change.
  - Forced high, that voice fires on every fetched step.
  - Forced low, the row shows and never sounds.
  - A bridged pair fires where both rows agree.
- **D8:** the ninth data wire, after the eight voices in grid order. D8 sets how
  hard a voice is struck.
  - Held high, the accent fires on every step, and with **Accent sag** wound up
    the kit pumps by how many voices each step strikes.
  - Held low, the accent row shows and never sounds.
  - Bridged to a neighbouring row, the accent fires where that row does, for
    example on crashes alone.

## The counter's own clock

- **Clock slip:** an edge on the step-counter clock too slow to cross the
  threshold leaves the counter behind. That step plays twice and the bar grows a
  step.
  - The pattern walks against the accent row and any row not sixteen steps long.
  - _Kit sync_ keeps the toy at the requested tempo while the kit slips.
  - At maximum the machine stays on one step at the step rate.
- **Step tap:** clocks the step counter off a stage of Plinky's melody divider
  in place of the tempo knob.
  - High notes run the pattern fast and low notes slow, and a rest keeps the
    last note's rate.
  - The knob moves the wire from the sixth stage to the first. At the top the
    counter steps at the note's pitch, so the pattern plays as a tone, and each
    row you write changes its timbre.
  - The kit stops while Plinky is down.
- **Clock rush:** the kit output leaks onto the timing node of the step clock.
  - Above zero, loud playing speeds the clock, the extra steps make the kit
    louder, and the pattern runs up toward a buzz, past 100 steps a second at
    full. A resettable fuse in the kit supply then trips: the kit plays at an
    eighth of its level and half tempo while the fuse cools, then starts again
    near the set tempo. The fuse trips at a slightly different point each time,
    so each run up is a different length. At full the fuse is open about a third
    of the time.
  - Below zero, loud hits slow the clock, so the pattern stumbles after every
    loud step.
- **Counter turn:** a voice's trigger line on the counter's up/down pin. Each
  strike turns the pattern round, so a kick on step one bounces the bar across
  the downbeat.
- **Row clock** and **Row rate:** one row on a second counter, stepping in
  triplet eighths, triplet sixteenths, fives, dotted eighths, half or double
  time against the kit, restarted every downbeat.
- **Counter reset:** a voice's trigger line soldered to the counter's
  synchronous clear. After that voice strikes, the next clock edge loads step
  one.
  - A snare on step five of the rock beat makes a five-step bar.
  - Rows of different lengths realign at each reset.
  - A maybe step on the reset voice rolls the bar length each lap.

- **Pattern loop:** the pattern memory's output tied back to its input, so the
  pattern rewrites itself a lap at a time.
  - _Return inverted_ plays every row's gaps every other bar.
  - _Return a step late_ slides every row one step later each bar, under a fixed
    accent row.
  - _Each row into the next_ passes each part down the grid a bar at a time,
    round to the kick after eight bars.
  - _Return through an XOR_ mixes each step with its neighbour. A sixteen-step
    row returns within 255 bars.
- **Pattern rot:** the pattern memory leaks, as a dynamic RAM does when its
  refresh fails.
  - Each time the counter reads a step, a stored hit may fade out, and a voice
    that fires may flip the same step in the rows on either side of it, now and
    then one step over. The top and bottom rows count as neighbours.
  - Below full, a refresh writes the grid back into some cells on each pass. At
    0.5 the rock beat picks up a stray hit on an empty row now and then. At full
    nothing is refreshed and over a few dozen bars the bar spreads across all
    eight voices: the centroid rises from 160 Hz to about 2 kHz.
  - Turning it down from full pulls the pattern back toward the grid over a few
    bars. Writing a row on the grid loads it back in. While **Pattern loop** is
    on, the loop's cells play and rot waits.
- **Out to address:** low bits of the kit's summed output bridged onto the four
  address lines of the pattern memory through a loose contact.
  - At each step the contact may close, and the output at that moment picks
    which step the memory plays. The knob sets how often it closes.
  - Only the voices written on the grid play, in a different order each bar. On
    the rock beat consecutive bars differ by 2 dB stock, 5 dB at 0.05 and about
    19 dB at full.
- **Scan:** time the chip takes to move from one voice to the next. Slowed, a
  multi-voice step becomes a flam in row order.

## The drum machine's sample ROM

The eight slabs sit end to end, kick first and cymbal last. **Sample ROM**
appears once the kit is sampled.

- **Slab counter:**
  - End stop cut: the counter runs through every later slab, so one kick hit
    plays about four seconds of the kit.
  - Up/down pin wired: the slab plays backwards, tail swelling into the attack.
  - Both: one cymbal hit plays the whole kit in reverse.
- **ROM address:** a wrong address often reads another voice's slab. A0 low
  reads each word twice. A16 high puts the kick's counter in the open hat's
  tail, then the cymbal's attack.
- **ROM data:** a twelve-bit word. D11, the top bit, folds each hit into a
  square-edged blat at about 1.7 times the level. The low wires are barely
  audible.
- **Cut depth:** shared with the pattern bus.

## The oscillator's loop

**Chases**, on Chaos osc, puts Osc A in a phase-locked loop with another
machine. A comparator squares the machine up, a detector says whether the
oscillator is early or late, and a capacitor turns that into its pitch. It works
with the machine muted, but not with its level at zero.

- A single line it catches: it swoops into each note, overshoots and settles.
- A chord has no one pitch, so it scrambles between the notes.
- In a rest the detector only ever says early, so it dives. **In the gaps**
  picks whether it fades out on the way down or sits at the bottom and clicks.
- **Lands on** is the counter in the loop: ×3 settles an octave and a fifth over
  the note, ÷2 an octave under.
- **Loop cap** dries the capacitor out. A good one glides in and holds. From
  about a third up the pitch swings round the note, and at the top it swings two
  octaves either way.
- **Cross-mod** and **Starve** push the oscillator off while the loop pulls it
  back.
- Each machine's **hunted** switch brings the oscillator in after it.

The constants were set from measurements, and nobody has listened to it.

## The trigger patch's other faults

See [the trigger patch](features.md#trigger-patch) for wiring.

- **Retrigger:** pulses the trigger line. Past roughly 40 Hz the retrigger
  period becomes pitch.
- **Retrig tap:** clocks the retrigger off a stage of Plinky's melody divider
  wherever it already runs, so the hammered drum plays the tune. ÷8 sits near
  the 30 Hz chatter of a bent toy kit.
- **Trigger floor:** how far a voice must decay before its one-shot answers
  again. Zero strikes on every pulse; maximum waits for a full finish. The
  sequencer, pads, mic and keyboard all pass through it.
- **Ring trigger:** a comparator on one tank's ring, soldered onto other voices'
  trigger lines. It strikes once a cycle while the ring is loud.
  - _Kick fires hat_ rattles the hat at the kick's pitch and swoop.
  - _Kick fires itself_ drones around 100 Hz and never stops. **Trigger floor**
    lowers the drone and divides it out at maximum.
  - _Kick fires the kit_ strikes all seven other voices every cycle.
  - The sampled kit reads the slab's output.
- **Self fire:** each voice's envelope wired back onto its own trigger line
  through a comparator that trips once the voice has drained to the trigger
  floor. Each repeat strikes at this fraction of the last one's strength.
  - Partway up, a lone kick trails a few hits that die out.
  - Near the top every voice loops on its own decay: the hats fast, the kick
    slowly. Decay, the rail and the trigger load move the loops apart.
  - A step on the grid restarts a voice's loop, and every repeat lands on the
    trigger bus, so the bay's ADSR and the TRIG cables follow it.
- **Trigger bias:** a trimmer on the kit's trigger input, where a bay wire
  lands. Each time the bias and the wire together rise through the one-shot's
  threshold, halfway up, the kit fires the step it is on.
  - Just under halfway, a small wobble on the wire plays the kit.
  - An LFO plays a pulse at its rate; the mic, the feedback bus or the chaos
    shape play the kit off what the board is doing.
- **Cross-patch:** bridges two voices' envelope pins, so one amplifier follows
  another voice's envelope.
- **Rotate:** cycles the cross-patch through the original three voices.
- **Whole kit:** extends the cross-patch to every voice, including voices with
  no steps.
- _Triggers and cross-patch_ fold: dashed red wires run from a choking trigger
  line to its voice, solid red from a ring-trigger voice to the lines it fires,
  and red from a cross-patched voice to the amp it drives.
- **Mic patch:** wires the mic past the mixer into the circuit.
  - Plinky's supply rail: yelling browns the toy out.
  - Plinky's clock pin: the pitch of your voice sets the tempo and tuning, and
    silence slows the toy to clicks.
  - Plinky's address bus: louder sounds jump further through the song.
  - Plinky's data bus: talking shifts the notes and yelling scrambles them.
  - The oscillator's FM input, or its sync input, where each cycle of your voice
    restarts oscillator A.
  - The delay's feedback path, the ring modulator's carrier, or a drum machine
    or glitch buffer trigger line.
  - Spool's capstan motor: the tape runs as fast as you are loud.
  - Growler's external input, under its filter and envelope.
  - Glint's data bus: your voice overwrites registers, and they stay
    overwritten.
- **Restarts the file on:** puts a dropped audio file on a kit voice, any hit, a
  keyboard note or the mic.
  - **Ending** one-shot: the file plays as one more drum voice, retriggered on
    every hit.
  - **Ending** loop: each hit restarts the file.

## The patch bay and body pad

The patch bay is four free wires.

- **Sources:** the bay's LFO, the sag on the dying supply, the output envelope,
  the mic, a body pad axis, the feedback bus, the chip's sequencer ramp across
  each ROM step (locked to the tune), either box's trigger line, and board heat
  (slowest, never resets).
- **Destinations:** a filter cutoff, a carrier, a clock, the shift or
  word-length controls, tape speed or delay time, glitch chance, stompbox drive,
  the kit's trimmer, the spring tank's decay, the drum cross-patch amount, the
  feedback amount, or another wire's depth.
- **Starve** and **second cells starve:** one wire sags every machine on that
  set of cells.

- **Toy chip lanes (twelve):** **crosstalk**, **scan**, **PWM** and **short**
  move every sample. The envelope cap, ghost keys, loop wire and the song and
  divider knives step once a block. Drum hit onto scan chops a held chord into
  an arpeggio on every kick.
- **Toy feedback lanes:** **step tap**, **envelope relax**, **envelope on
  divider**, **PWM tap**, **FM on clock** and **hold** move every sample. The
  output's address and data lines step once a block, and **FM toy on bus** steps
  through the bit counts. An LFO onto envelope relax sweeps every note between a
  stutter and a buzz. **Charge pump**, **crash** and **noise divider** also move
  every sample.

- **Kit lanes:** **tempo**, **swing**, **chance**, **decay** and **ring**. Drum
  hit onto chance lets fills feed themselves.
- **S&H clock:** what strobes the S&H shape's latch, the end of each LFO cycle
  or a wire from the kit's trigger lines, every hit or one voice's. On a voice,
  a wire off the S&H jumps on that drum and holds between its hits.
- **chaos:** bay oscillator shape that folds along a Rössler-style band and
  never repeats a point.
- **drunk:** bay oscillator shape, a bounded random walk that reflects off the
  ends.
- **Body pad:** two bare contacts; touching both makes your body resistance the
  control. It does nothing until a bay wire is soldered to it.

## The crusher's converter

The crusher's **the converter**, **the DAC** and **fault on the bus** folds
rebuild it as one converter taking both channels in turn onto a 16-wire bus into
an R-2R ladder.

- **Converter:**
  - **SAR:** resolves one bit per comparator decision, and the comparator slows
    as the board's supply sags. Bits it has no time for keep the last word, so a
    starved toy turns the crusher coarse while it browns out.
  - **μ-law:** the telephone curve. A fault on a top wire jumps the level by
    octaves.
  - **ADPCM:** four-bit steps to a decoder that tracks the signal. A bad word
    drifts it until the next block header, 505 words later.
  - **delta:** one bit up or down. **Bits** sets the step: at 16 the converter
    cannot follow the board and grinds below 500 Hz, and at 8 it hisses.
- **Sample clock:** **toy RC** runs off the toy's rail, so the crush rate dives
  with a starve and stops while the toy reboots. The **crush clock** mic jack
  takes one sample per cycle of your voice.
- **Ladder mismatch:** the top rung comes out short, so every zero crossing
  steps backwards, and the board's heat widens every rung's error.
- **DAC reference:** multiplies every code by the rail, the toy, the mic or the
  crusher's own input.
- **Logic gate:** combines each word with another machine's word by XOR, AND or
  OR.
- **Fault on the bus:** both channels share the wires. A cut pin drags after its
  neighbour's edges, the loudest fault on audio words: D15 cut moves the take
  3.6×, D15 to a rail 2.3×.

## The codec

The Codec bend runs the board through a perceptual encoder and straight into its
decoder, two frames late. The dry path waits the same two frames.

- **Bitrate:** each frame the encoder spends its bits on the loudest bands and
  zeroes the rest.
  - The low-pass sits near 16 kHz at 128 kbps, 10 kHz at 64, 3 kHz at 8 and 900
    Hz at 1.
  - Under about 64 kbps, bands flicker in and out frame to frame and the top end
    swirls.
  - Mid and side share the budget, and side pays a penalty that grows as the
    rate falls, so a thin stream folds toward mono.
- **Frame:** 128 to 2048 samples a hop. A long frame smears each hit backwards
  into a pre-echo, and a short one buzzes at its frame rate when frames repeat.
- **Packet loss** and **Conceal:** a lost frame is replayed (a buzz), muted, or
  rebuilt from the last spectrum with scrambled signs (a hiss shaped like the
  note). **Fault clustering** bunches losses into bursts.
- **Bit errors:** a scalefactor bit flip jumps a band by up to 24 dB, a
  coefficient bit flip chirps one bin at full scale, and a lost sync point turns
  the rest of the frame above it into noise.
- **Decoder load:** how close the decoder runs to its deadline. A sagging supply
  slows it, so a starve or a brownout makes frames late and the decoder conceals
  them.
- **Generations:** feeds the decoded output back into the encoder, so the codec
  re-encodes its own artefacts every two frames. The loop rings at the frame
  rate, and past 1 it sustains itself after the board stops.
- **Alias:** leaves the time aliasing uncancelled, so each frame plays with a
  reversed copy of itself on top. A giant frame (2048 samples) reverses 43 ms at
  a time.
- **Scramble:** the decoder misreads one field of the stream, and **Scramble
  kind** names the field.
  - **bands:** the decoder files bands under other bands, so the tune jumps
    between registers.
  - **rate:** the decoder reads the sample-rate bits as a lower rate and plays
    the frame that much slower. Some rates land a fifth, an octave or an octave
    and a fifth down, and the others land between notes. The end of each slow
    frame is cut, which buzzes at the frame rate.
  - **invert:** the decoder plays the bins under a carrier back to front, as a
    voice scrambler does. A rising line falls, and the bass moves up under the
    carrier while the notes there move down.
  - **pan:** the decoder reads bands above the bass as intensity stereo and
    throws each hard left or right, which spreads a mono toy across the field.
- **Scramble hold:** on frame, the decoder draws a new scramble every frame. On
  hit, it keeps one until the level at the encoder jumps, so the scramble
  changes with each note or drum hit.
- **Freeze:** holds the last decoded spectrum with fresh signs each frame, a
  drone made from whatever was playing.
- The patch bay's **codec rate** and **codec errors** lanes ride Bitrate and Bit
  errors.

### The cloud

**Smear** gives the decoder a longer memory. A second transform (2048 samples a
hop, 4096 above 64 kHz) splits what the codec plays into separate tones, and
each tone keeps its own level, pitch and phase. Freeze scrambles the signs of a
held spectrum, so one held note comes out as a band of hiss. In the cloud the
same note stays a sine: at 440 Hz, 95 to 99% of the held sound's level is at 440
Hz, against 7 to 25% with Freeze alone. With Smear at 0 none of this runs.

- **Smear:** how long a tone takes to die away, from 0.15 seconds at the bottom
  to 30 near the top. At 0.8 it is ten seconds. All the way up nothing dies
  away. The cloud replaces the decoded signal over the first fifth of the
  travel. It hears the middle of the stereo field and gives each tone above 150
  Hz a place of its own in it.
- **Freeze** with Smear up stops the cloud listening and keeps the chord it has.
- **Climb:** every tone slides at the same rate, up to three octaves a second
  either way. A copy an octave below fades in as the first leaves, so the level
  of a frozen chord held within 0.1 dB over 30 seconds of climbing. At 0 the
  chord slides back to its own pitch.
- **Sieve:** right of the middle it keeps fewer of the loudest tones, down to
  about three, counting the bass for less, as an ear does. Left of the middle it
  drops the loudest and scrambles the phases of the rest. What is left comes up
  by at most 30 dB.
- **Stuck line:** an address line of the memory held low. Tones whose address
  needs that line are lost, and the rest play again higher by 12 Hz for A0,
  doubling per line to 3 kHz for A8.
- **Opened by:** a machine, or the mic, opens the cloud through a twelve-band
  vocoder. It reads the machine ahead of its mute, so a muted kit can play the
  chord.
- **Generations** feeds the cloud back in, so with Climb up each lap starts from
  a new pitch.
- The patch bay's **codec smear**, **codec climb** and **codec sieve** lanes
  ride the three knobs.

The stock tune and a rock beat through the codec at 128 kbps, seconds 4 to 8.
Range is the gap between the quiet and loud tenths of the 50 ms levels. A
flatness nearer 0 dB is noisier, and a lower one has fewer, clearer tones.

| setting             | level    | range  | centroid | flatness |
| ------------------- | -------- | ------ | -------- | -------- |
| no cloud            | -12.4 dB | 4.4 dB | 148 Hz   | -20 dB   |
| Smear 0.3           | -14.0 dB | 3.2 dB | 329 Hz   | -26 dB   |
| Smear 0.8           | -11.0 dB | 0.7 dB | 219 Hz   | -27 dB   |
| Smear 1             | -9.8 dB  | 0.6 dB | 217 Hz   | -26 dB   |
| Smear 0.8, Sieve 1  | -11.0 dB | 0.7 dB | 1269 Hz  | -37 dB   |
| Smear 0.8, Sieve -1 | -12.2 dB | 0.7 dB | 3720 Hz  | -11 dB   |

A new note takes 43 to 85 ms to rise in the cloud. On a busy machine the codec
cost 1.1% of a core with no cloud, 3.1% with Smear up, and 4.4% with everything
on.

## The rack reverb

The Rack verb bend is a budget digital reverb from the 1980s. A plate program
runs out of one 64K-word memory on a 29.8 kHz sample clock, with fixed 10 kHz
filters either side of the converters.

- **Decay**, **Size**, **Pre-delay**, **Damping** and **Wander** set the
  program. Decay past 1 grows the tank until the memory words clip. Size scales
  every delay, and at the largest sizes the pre-delay shortens to fit the
  memory.
- **Clock:** a slower clock makes every delay longer, and the fixed filters pass
  the images around it, so the tail turns long and gritty. Moving the clock
  while the tail rings bends the tail's pitch.
- **Supply drag** runs the clock off the board's sagging supply, so a starve or
  a brownout drags the tail down.
- **Word** keeps 4 to 16 bits of each memory word, 12 as shipped. The tank
  truncates on every write, so a short word ends each tail in hash.
- **Refresh fail:** bits leak out of words at random, and the damaged words go
  round the tank, so the tail sparkles and then fizzes.
- **Fault on the bus:** one of sixteen address or data wires cut, grounded,
  pulled up or bridged.
  - An address fault sends every read and write to the wrong word. A low line
    roughens the tail, and a high one pulls in audio from seconds ago.
  - A data line stuck high adds an offset that the tank feeds round until it
    clips.
- **Freeze** shuts the input and holds the tank at full decay. Refresh fail, the
  word length and the knives keep working on what it holds.
- The patch bay's **rack clock** and **rack decay** lanes ride Clock and Decay.
- **Writes the tune of:** the reverb and Growler's or Howler's melody memory sit
  on one RAM with a dead chip-select. Each time the tail goes round, about every
  two seconds, it writes itself over the tune, and the new riff feeds the
  reverb. A loud tail writes wide leaps and a dying one settles onto a note. The
  synth's memory has to be on and playing; off, your own notes come back.

## The radio

The Radio bend plays the board into a small FM transmitter and listens to it on
a pocket radio. Another machine, or the mic, can broadcast beside it.

The stage works on the radio band itself. Each station is a carrier swinging
about its own frequency, the radio adds them up through its tuning filter, and
the sound is how fast the sum turns. Static, whistles and one station shutting
out another all come from that sum.

- **Distance:** weakens the board's station. Hiss first, crackle on the loud,
  fast parts past halfway, and static at the top.
- **Dial:** tunes off the station, up to 50 kHz either way. At 0.6 the board is
  nearly gone, and past that it comes back upside down and broken up. Turned up,
  it lands on a second station 50 kHz away.
- **Deviation:** how far the sound swings the carrier. Past about 40 kHz the
  detector folds, so loud peaks come out quieter than soft ones.
- **Lock on:** the radio retunes to whatever it hears loudest, and a second
  station can drag it off.
- **Fading:** each station arrives by two paths of changing length, so it swells
  and sinks at an uneven rate. Two stations fade separately and take turns.
- **Rail:** the transmitter shares cells with the toy and the board's output, so
  every loud hit drags the station down the dial and thumps. With the Dial at
  0.45 the hits drop into static. A dying toy loses the station altogether.
- **Two aerials:** the left side listens near the board and the right side near
  the second station, each with static of its own.
- **Second station:** picks the machine. The radio plays the stronger station
  and all but silences the other.
  - **Its power:** at 6 dB either way the loser is over 30 dB down. At 0 the two
    trade places many times a second.
  - **Carriers apart:** the two whistle at this distance, and the sound on both
    bends the whistle.
  - **On the air:** always, or only while its machine sounds, so each drum hit
    shuts the board out and lets it back.
- The patch bay's **radio distance**, **radio dial**, **radio rival power** and
  **radio carriers apart** lanes ride four of the knobs.

A tune and a rock beat at 130 bpm through the radio, fully wet, seconds 1 to 5.
Change is the rms difference from the dry board over its rms. Swing is the gap
between the quiet and loud tenths of the 50 ms levels. Flatness runs from 0 for
a sine to 1 for white noise.

| setting                              | change | level   | centroid | flatness | swing   |
| ------------------------------------ | ------ | ------- | -------- | -------- | ------- |
| (dry)                                |        |         | 1448 Hz  | 0.05     | 8.3 dB  |
| every knob at rest                   | 0.25   | −0.4 dB | 1120 Hz  | 0.04     | 8.2 dB  |
| Distance 0.5                         | 0.37   | −0.1 dB | 2610 Hz  | 0.32     | 7.2 dB  |
| Distance 1                           | 2.16   | 6.1 dB  | 3883 Hz  | 0.85     | 0.4 dB  |
| Distance 0.5, Fading 1               | 1.01   | 2.2 dB  | 3743 Hz  | 0.74     | 9.7 dB  |
| Dial 0.6                             | 1.15   | −7.8 dB | 4109 Hz  | 0.34     | 17.2 dB |
| Deviation 120 kHz                    | 0.61   | −4.0 dB | 984 Hz   | 0.04     | 4.8 dB  |
| Rail 1                               | 0.46   | −0.3 dB | 899 Hz   | 0.03     | 8.3 dB  |
| Rail 1, Dial 0.45                    | 0.92   | −8.8 dB | 2370 Hz  | 0.21     | 9.1 dB  |
| kit at 0 dB, 90 Hz apart             | 0.56   | −2.4 dB | 1406 Hz  | 0.26     | 9.4 dB  |
| kit at −2 dB, 12 kHz apart           | 0.94   | 1.2 dB  | 8045 Hz  | 0.09     | 2.8 dB  |
| kit at 8 dB, 14 kHz, when it sounds  | 0.98   | 0.5 dB  | 3083 Hz  | 0.06     | 6.6 dB  |
| kit at 6 dB, 30 kHz, same, Lock on 1 | 1.37   | 0.8 dB  | 605 Hz   | 0.05     | 12.4 dB |

The constants were set from these measurements, and nobody has listened to it.

## The TV

The TV bend shows the board on a television with a bad horizontal hold. A set
draws its picture in lines, and starts each one on a sync pulse. Here the pulses
are the board's own loud peaks: every line starts again from the last one, so
the sound is cut into equal pieces that all begin on a peak, and that is a note.

- **Line rate:** the note. A low rate growls and a high one whistles.
- **Hold:** at the top the note stands still. Lower, each line starts a little
  later than the last, so the picture rolls and snaps back.
- **Sync:** how tall a peak has to be to count. Turned up, one drum hit is drawn
  over and over until the next.
- **Tear:** loud sound drags the start of each line out of place.
- **Ghost:** a second copy six milliseconds late and upside down.
- **Interlace:** odd lines on the left, even ones on the right.
- **Line rate follows:** runs the lines off Plinky's melody, so the drums play
  the tune.
- The patch bay's **tv line rate** and **tv hold** lanes ride two of the knobs.

A tune and a rock beat for five seconds, fully wet. Pitched is how far the sound
matches itself one line later, from -1 to 1. Brightness is the rms frequency.

| setting                   | change | level  | brightness | pitched |
| ------------------------- | ------ | ------ | ---------- | ------- |
| (dry, at 110 Hz)          |        |        | 1768 Hz    | 0.12    |
| every knob at rest        | 1.68   | 2.9 dB | 2380 Hz    | 0.72    |
| drums hold a note         | 1.90   | 3.3 dB | 2360 Hz    | 0.91    |
| the picture rolls         | 1.61   | 2.3 dB | 2429 Hz    | 0.11    |
| torn at the edges         | 1.70   | 2.6 dB | 2729 Hz    | 0.16    |
| a line in each ear        | 1.66   | 2.5 dB | 2104 Hz    | 0.10    |
| everything sings the tune | 1.26   | 4.0 dB | 2824 Hz    |         |
| Ghost 1                   | 1.40   | 0.3 dB | 2369 Hz    | 0.70    |
| Sync 0                    | 1.42   | 0.7 dB | 1746 Hz    | 0.27    |
| Line rate 1000 Hz         | 1.60   | 1.9 dB | 4556 Hz    | 0.61    |

The constants were set from these measurements, and nobody has listened to it.

## The clipper's amp

The Clipper's **the amp** fold rebuilds it as the toy's own LM386 on one of the
board's supplies, into a small speaker. Every control rests off, and the amp
rests on the bench supply.

- **Supply:** shared cells, second cells or bench. The amp's headroom is its
  supply pin's voltage, so a starve on its cells makes it clip earlier and
  quieter, with a crossover gap. Below a quarter of the rail it mutes until pin
  7 recharges, then pops back in.
- **Draw:** the current the amp pulls, more when it clips. On the shared cells
  it sags the toy's rail a block later, the amp mutes, the rail recovers, and
  the board motorboats with nobody touching it:

  | Draw | toy dives | amp drops out | period    |
  | ---- | --------- | ------------- | --------- |
  | 0.25 | 1.8 semis | 2.7 a second  | irregular |
  | 0.5  | 3.2 semis | 9 a second    | 96 ms     |
  | 1    | 4.7 semis | 12 a second   | 75 ms     |

  Drive at 30 dB takes the dive to 7.7 semitones. On the bench the amp still
  sputters on its own and the toy holds pitch.

- **Pins 1–8 gain:** 20× to 600×. Bandwidth falls as the gain rises, and from
  about 270× the amp oscillates: 2.7 kHz at 300×, 1.3 kHz at 600×.
- **Bypass pin:** pin 7's cap lifted. The amp squeals at 8.5 kHz at 0.7 and 3
  kHz at 1 on a full supply, lower as its supply sags (1.25 kHz on a starved
  rail), and with Draw up it motorboats at 40–90 Hz instead. The **clip bypass**
  mic jack feeds your voice in through the supply.
- **Blocking:** hard clipping charges the output coupling cap, which biases the
  amp shut, so it chokes after each loud hit and sputters back.
- **Speaker:** a cone whose resonance climbs from 120 Hz to 960 Hz as it
  shrinks. Its output follows the cone's acceleration, so a cone pinned at its
  stop goes silent, and each slam clicks and rattles.

## The delay pedal's bucket brigade

Ricochet's **analog** mode is a bucket brigade on one clock. Two faults reach
that clock, and both rest off.

- **Clock pull:** the output's rectified swing loads the clock's timing cap.
  Loud repeats slow the clock as they go in and come back out sharp, so the
  echoes climb in pitch while they are loud and settle as they fade.
- **Clock on the rail:** how much of the clock runs off the shared cells. A
  starve stretches the delay and dives every repeat on the line; when the supply
  comes back they rush up again. Below the toy's dead voltage the clock nearly
  stops.
- The patch bay's **echo pull** and **echo sag** lanes ride them.

## The comb's bucket brigade

The Comb's **Chip** switch rebuilds it as a bucket brigade behind a compander,
on an RC clock. The clock is the pitch times the buckets: 1024, 256 or 64. Below
about 18 kHz the clock is in earshot, so a short chip or a low note darkens the
comb and folds its input around the clock. Every fault rests off.

- **Kit pluck:** the kit's trigger line couples into the chip's input, so every
  hit plucks the comb, with the kit's fader down too.
- **Loop amp:** drives the loop's op-amp into lopsided rails. The ring buzzes
  instead of decaying, and past halfway the coupling cap blocks, so it
  motorboats: 60% of the take silent at full.
- **Compander pump:** the compressor's detector slows, so a hit after a gap
  blooms up to 9 dB over the comb's own peak and collapses.
- **Clock whistle:** the clock bleeds onto the output, rung by the buckets.
  Heard on 64 buckets below 280 Hz and on 256 below 70 Hz.
- **Clock pull:** the comb's output drags its own clock, so the ring
  frequency-modulates itself into noise; past unity feedback it goes chaotic.
- **Clock on the rail:** the clock runs off the shared cells. A starve dives the
  comb, and below the toy's dead voltage it freezes on its buckets.
- The patch bay's **comb pluck**, **comb rail**, **comb pump**, **comb
  whistle**, **comb pull** and **comb sag** lanes ride them.

## The frequency shifter's Bode box

The Freq shifter's lower headings rebuild it as an analog Bode shifter: two
allpass chains, a quadrature oscillator, both sideband outputs and an input amp
where the feedback comes back in. Every control rests off.

- **Drift** (the allpass pairs): the chains' parts walk apart as they heat with
  the power through them, so the turned-away sideband leaks back on loud bars
  and fades as they cool. On a 500 Hz sine shifted 300 Hz, full Drift leaks it
  at +7 dB loud and −5 dB quiet; 0.3 gives −9 and −16. Board heat walks the
  parts further.
- **Quadrature** (the oscillator): the sine trimmed off 90° from the cosine. The
  other sideband comes back at every frequency, −13 dB at 0.3, equal at 1.
- **Kit knock** (the oscillator): each kit hit throws the oscillator out of
  quadrature and it settles over a tenth of a second. At 1 a hit flips the
  shift's direction (+10 dB) and it swings back to −12 dB within 250 ms.
- **Rail** (the oscillator): the oscillator runs off the shared rail. A full
  rail changes nothing. A quarter sag stops the shift, a half sag runs it
  backwards, and the integrators clip at the rail so the carrier squares up. On
  a starved toy the take's flatness goes from 0.08 to 0.36.
- **Carrier leak** (the oscillator): the multiplier is unbalanced, so the
  carrier comes through at the shift frequency, and with Feedback up it stacks
  into a buzz at every multiple of the shift.
- **Outputs** (the outputs): up shift left and down shift right, each with its
  own feedback, so with Feedback up one side climbs while the other falls.
- **Loop clip** (the outputs): the input amp clips hard and lopsided. Each lap
  adds harmonics for the next to shift, and the offset lets the carrier through
  on loud notes. At Feedback 0.9 the take's flatness goes from 0.26 to 0.42.

## The glitch buffer's player

The Glitch buffer's **the player** heading rebuilds it as a portable disc player
with anti-skip RAM. The RAM holds the last five seconds. Every control rests
off.

- **Slice clock:** cuts the slices on the kit's steps, from a quarter step to
  four. A stutter starts and ends on a cut, whatever its repeats did in between.
  With the kit stopped the slices follow its tempo knob.
- **Ratchet:** up, each repeat is shorter than the one before, down to 2.5 ms, a
  400 Hz buzz; at 1 each is half the last. Down, it starts five halvings short
  and opens out into the slice.
- **Sled skip:** the chance that a repeat lands on older material anywhere in
  the RAM. It jumps whole slices, so on the kit's clock it stays on the beat.
- **Damage:** the player reads the disc 75 sectors a second. A bad sector is
  interpolated, or the last good one (or a half, quarter or eighth of it) loops,
  or it mutes. A scratch comes round every nine sectors.
- **Weak motor:** the repeats lose about two thirds of their speed in 350 ms.
  The motor also runs off the shared rail, and a half sag stops it.
- **Smear:** plays the slice as six overlapping faded pieces, up to 400 ms long
  and spread back over four more slices. With **Freeze** it holds a pad with no
  loop point.
- **Address line** and **Address fault** (fault on the bus): a fault on one of
  the RAM's eighteen address wires. Everything then plays through the RAM,
  stutter or not.
  - A9 reversed: 21 ms blocks play shuffled, a bright hiss in time with the
    board.
  - A12 to ground: each 85 ms plays twice and the next is skipped.
  - A17 to +V: half of every five and a half seconds plays from 2.7 s ago.
- The patch bay's **glitch ratchet**, **glitch sled**, **glitch damage**,
  **glitch smear** and **glitch address line** lanes ride them.

## Effects and pedals

- **Brake + supply drag:** the tape delay's capstan as a weighted motor. Echoes
  sag on the way down and spin up on release; wired to the supply, repeats dive
  when power fails.
- **Ring:** a multiplier in the tape delay's regeneration, so every repeat
  shifts again.
  - Unison: a lap at a time adds the even harmonics the toy's square lacks.
  - An octave under: echoes gain a fundamental below the clean note.
  - A few hertz: each repeat drifts further out of tune.

- **Loop filter:** resonant filter in the regeneration; sweep it while repeats
  ring.
- **Lamp:** a bulb in the same loop. It dims as it heats, so Feedback past 1
  swells and backs off.
- **Warble:** swings each spring-tank comb's length on a slow sine. At the top
  the combs swing a third of their length and the tail wobbles. The bay's **verb
  warble** lane rides the knob.
- **Howl:** the spring tank's pickup amp leaks into its driver, and the driver
  runs off the shared cells.
  - Low on the knob the tail rings on longer at the springs' pitches.
  - Up the travel the tank feeds itself and holds a drone after the input stops.
    Warble swings it and Boing smears it.
  - A starve or a loud board drags the cells down and chokes the drone.
  - The bay's **verb howl** lane rides the knob.
- **Shift** (delay pedal's shift mode): moves every repeat by the **Shift**
  interval, so each lap moves again.
  - Up a fifth: a staircase of fifths, ten times the pitch by the sixth lap.
  - Up an octave: folds back down as grit.
  - Down an octave: spirals into a rumble.
  - A third of a semitone either way: a smear drifting further out each lap.
- **Freq shifter:** moves every partial by the same hertz, so harmonic input
  turns inharmonic. Feedback shifts again each lap (barber-pole).
- **Ring mod:** shifts a note like the freq shifter.
  - **Track** off: the carrier stands still and the sidebands fall on a grid
    unrelated to the note's (the clang).
  - **Track** on, whole ratio (unison, octave, oct+5th, two oct): sidebands land
    on the note's harmonics, so only the timbre changes.
  - **Track** on, half ratio (sub, fifth): sidebands an octave under, with a new
    fundamental below the note.
  - **Track** on, tritone: sidebands on no harmonic, so the clang follows the
    melody.
  - **Track** step positions (×1, ×4, ×16, ×64) lock the carrier to the
    sequencer, one turn per ROM step or four, sixteen, sixty-four. ×64 is
    audio-rate and follows the toy's clock, so a starve, a drift or a clock
    multiplier bends the ring with the tune.
  - **Track** on a board that never strikes the toy's key line (Glint, the
    sampler, the chaos oscillator): a zero-crossing follower reads the pitch off
    the signal. It holds the last pitch when the signal stops and gives way to
    the key line for ten seconds after each toy note. Polyphony and rich waves
    make it jump octaves, which the ring mod turns into more clang.

- **Carrier shape:** the third position is a diode bridge and the only shape
  that responds to playing strength. Quiet passages come out gritty; loud ones
  approach the clean multiply. The fourth, bell, adds partials at ×2.76, ×5.4
  and ×8.93 to the carrier, so a held note grows sidebands on no harmonic grid.
- **Carrier from:** takes the carrier from another machine, disabling the
  Carrier knob and Track. The machine must be up in the mix.
  - Kit: the hits gate the programme.

  - Glint and the toy: intermodulation on a grid.

- **toy step late** and **toy beat late:** multiply the toy by itself one step
  or one kit beat ago. The difference tone becomes an unwritten bass line and
  the sum tones fizz above.
- **Mix** on a ring modulator: modulation depth, from clean through amplitude
  modulation to the suppressed-carrier ring at the top.
- **Carrier** as a bay destination: four octaves wide. Drum hit onto it pushes
  the carrier up an octave or more per kick, smearing sidebands to near noise.
- **Patched into:** where the feedback bus returns: the source mix, the
  oscillator's FM input, the toy's own rail, or the tape.
- **Ground hum:** mains fundamental and rectifier buzz, scaled by supply strain.
- **Sub octave:** a flip-flop divider ahead of the clipper that mistracks on
  complex input.
- **The stompbox:** six circuits.
  - **screamer:** clips inside the op-amp's feedback loop, so the dry note walks
    underneath.
  - **rat:** clips to ground behind a slow op-amp, adding fizz.
  - **muff:** two clipping stages into a scooped tone stack.
  - **germanium:** lopsided clipping, bias riding down with the signal. It
    splutters as a note decays.
  - **octave:** rectifies before clipping: an octave up on one note, gargling on
    two.
  - **gate:** misbiased at the edge of cutoff.
- **Battery:** how dead the stompbox's 9V is. The rail sags as the pedal works,
  so notes bloom and collapse. Starve and Latch-up drag it down too.
- **dropped** (screech filter fold): a filter that fell off the rack.
- **Popcorn:** crackle rides the input and rings at the cutoff.
- **Arcing cap:** shorts the resonance when it swings too far.
- **Dirty pot:** jumps the cutoff while it sweeps.

## The parts rack

The rack makes each measured part value a parameter, and the dice skip it.

- **Timing pin:** the oscillator's decoupling capacitor, as the window the clock
  averages the rail over. Scraped off, every note in a chord trips the tune.
  Wound up, the pitch dives while the tempo holds.
- **Watchdog:** the voltage where the reset chip trips. At the bottom the reboot
  comes after the whole dive. At the top the toy resets while it can still run.
- **Latch hold:** where a jammed die and its dying supply settle. Low growls
  under the floor, high shrieks and nearly resolves.
- **Clip bite, dwell, charge** and **release:** the paperclip's choke, average
  touch length, and how fast the clock leaves and returns while the clip is down
  and after it lifts. Stock release is ten times faster than charge, so chatter
  sounds like a dive. Bring release toward charge and dives turn into a warble.
- **Clock drag:** octaves the oscillator pin's capacitor can divide the clock,
  four stock.
- **Part spread:** how much the four output stages' components differ. At zero a
  starved chord collapses in lockstep. Wound up, it falls apart over about a
  second with the last voice still going.
- **Mixer drive:** headroom in the one output stage all four voices share. High
  settings square off once two notes play.
- **Part grade** (drum kit): tolerance grade of the ladder DAC's resistors,
  which sets how uneven the steps are. Three more controls:
  - **Bit depth:** word length of the shared DAC. Lower trims quiet decay tails
    before the hits.
  - **Ladder:** resistor tolerance. A cheap ladder lurches where every bit
    flips, at the zero crossing, so quiet sounds and tails suffer most.
  - **Overflow:** a wrapping accumulator turns a step stacking several voices
    under an accent inside-out. Quiet steps stay untouched.
  - **Mix drive:** up to 24 dB into the summing amplifier's rails, ahead of the
    converter. The kick flattens and crushes everything on top of it; with
    Overflow on wrap the sum past full scale folds into hash, hardest around
    halfway.
- **Voice slot:** one converter shared by eight voices. The sample rate falls as
  the step gets busier, so a kick under five other voices comes out coarser than
  alone. The slot counts off the chip's oscillator, so a dying battery goes
  coarse as well as slow. At zero the kit sounds as shipped.
- **DAC reference:** the pin the converter multiplies every code by, which
  accepts audio.
  - Toy chip: the kit ring-modulates the melody into bursts of sidebands, and a
    silent toy silences the kit. The measuring board's centroid moves from 440
    Hz to 5.1 kHz.
  - Kit: every hit is squared, an octave up with a thump under it.
  - Mic: the kit sounds only while you speak.
  - Bus: the kit multiplies everything ahead of it, so with the feedback bus up
    it screams.
- **Reference depth:** crossfades the pin between that signal and the fixed
  voltage. The patch bay can wire it.

## Ageing

Five slow mechanisms, all off by default, change the board over minutes.

- **Heat:** builds over about a minute from whatever makes the board dissipate
  and falls back over about two. The rail holds less, the watchdog trips sooner
  and the spring tank drifts flat.
- **Fault clustering:** each fault makes the next more likely for a couple of
  seconds. The average rate stays put, in runs of a minute of nothing then a
  dozen faults.
- **Dry joints:** the solder under the bend slots turns intermittent. A stage
  drops out of the signal path with no crossfade.
- **Re-solder:** two bend slots swap places, or the feedback return jumps to a
  different pin. No bend's settings change.
- **Cross-coupling:** more top end opens the screech filter's resonance, which
  draws current, sags the rail and shuts the resonance. A squeal hunts around a
  pitch with no LFO.
- Noise, fault timing and reboots seed from the clock at boot, so identical
  settings give different takes.

## The tape machine

The last stage, after brownout. Pre-emphasis on the record head and its inverse
on replay saturate the highs and round transients before anything distorts.

- Running both curves from the same corner leaves a lift around 1.2 kHz.
- Speed sets the hiss level.
- A driven machine goes dull before it goes loud, because short wavelengths
  demagnetise themselves.
- **Speed:** moves the head gap's high-frequency rolloff, the replay bump's
  frequency, the hiss-versus-wow tradeoff and the time print-through takes to
  appear. 3¾ ips is dark, noisy and unsteady. 15 ips is nearly a wire.
- **Bias:** underbiased is bright and crunchy, overbiased is dull and squashed.
  Adds a record tilt to the head gap's.
- **Hysteresis:** the tape reaches the gap magnetised in proportion to drive,
  which makes second harmonic. The offset builds over a couple of milliseconds
  and releases over about a twentieth of a second. Defaults to partway on.
- **Head bump:** low-end lift where the wavelength at the replay head matches
  the head's size, paired with a low-mid scoop. Speed sets where the pair sits.
- **Dropouts:** shed highs before level, like thinning oxide.
- **Print-through:** the wound layer underneath bleeds through as a dull ghost
  one wrap behind.
- **Azimuth:** lags the right channel and removes its top end, so the recording
  collapses in mono.
- **Wow:** slow drift plus capstan eccentricity.
- **Wraith:** faster wobble plus the scrape of tape across the head.
- **Squeal:** the free tape span between the guides loses friction as it starts
  to move.
  - Below a threshold it adds grain around the resonant note.
  - Past it, damping goes negative and the span sustains itself.
  - **Speed** sets the note. **Tension** sets whether and how often it starts.
  - Everything already recorded wobbles at the squeal's rate.
