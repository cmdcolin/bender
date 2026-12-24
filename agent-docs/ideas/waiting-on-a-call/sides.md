---
name: sides
description:
  Three to five boards strung along one side with a travel time and a hold each;
  the arc already travels between two, so this waits on whether two is enough.
---

# Sides

The arc travels between two boards for up to 256 bars: _arc ends here_ in the
board menu keeps the far one, and it rides in the link as `far=` (`farPack` in
`src/ui/wild.ts`, `farBoard.ts`). It runs in the worklet, so it keeps going in a
hidden tab. Left to do for a whole side:

- **More than two boards**, each with its own travel and hold, running for
  example from clean to worn to a noise wall to a bent breakdown.
- **An arc that arrives and stays.** Every shape comes back or snaps back.
- **Seeing where you are.** The panel shows the near board and the top row the
  share travelled; nothing shows the far one.
