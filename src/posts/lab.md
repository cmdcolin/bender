---
title: A lab for one stage at a time
date: 2026-12-20
summary:
  The lab opens one stage of the board with a pad, three throws and its presets,
  and a script can play it.
image: /blog/lab-poster.webp
imageAlt:
  The lab on the Tape machine stage, with the brake throw held and four pads in
  motion.
draft: true
---

<div class="video-frame">
<video
  aria-label="The lab stepping through the Screech filter, Wraith, Crusher, Glitch buffer and Tape machine stages while a caption shows each scripted call."
  controls playsinline preload="none"
  poster="/bender/blog/lab-poster.webp"
  src="https://myloveydove.com/bender/lab.mp4"></video>
<button type="button" class="video-play-overlay" aria-label="Play video"><span class="video-play-icon" aria-hidden="true"></span></button>
</div>

The [lab](/bender/lab/) opens one stage of the board at a time: a sound source,
a bend or a pedal, with a pad for its two main knobs, three throws and its
presets. Every stage shares one board, so a stage left on keeps sounding under
the next.

Press Record a move, drag the pad, and press the button again. The move plays
round on the beat and keeps playing after you open another stage, and a copied
link plays it too. Each bend and pedal has a letter that switches it on and off.

The recording is a script calling `window.benderLab`, and the caption shows each
call as it runs. The
[AI usage guide](https://github.com/cmdcolin/bender/blob/main/docs/AI-USAGE.md#the-play-view)
lists the calls.
