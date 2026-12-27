---
name: reverb-bends
description:
  Rack verb and a melody memory on one RAM, so the tail writes the tune (built),
  with the riffs each address tap gave, and what else the shared RAM could do.
---

# Bends for the rack reverb

## Writes the tune (built)

`rackTune` in `src/dsp/stages/rackVerb.ts` hands Growler's or Howler's
`MelodyMemory` the reverb's data bus. The tail's write head (`L_D2`) passes the
bottom of the RAM once a trip, 2.2 seconds at stock clock, and each word it
writes there goes into a step: top six bits the note, next two accent and slide.

A 16-step Howler riff over the kit for 12 seconds, reverb at 0.35, decay 0.75:

| step number from | a riff it wrote             | sounds like       |
| ---------------- | --------------------------- | ----------------- |
| A0               | `9 9 9 9 9 9 7 7 8 8 7 8`   | flat runs         |
| A2 (kept)        | `10 13 15 9 7 12 11 10 6 7` | a line that turns |
| A4               | `6 10 5 7 7 1 11 12 6 10 3` | random leaps      |

- Change against the same board without it: 1.16 at decay 0.75, 1.57 at 0.95,
  where the leaps are widest.
- With all thirteen write heads on the memory it was rewritten eight times a
  second, so no riff played through. One head writes once a trip.
- An empty tank writes nothing. Before that the first trip flattened the line
  onto one note for two seconds.
- Taking the bend off writes the panel's line back.
- Nobody has listened to it.

## Unbuilt

- **The other way round:** the memory's words written into the reverb's RAM, so
  a rewritten step clicks in the tail.
- **A bay lane** on the choice of synth.
