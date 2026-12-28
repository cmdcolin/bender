# bender

A circuit bender in the browser, built on Web Audio. videoskillet
(`~/src/videoskillet`) is its sibling app.

<!-- CROSS_REPO_SYNC(agent-sync-rules) -->

## Cross-repo sync

videoskillet and bender share a design system, a site structure and most of
their account code. Regions marked `CROSS_REPO_SYNC` must stay identical across
the two repos; [`docs/CROSS_REPO_SYNC.md`](docs/CROSS_REPO_SYNC.md) covers the
markers and the workflow.

- Before editing a marked region, port the same change to the sibling repo
  (`~/src/videoskillet` or `~/src/bender`) and run `pnpm sync:check` in either.
- When a change applies to both apps but touches unmarked code, make it in both
  anyway, and mark the result once the two copies match.
- Keep product-specific values in constants outside a region.

<!-- CROSS_REPO_SYNC_END(agent-sync-rules) -->

<!-- CROSS_REPO_SYNC(commit-conventions) -->

## Commits

Use Conventional Commits (`type(scope): description`). `cliff.toml` groups the
changelog by type and renders the scope inline. `Release vX.Y.Z` commits come
from `scripts/push.mjs` and stay out of the changelog.

<!-- CROSS_REPO_SYNC_END(commit-conventions) -->

Scope is optional; when used, pick from `dsp`, `engine`, `ui`, `home`, `midi` or
`docs`.

## Browsers

Current Chrome, Firefox and Safari, down to Safari 17, the first with the
Popover API that every menu and tip opens through. `tsconfig.json` keeps `lib`
at ES2022 plus `es2023.array` for that reason; anything newer, such as
`Set.prototype.difference` or `AbortSignal.any`, needs a fallback.

## Demos

Keep the toy chip's ROM tunes, such as `arp` and `lullaby`, out of every demo,
clip, post and screenshot. They make the app sound like a toy. The stock board
plays `arp` with `chipLevel` up, so any preset that writes no melody and leaves
`chipLevel` above 0 plays it too.

- Start from a combination in `src/lab/wild/`, which has a bass line of its own,
  or set `chipLevel` to 0.
- Render one offline with `wildBoard`. `wildPatch` has only the knobs the pad
  moves, so it leaves the stock tune on.

## Hardware

`hardware/toy/` is a hardwired board modelled on the toy chip
([`README`](hardware/toy/README.md)). It reads the ROM tunes from `src/`, but
`board.ts` is hand-written.

- After changing the toy chip's ROM, tunes, address, data or bank lines, run
  `pnpm toy` and `pnpm test hardware/toy`.
- After changing the toy chip's circuit behaviour, edit `hardware/toy/board.ts`
  to match, or note in the commit that the board now differs.

<!-- CROSS_REPO_SYNC(heavy-run-rules) -->

## Tests and typecheck

Agents run `pnpm test` and `pnpm typecheck`, never bare `vitest` or `tsrs`,
through `npx` or `npm exec` included. Both queue on `BENDER_HEAVY_SLOTS`
machine-wide slots (default 2, `scripts/heavy-run-slot.sh`), which bender and
videoskillet share, so four agents at once cannot overload the machine.
`BENDER_HEAVY_SLOTS=0` turns the gate off.

<!-- CROSS_REPO_SYNC_END(heavy-run-rules) -->

Run tests, benchmarks and experiments on this machine. ada is a lab server and
bender is a personal project, so leave `scripts/ada.sh` alone unless Colin asks
for it.

For a DSP change meant to leave the sound alone, run `pnpm golden write` before
it and `pnpm golden check` after: every preset, compared sample for sample.
`pnpm garbage` shows which DSP functions make the audio thread's garbage.
